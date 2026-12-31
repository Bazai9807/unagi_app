import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:unagi_pilot/main.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final platform in ['android', 'ios']) {
    test(
      'Intro plays once per $platform task, including restoration',
      () async {
        SharedPreferences.setMockInitialValues({});
        final prefs = await SharedPreferences.getInstance();
        const channel = MethodChannel('unagi/launch');
        final messenger =
            TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
        var session = '$platform:1';
        messenger.setMockMethodCallHandler(channel, (call) async {
          expect(call.method, 'session');
          return session;
        });
        addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
        expect(await shouldPlayIntro(prefs), isTrue);
        await prefs.reload();
        expect(await shouldPlayIntro(prefs), isFalse);
        session = '$platform:2';
        expect(await shouldPlayIntro(prefs), isTrue);
        expect(await shouldPlayIntro(prefs), isFalse);
      },
    );
  }
}
