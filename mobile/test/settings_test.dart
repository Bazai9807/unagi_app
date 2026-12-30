import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:unagi_pilot/main.dart';
import 'catalog_test.dart' show sample;
import 'package:unagi_pilot/catalog.dart';

void main() {
  test(
    'Vladikavkaz twilight follows the season, independent of OS time zone',
    () {
      expect(daylight(DateTime.utc(2026, 6, 21, 16)), ThemeMode.light);
      expect(daylight(DateTime.utc(2026, 12, 21, 16)), ThemeMode.dark);
      expect(daylight(DateTime.utc(2026, 12, 21, 10)), ThemeMode.light);
      expect(daylight(DateTime.utc(2026, 6, 21, 22)), ThemeMode.dark);
    },
  );
  test(
    'Saved branch is restored and never preselects delivery-only or closed points for pickup',
    () async {
      SharedPreferences.setMockInitialValues({});
      final list = [
        {
          'id': 'one',
          'modes': {'delivery': true},
        },
        {
          'id': 'two',
          'modes': {'pickup': true},
        },
      ];
      final r = Restaurant()..branches = list;
      expect(r.current, isNull);
      await r.select('two');
      final restored = Restaurant()
        ..branches = list
        ..restore(await SharedPreferences.getInstance());
      expect(restored.pickup, 'two');
      await restored.select('one');
      expect(restored.pickup, isNull);
      expect(available({...list.last, 'acceptingOrders': false}), isFalse);
    },
  );
  test('Light palette follows admin, night keeps dark cards', () {
    final r = Restaurant()
      ..palette = {
        'primary': '#ff6600',
        'card': '#fefefe',
        'background': 'bad',
      };
    expect(r.theme(true).colorScheme.primary, const Color(0xffff6600));
    expect(
      r.theme(false).colorScheme.surfaceContainerLow,
      const Color(0xfffefefe),
    );
    expect(r.theme(true).colorScheme.surfaceContainerLow, tile);
    expect(r.theme(false).scaffoldBackgroundColor, const Color(0xfff7f5f0));
  });
  testWidgets(
    'Pickup choice is remembered but fulfillment must be chosen first',
    (t) async {
      final b = {
        'id': 'one',
        'name': 'Точка',
        'address': 'Улица',
        'modes': {'pickup': true},
      };
      restaurant.branches = [b];
      restaurant.selected = 'one';
      addTearDown(() {
        restaurant.branches = [];
        restaurant.selected = null;
      });
      await t.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Receive(
              Basket(sample()),
              load: (_) async => {
                'branches': [b],
              },
            ),
          ),
        ),
      );
      await t.pumpAndSettle();
      expect(find.text('Точка'), findsNothing);
      await t.tap(find.text('Самовывоз'));
      await t.pumpAndSettle();
      expect(find.byIcon(Icons.check_circle), findsOneWidget);
    },
  );
  testWidgets('Restaurant contact does not leak another branch number', (
    t,
  ) async {
    restaurant.branches = [
      for (final i in [1, 2]) {'id': 'point-$i', 'address': 'Адрес $i'},
    ];
    addTearDown(() {
      restaurant.branches = [];
      restaurant.selected = null;
    });
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (ctx) => TextButton(
              onPressed: () => contacts(ctx),
              child: const Text('Контакты'),
            ),
          ),
        ),
      ),
    );
    restaurant.selected = 'point-1';
    await t.tap(find.text('Контакты'));
    await t.pumpAndSettle();
    expect(find.text('+78672289717'), findsOneWidget);
    Navigator.pop(t.element(find.text('Адрес 1')));
    await t.pumpAndSettle();
    restaurant.selected = 'point-2';
    await t.tap(find.text('Контакты'));
    await t.pumpAndSettle();
    expect(find.text('+78672289717'), findsNothing);
    expect(find.text('Телефон этой точки пока не указан.'), findsOneWidget);
  });
}
