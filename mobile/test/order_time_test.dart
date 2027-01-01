import 'package:flutter_test/flutter_test.dart';
import 'package:unagi_pilot/features/checkout/order_time.dart';

void main() {
  test('Slots use ten minute intervals and respect closing time', () {
    expect(
      firstSlotAt(DateTime.utc(2027, 1, 1, 12, 4), 30, '10:00', '23:00'),
      DateTime.utc(2027, 1, 1, 12, 40),
    );
    expect(
      firstSlotAt(DateTime.utc(2027, 1, 1, 22, 30), 30, '10:00', '23:00'),
      DateTime.utc(2027, 1, 2, 10, 30),
    );
    expect(
      firstSlotAt(DateTime.utc(2027, 1, 1, 23, 50), 30, '18:00', '02:00'),
      DateTime.utc(2027, 1, 2, 0, 20),
    );
  });

  test('Moscow slot label advances the date exactly once', () {
    expect(slotLabel(DateTime.utc(2026, 12, 31, 21, 10)), '01.01 · 00:10');
  });
}
