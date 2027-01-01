import UserNotifications
import Foundation

final class NotificationService: UNNotificationServiceExtension {
  private var handler: ((UNNotificationContent) -> Void)?
  private var fallback: UNNotificationContent?
  private let lock = NSLock()

  private func finish(_ content: UNNotificationContent?) {
    lock.lock()
    let callback = handler
    handler = nil
    lock.unlock()
    if let result = content ?? fallback { callback?(result) }
  }

  override func didReceive(_ request: UNNotificationRequest,
      withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void) {
    fallback = request.content
    handler = contentHandler
    let info = request.content.userInfo
    let group = DispatchGroup()
    group.enter()
    PushEvent.report(info, event: "received") { group.leave() }
    let content = request.content.mutableCopy() as! UNMutableNotificationContent
    if let raw = info["image"] as? String, let url = URL(string: raw),
       url.scheme == "https", url.host == "newapp.unagirolls.com",
       url.path.hasPrefix("/api/public/unagi/push-image/"), url.pathExtension == "jpg" {
      group.enter()
      URLSession.shared.downloadTask(with: URLRequest(url: url, timeoutInterval: 7)) { file, response, _ in
        defer { group.leave() }
        guard let file = file, (response as? HTTPURLResponse)?.statusCode == 200,
              response?.mimeType == "image/jpeg" else { return }
        let target = file.deletingLastPathComponent().appendingPathComponent(UUID().uuidString + ".jpg")
        do {
          try FileManager.default.moveItem(at: file, to: target)
          content.attachments = [try UNNotificationAttachment(identifier: "photo", url: target, options: nil)]
        } catch { try? FileManager.default.removeItem(at: target) }
      }.resume()
    }
    group.notify(queue: .main) { self.finish(content) }
  }
  override func serviceExtensionTimeWillExpire() { finish(nil) }
}
