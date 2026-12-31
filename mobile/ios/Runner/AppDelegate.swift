import Flutter
import UIKit
import UserNotifications

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    UNUserNotificationCenter.current().delegate = self
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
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
