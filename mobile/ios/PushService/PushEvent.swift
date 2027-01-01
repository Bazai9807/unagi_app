import Foundation

enum PushEvent {
  static func report(_ info: [AnyHashable:Any], event: String, completion: @escaping () -> Void) {
    guard let id = info["receipt"] as? String, UUID(uuidString: id) != nil,
          let url = URL(string: "https://newapp.unagirolls.com/api/public/unagi/push-event") else {
      completion()
      return
    }
    var request = URLRequest(url: url, timeoutInterval: 3)
    request.httpMethod = "POST"
    request.setValue("application/json",forHTTPHeaderField:"Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["receipt":id,"event":event])
    URLSession.shared.dataTask(with: request) { _,_,_ in completion() }.resume()
  }
}
