import 'package:flutter_test/flutter_test.dart';
import 'package:unagi_pilot/catalog.dart';
import 'package:unagi_pilot/main.dart';
import 'package:material_ui/material_ui.dart';
import 'catalog_test.dart' show sample, dish, LocalBasket;

void main() {
  test('Gifts only include the exact EXCLUSIVE category', () {
    for (final available in [true, false]) {
      final menu = Catalog({
        'revision': 1,
        'source': 'iiko',
        'categories': [
          ['a', 'Десерты'],
          ['b', 'На подарки'],
          ['c', 'Exclusive Plus'],
          ['d', ' EXCLUSIVE '],
        ],
        'products': [
          for (final id in ['a', 'b', 'c', if (available) 'd']) dish(id, id),
        ],
      });
      final gifts = ForYou(
        menu,
      ).sections.singleWhere((s) => s.name == 'На подарки');
      expect(gifts.items.map((d) => d.id), [if (available) 'd']);
    }
  });

  testWidgets('SBP opens the payment sheet and reports unavailable checkout', (
    t,
  ) async {
    final cart = LocalBasket();
    cart.add(cart.menu.dishes.values.first, {});
    await t.pumpWidget(
      MaterialApp(
        home: Receive(
          cart,
          sbp: true,
          load: (_) async => {
            'branches': [
              {
                'id': 'point-1',
                'appPayments': [
                  {
                    'type': 'sbp',
                    'available': false,
                    'reason': 'СБП отключена',
                  },
                ],
              },
            ],
          },
        ),
      ),
    );
    await t.pumpAndSettle();
    expect(find.text('Оплата через СБП'), findsOneWidget);
    expect(find.text('СБП отключена'), findsOneWidget);
    await t.tap(find.text('Перейти к оформлению'));
    await t.pumpAndSettle();
    expect(cart.lines, isNotEmpty);
  });
  test('Only visible dishes, two meals, a drink and a snack per guest', () {
    final feed = ForYou(
      Catalog({
        'revision': 1,
        'source': 'iiko',
        'products': [
          for (final id in ['a1', 'a2', 'a3', 'b1', 'b2', 'c1', 'c2'])
            dish(id, id[0]),
        ],
        'categories': [
          ['a', 'Пиццы'],
          ['b', 'Кофе и другие напитки'],
          ['c', 'Закуски и соуса'],
        ],
      }),
    );
    feed.update(true, {
      'favorites': ['x', 'a2', 'a2', 'a3', 'a1', 'b2', 'b1', 'c1', 'c2'],
    });
    expect(feed.sections.last.items.map((d) => d.id), ['a2', 'a3', 'b2', 'c1']);
    feed.reset(null);
    expect(feed.sections.last.items, isEmpty);
  });
  testWidgets('Only a deliberate complete drag opens SBP', (t) async {
    final cart = Basket(sample());
    cart.add(cart.menu.dishes.values.first, {});
    int pay = 0, opens = 0;
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: SwipeBasket(
              cart: cart,
              minutes: 60,
              onOpen: () => opens++,
              onSbp: () => pay++,
            ),
          ),
        ),
      ),
    );
    final thumb = find.byKey(const ValueKey('sbp-thumb'));
    final origin = t.getCenter(thumb);
    final hold = await t.startGesture(origin);
    await t.pump(const Duration(milliseconds: 500));
    expect(find.textContaining('Тяни для оплаты'), findsOneWidget);
    await hold.up();
    await t.pumpAndSettle();
    await t.drag(thumb, const Offset(85, 0));
    await t.pumpAndSettle();
    expect(pay, 0);
    await t.tap(find.byType(SwipeBasket));
    expect(opens, 1);
    final drag = await t.startGesture(origin);
    await drag.moveBy(const Offset(35, 0));
    await drag.moveBy(const Offset(220, 0));
    await t.pump();
    expect(pay, 0);
    await drag.up();
    await t.pumpAndSettle();
    expect(pay, 1);
  });
}
