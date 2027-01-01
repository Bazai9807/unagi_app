import Flutter
import FirebaseCore
import FirebaseMessaging
import CoreMotion
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate, MessagingDelegate {
  private var pushChannel: FlutterMethodChannel?
  private var lastToken: String?
  private var pendingRegistration: FlutterResult?

  private func setupPush(_ messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(name: "unagi/push", binaryMessenger: messenger)
    pushChannel = channel
    channel.setMethodCallHandler { [weak self] call, result in
      if call.method == "disable", let key = call.arguments as? String {
        var prefs = UserDefaults.standard.dictionary(forKey: "unagi.push.preferences") ?? [:]
        prefs[key] = false
        UserDefaults.standard.set(prefs, forKey: "unagi.push.preferences")
        UNUserNotificationCenter.current().getDeliveredNotifications { list in
          let ids = list.filter { ($0.request.content.userInfo["kind"] as? String) == key }
            .map { $0.request.identifier }
          UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ids)
        }
        result(nil)
        return
      }
      if call.method == "configure" {
        if let options = call.arguments as? [String: Any] {
          UserDefaults.standard.set(options, forKey: "unagi.push.preferences")
        } else {
          UserDefaults.standard.removeObject(forKey: "unagi.push.preferences")
          UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        }
        result(nil)
        return
      }
      guard call.method == "token" else { result(FlutterMethodNotImplemented); return }
      guard FirebaseApp.app() != nil else { result(nil); return }
      UNUserNotificationCenter.current().getNotificationSettings { settings in
        DispatchQueue.main.async {
          let allowed = settings.authorizationStatus == .authorized
          guard Messaging.messaging().apnsToken != nil else {
            guard allowed else { result(nil); return }
            UIApplication.shared.registerForRemoteNotifications()
            self?.pendingRegistration = result
            DispatchQueue.main.asyncAfter(deadline:.now()+10) {
              self?.pendingRegistration?(nil)
              self?.pendingRegistration = nil
            }
            return
          }
          Messaging.messaging().token { token, _ in
            guard let token = token else { result(nil); return }
            self?.lastToken = token
            result(["token":token, "marketing":allowed, "orders":allowed, "loyalty":allowed])
          }
        }
      }
    }
  }

  override func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
    super.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)
    guard FirebaseApp.app() != nil else { return }
    Messaging.messaging().apnsToken = deviceToken
    if let reply = pendingRegistration {
      pendingRegistration = nil
      Messaging.messaging().token { token, _ in
        guard let token = token else { reply(nil); return }
        reply(["token":token, "marketing":true, "orders":true, "loyalty":true])
      }
    } else {
      pushChannel?.invokeMethod("renew", arguments: nil)
    }
  }

  func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
    guard let token = fcmToken, token != lastToken, messaging.apnsToken != nil else { return }
    lastToken = token
    DispatchQueue.main.async { self.pushChannel?.invokeMethod("renew", arguments: nil) }
  }

  override func userNotificationCenter(_ center: UNUserNotificationCenter,
      willPresent notification: UNNotification,
      withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
    let info = notification.request.content.userInfo
    if let kind = info["kind"] as? String, info["receipt"] != nil {
      let prefs = UserDefaults.standard.dictionary(forKey: "unagi.push.preferences")
      guard let session = info["session"] as? String, session == (prefs?["session"] as? String),
            prefs?[kind] as? Bool == true else { completionHandler([]); return }
      PushEvent.report(info, event: "received") {}
      completionHandler([.banner,.list,.sound])
    } else {
      super.userNotificationCenter(center, willPresent: notification, withCompletionHandler: completionHandler)
    }
  }

  override func userNotificationCenter(_ center: UNUserNotificationCenter,
      didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
    let info = response.notification.request.content.userInfo
    if info["receipt"] != nil && response.actionIdentifier == UNNotificationDefaultActionIdentifier {
      PushEvent.report(info, event: "opened") {}
      completionHandler()
    } else {
      super.userNotificationCenter(center, didReceive: response, withCompletionHandler: completionHandler)
    }
  }


  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    if let path = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist"),
       let options = FirebaseOptions(contentsOfFile: path), options.bundleID == Bundle.main.bundleIdentifier {
      FirebaseApp.configure(options: options)
      Messaging.messaging().delegate = self
    }
    UNUserNotificationCenter.current().delegate = self
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    setupPush(engineBridge.applicationRegistrar.messenger())
    let tilt = FlutterEventChannel(
      name: "unagi/tilt", binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    tilt.setStreamHandler(BasketTilt())
    let launch = FlutterMethodChannel(
      name: "unagi/launch", binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    launch.setMethodCallHandler { call, result in
      guard call.method == "session" else {
        result(FlutterMethodNotImplemented)
        return
      }
      let app = UIApplication.shared
      let session = app.connectedScenes.first?.session ?? app.openSessions.first
      result(session.map { "ios:\($0.persistentIdentifier)" })
    }
  }
}

private final class BasketTilt: NSObject, FlutterStreamHandler {
  private let motion = CMMotionManager()

  func onListen(withArguments arguments: Any?, eventSink events: @escaping FlutterEventSink) -> FlutterError? {
    if motion.isDeviceMotionAvailable {
      motion.deviceMotionUpdateInterval = 0.02
      motion.startDeviceMotionUpdates(to: .main) { data, _ in
        if let data = data { events(data.gravity.x) }
      }
    } else if motion.isAccelerometerAvailable {
      motion.accelerometerUpdateInterval = 0.02
      motion.startAccelerometerUpdates(to: .main) { data, _ in
        if let data = data { events(data.acceleration.x) }
      }
    } else {
      events(FlutterEndOfEventStream)
    }
    return nil
  }

  func onCancel(withArguments arguments: Any?) -> FlutterError? {
    motion.stopDeviceMotionUpdates()
    motion.stopAccelerometerUpdates()
    return nil
  }
}
