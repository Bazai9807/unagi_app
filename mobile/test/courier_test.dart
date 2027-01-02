import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:unagi_pilot/courier/shift.dart';
import 'package:unagi_pilot/main_courier.dart' as app;

void main() {
  testWidgets('device login is separate from local demo', (t) async {
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
    await t.pumpWidget(
      app.Courier(await SharedPreferences.getInstance(), accountFirst: true),
    );
    await t.pumpAndSettle();
    expect(find.text('Вход для курьера'), findsOneWidget);
    expect(find.text('Пароль'), findsOneWidget);
    await t.tap(find.text('Войти'));
    await t.pumpAndSettle();
    expect(find.text('Введите номер телефона.'), findsOneWidget);
    await t.tap(find.text('Войти по коду'));
    await t.pumpAndSettle();
    await t.tap(find.text('Войти'));
    await t.pumpAndSettle();
    expect(find.text('Код состоит из 16 символов.'), findsOneWidget);
    await t.tap(find.text('Открыть демо'));
    await t.pumpAndSettle();
    expect(find.text('Открыть смену'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
  });
  late Data s;
  void act(String op, {bool desk = false, int id = 1842, int value = 0}) =>
      change(s, op, dispatcher: desk, id: id, value: value, note: 'Нет ответа');
  setUp(() {
    s = pilot();
    act('Открыть смену');
    act(actions[0]);
  });
  test('cash cannot be collected or handed over twice', () {
    expect(() => act(actions[0]), throwsStateError);
    expect(() => act('Закрыть смену'), throwsStateError);
    for (final op in actions.skip(1)) {
      act(op, value: 2000);
    }
    expect(() => act(actions[4], value: 2000), throwsStateError);
    act('Сдать деньги', value: 1000);
    expect(() => act('Подтвердить сдачу'), throwsStateError);
    act('Подтвердить сдачу', desk: true);
    expect(() => act('Подтвердить сдачу', desk: true), throwsStateError);
    act('Закрыть смену');
    act('Открыть смену');
    expect(s['cash'], 890);
  });
  test('return is not a delivery', () {
    act(actions[1]);
    act('Проблема');
    expect(() => act(actions[2]), throwsStateError);
    act('Принять возврат', desk: true);
    expect(jobs(s).first['stage'], 8);
    act('Закрыть смену');
  });
  test('pending bank payment blocks cash', () {
    for (final op in actions.getRange(1, 4)) {
      act(op);
    }
    act('СБП');
    expect(() => act(actions[4], value: 2000), throwsStateError);
    act('Банк подтвердил', desk: true);
    act('Доставлен');
    expect(s['cash'], 0);
  });
  testWidgets('shift survives restart', (t) async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    await t.pumpWidget(app.Courier(prefs));
    await t.tap(find.text('Открыть смену'));
    await t.pumpAndSettle();
    expect(find.text('Нет назначений'), findsOneWidget);
    await t.pumpWidget(const SizedBox());
    await t.pumpWidget(app.Courier(prefs));
    expect(find.text('Нет назначений'), findsOneWidget);
  });
}
