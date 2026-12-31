import Flutter
import CoreMotion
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
