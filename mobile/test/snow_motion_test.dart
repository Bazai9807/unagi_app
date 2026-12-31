import 'package:flutter_test/flutter_test.dart';
import 'package:unagi_pilot/snow_motion.dart';

void main() {
  test('small tilt stays still, rolling has inertia and snow follows', () {
    final m = SnowMotion();
    for (int i = 0; i < 60; i++) {
      m.advance(1 / 60, .035, 320);
    }
    expect(m.x, 46);
    for (int i = 0; i < 30; i++) {
      m.advance(1 / 60, .5, 320);
    }
    expect(m.x, greaterThan(80));
    expect(m.drift, greaterThan(0));
    expect(m.grains, isNotEmpty);
    final before = m.x;
    m.advance(1 / 60, -.6, 320);
    expect(m.x, greaterThan(before));
    for (int i = 0; i < 300; i++) {
      m.advance(1 / 60, -.6, 320);
      expect(m.x, greaterThanOrEqualTo(30));
    }
    expect(m.x, 30);
    expect(m.drift, lessThan(0));
    expect(m.advance(1 / 60, -.6, 320), isFalse);
  });
  test('no tree overlap, frame-rate independent', () {
    for (final width in [288.0, 350.0]) {
      final a = SnowMotion(), b = SnowMotion();
      for (int n = 0; n < 200; n++) {
        a.advance(1 / 60, .8, width);
        b.advance(1 / 120, .8, width);
        b.advance(1 / 120, .8, width);
        expect(a.x, closeTo(b.x, .01));
        expect(a.x, lessThanOrEqualTo(width - 90));
      }
      expect(a.x, width - 90);
      expect(a.grains, isEmpty);
    }
  });
}
