import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:unagi_pilot/main.dart';
import 'package:unagi_pilot/catalog.dart';
import 'catalog_test.dart' show sample, dish;

void main() {
  testWidgets('Compact tracker fits courier action and adapts to pickup', (
    t,
  ) async {
    final order = {
      'status': 'delivering',
      'number': '124',
      'mode': 'delivery',
      'courierPhone': '+79000000000',
      'address': 'Длинная улица, дом 123, подъезд 14',
      'due': 123456789,
    };
    tracker.value = [order];
    addTearDown(() => tracker.value = []);
    await t.pumpWidget(
      MaterialApp(
        home: Material(
          child: Center(
            child: SizedBox(
              width: 300,
              height: 118,
              child: const TrackingBar(),
            ),
          ),
        ),
      ),
    );
    expect(t.takeException(), isNull);
    expect(find.text('Курьер в пути'), findsOneWidget);
    tracker.value = [
      {
        ...order,
        'position': {
          'lat': 55.75,
          'lon': 37.6,
          'at': DateTime.now().millisecondsSinceEpoch,
        },
        'etaMinutes': 8,
      },
    ];
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
    expect(find.byIcon(Icons.map_outlined), findsOneWidget);
    expect(find.text('В пути · примерно 8 мин'), findsOneWidget);
    expect(find.byTooltip('Позвонить курьеру'), findsOneWidget);
    expect(find.byType(SwipeBasket), findsNothing);
    tracker.value = [
      {...order, 'mode': 'pickup', 'status': 'ready'},
    ];
    await t.pumpAndSettle();
    expect(find.text('Готов к выдаче'), findsOneWidget);
    final text = find.text('Готов к выдаче');
    final start = t.getCenter(text);
    await t.drag(find.byType(TrackingBar), const Offset(-200, 0));
    await t.pumpAndSettle();
    expect(t.getCenter(text), start);
    expect(find.byIcon(Icons.storefront_outlined), findsOneWidget);
    expect(find.byIcon(Icons.phone_outlined), findsNothing);
  });
  testWidgets(
    'Order slides with menu, keeps basket separate and calls only its courier',
    (t) async {
      t.view.physicalSize = const Size(360, 780);
      t.view.devicePixelRatio = 1;
      t.view.viewPadding = const FakeViewPadding(top: 44);
      addTearDown(t.view.resetViewPadding);
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      SharedPreferences.setMockInitialValues({});
      final menu = sample();
      menu.covers.add({'video': '', 'title': 'UNAGI'});
      final cart = Basket(menu)..add(menu.dishes['1']!, {});
      final order = <String, dynamic>{
        'number': 42,
        'mode': 'delivery',
        'status': 'ready',
        'phone': '+79000000001',
        'courierPhone': '+79000000002',
      };
      tracker.value = [order];
      addTearDown(() => tracker.value = []);
      await t.pumpWidget(MaterialApp(home: Store(cart: cart, active: false)));
      await t.pumpAndSettle();
      expect(
        t.getTopLeft(find.byType(TextField)).dy,
        greaterThanOrEqualTo(780),
      );
      final panel = find.byType(TrackingBar);
      expect(t.getSize(panel).width, 360);
      expect(t.getTopLeft(find.text('Готов')).dy, greaterThan(44));
      final background =
          t
                  .widget<DecoratedBox>(
                    find
                        .descendant(
                          of: panel,
                          matching: find.byType(DecoratedBox),
                        )
                        .first,
                  )
                  .decoration
              as BoxDecoration;
      expect(background.color, orange);
      expect(
        background.borderRadius,
        const BorderRadius.vertical(top: appCorner),
      );
      expect(t.getBottomLeft(panel).dy, 780);
      final basket = find.byType(SwipeBasket);
      expect(t.getBottomLeft(basket).dy, lessThan(t.getTopLeft(panel).dy));
      expect(
        t.getTopLeft(panel).dy,
        greaterThan(t.getBottomLeft(find.byTooltip('Профиль')).dy),
      );
      expect(find.byType(TextField).hitTestable(), findsNothing);
      expect(find.byType(TrackingBar).hitTestable(), findsOneWidget);
      expect(find.byIcon(Icons.phone_outlined), findsNothing);
      tracker.value = [
        {...order, 'status': 'delivering', 'courierPhone': ''},
      ];
      await t.pumpAndSettle();
      expect(find.byIcon(Icons.phone_outlined), findsNothing);
      tracker.value = [
        {...order, 'status': 'delivering'},
      ];
      await t.pumpAndSettle();
      expect(find.byTooltip('Позвонить курьеру'), findsOneWidget);
      final finger = await t.startGesture(t.getCenter(panel));
      await finger.moveBy(const Offset(0, -35));
      await t.pump();
      await finger.moveBy(const Offset(0, -160));
      await t.pump();
      final midway = t.getTopLeft(panel).dy;
      expect(midway, inInclusiveRange(440, 510));
      await t.pump(const Duration(milliseconds: 400));
      expect(t.getTopLeft(panel).dy, midway);
      expect(panel, findsOneWidget);
      expect(
        t.getTopLeft(find.byType(TextField)).dy - t.getBottomLeft(panel).dy,
        closeTo(10, .1),
      );
      await finger.up();
      await t.pumpAndSettle();
      expect(panel, findsNothing);
      expect(t.getTopLeft(basket).dy, greaterThan(700));
      expect(t.getTopLeft(find.byType(TextField)).dy, 54);
      expect(find.byType(TextField).hitTestable(), findsOneWidget);
      tracker.value = [
        {...order, 'status': 'delivering', 'stale': true},
      ];
      await t.pumpAndSettle();
      expect(find.byIcon(Icons.phone_outlined), findsNothing);
      await t.drag(find.byIcon(Icons.search), const Offset(0, 200));
      await t.pumpAndSettle();
      expect(t.getBottomLeft(panel).dy, 780);
      expect(find.byIcon(Icons.phone_outlined), findsNothing);
      expect(find.byType(TextField).hitTestable(), findsNothing);
      tracker.value = [];
      await t.pumpAndSettle();
      expect(panel, findsNothing);
      expect(find.byType(TextField).hitTestable(), findsOneWidget);
    },
  );
  testWidgets(
    'Open menu hides order and keeps separate basket, completed cart stays empty',
    (t) async {
      await t.binding.setSurfaceSize(const Size(360, 780));
      addTearDown(() => t.binding.setSurfaceSize(null));
      final basket = Basket(sample());
      basket.add(basket.menu.dishes['1']!, {});
      final snapshot = basket.encode();
      SharedPreferences.setMockInitialValues({'unagi.pilot.cart.12': snapshot});
      tracker.value = [
        {
          'status': 'accepted',
          'number': '124',
          'address': 'Лесная, 1',
          'phone': '123',
          'due': 123456789,
        },
      ];
      addTearDown(() => tracker.value = []);
      await t.pumpWidget(MaterialApp(home: Store(cart: basket, active: false)));
      await t.pumpAndSettle();
      expect(find.byType(TrackingBar), findsNothing);
      expect(t.getTopLeft(find.byType(TextField)).dy, 10);
      expect(t.getTopLeft(find.byType(SwipeBasket)).dy, greaterThan(700));
      await t.tap(find.byType(SwipeBasket));
      await t.pumpAndSettle();
      final receive = t.widget<Receive>(find.byType(Receive));
      await receive.onCreated!('[]');
      expect(basket.lines, isNotEmpty);
      await receive.onCreated!(snapshot);
      Navigator.pop(t.element(find.byType(Receive)));
      await t.pumpAndSettle();
      expect(basket.lines, isEmpty);
      expect(
        (await SharedPreferences.getInstance()).getString(
          'unagi.pilot.cart.12',
        ),
        isNull,
      );
      expect(find.byType(SwipeBasket), findsNothing);
      expect(find.byType(TrackingBar), findsNothing);
    },
  );
  test('Vertical menu coasts half as far as build 207 at the same speed', () {
    final metrics = FixedScrollMetrics(
      minScrollExtent: 0,
      maxScrollExtent: 20000,
      pixels: 10000,
      viewportDimension: 780,
      axisDirection: AxisDirection.down,
      devicePixelRatio: 3,
    );
    for (final speed in [-3000.0, 1000.0, 4000.0]) {
      final old = ClampingScrollSimulation(
        position: metrics.pixels,
        velocity: speed,
        friction: 0.024,
      );
      final current = const MenuScrollPhysics().createBallisticSimulation(
        metrics,
        speed,
      )!;
      expect(current.dx(0), closeTo(old.dx(0), 0.01));
      expect(
        (current.x(10) - metrics.pixels) / (old.x(10) - metrics.pixels),
        closeTo(0.5, 0.001),
      );
    }
  });
  testWidgets('Menu photos stay equal across title lengths and counters', (
    t,
  ) async {
    t.view.physicalSize = const Size(360, 780);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    final catalog = Catalog({
      'revision': 12,
      'source': 'iiko',
      'products': [
        dish('1', 'a'),
        {...dish('2', 'a'), 'name': 'Филадельфия с лососем и огурцом'},
      ],
      'categories': [
        ['all', 'Всё меню'],
        ['a', 'Рыба'],
      ],
      'parents': [
        {
          'name': 'Основное',
          'categoryIds': ['a'],
        },
      ],
    });
    await t.pumpWidget(
      MaterialApp(home: Store(cart: Basket(catalog), active: false)),
    );
    await t.pumpAndSettle();
    await t.tap(find.text('Основное'));
    await t.pumpAndSettle();
    final photos = find.byWidgetPredicate(
      (w) => w is ColoredBox && w.color == tile,
    );
    final original = t.getSize(photos.first);
    expect(t.getSize(photos.at(1)), original);

    await t.tap(find.byTooltip('Добавить').first);
    await t.pumpAndSettle();
    expect(t.getSize(photos.first), original);
  });
  testWidgets('Counter replaces plus and removes last item', (t) async {
    t.view.physicalSize = const Size(360, 780);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    SharedPreferences.setMockInitialValues({});
    final basket = Basket(sample());
    await t.pumpWidget(MaterialApp(home: Store(cart: basket, active: false)));
    await t.pumpAndSettle();
    await t.tap(find.text('Основное'));
    await t.pumpAndSettle();
    await t.tap(find.byTooltip('Добавить').first);
    await t.pumpAndSettle();
    expect(find.byType(Quantity), findsOneWidget);
    expect(t.getCenter(find.byType(SwipeBasket)).dx, 180);
    await t.tap(find.byTooltip('Увеличить'));
    await t.pumpAndSettle();
    expect(basket.lines.values.single.count, 2);
    for (int i = 0; i < 2; i++) {
      await t.tap(find.byTooltip('Уменьшить'));
      await t.pumpAndSettle();
    }
    expect(basket.lines, isEmpty);
    expect(find.byType(Quantity), findsNothing);
  });
  testWidgets('Four open orders per click across ten-row server pages', (
    t,
  ) async {
    int calls = 0;
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: History(
              fetch: (path, body) async {
                calls++;
                final first = body['before'] == null;
                return {
                  'orders': [
                    for (int i = first ? 1 : 11; i <= (first ? 10 : 13); i++)
                      {
                        'id': 'id$i',
                        'number': i,
                        'status': 'closed',
                        'total': 12300,
                        'lines': [
                          {'name': 'item$i', 'quantity': 1},
                        ],
                      },
                  ],
                  'next': first ? 'cursor' : null,
                };
              },
            ),
          ),
        ),
      ),
    );
    await t.pumpAndSettle();
    for (final n in [4, 8, 12, 13]) {
      expect(find.byType(ExpansionTile), findsNothing);
      expect(find.byType(OrderReceipt), findsNWidgets(n));
      final paper = find.descendant(
        of: find.byType(OrderReceipt),
        matching: find.byType(PhysicalShape),
      );
      expect(t.widget<PhysicalShape>(paper.first).color, Colors.white);
      expect(find.text('item$n × 1'), findsOneWidget);
      if (n < 13) {
        await t.ensureVisible(find.text('Показать ещё'));
        await t.pumpAndSettle();
        await t.tap(find.text('Показать ещё'));
        await t.pumpAndSettle();
      }
    }
    expect(find.text('Показать ещё'), findsNothing);
    expect(calls, 2);
  });
  testWidgets('Receipt marks open orders until closure or cancellation', (
    t,
  ) async {
    for (final status in [
      'unconfirmed',
      'accepted',
      'preparing',
      'ready',
      'delivering',
      'delivered',
      'closed',
      'cancelled',
      'rejected',
      'transferred',
    ]) {
      await t.pumpWidget(
        MaterialApp(
          home: Material(
            child: SingleChildScrollView(
              child: OrderReceipt({
                'number': 42,
                'status': status,
                'total': 10000,
              }),
            ),
          ),
        ),
      );
      expect(
        find.text('Текущий заказ'),
        ['closed', 'cancelled', 'rejected', 'transferred'].contains(status)
            ? findsNothing
            : findsOneWidget,
        reason: status,
      );
    }
  });
  testWidgets('Receipt stays visible after tap in a narrow dark profile', (
    t,
  ) async {
    await t.pumpWidget(
      MaterialApp(
        theme: ThemeData.dark(),
        home: const Scaffold(
          body: SingleChildScrollView(
            child: SizedBox(
              width: 280,
              child: OrderReceipt({
                'number': 42,
                'mode': 'delivery',
                'status': 'closed',
                'total': 129900,
                'branch': 'Московская',
                'method': 'Наличные',
                'fee': 0,
                'discount': 20000,
                'address': 'Улица с очень длинным названием, 123',
                'lines': [
                  {
                    'name': 'Большой набор с лососем и огурцом',
                    'quantity': 2,
                    'sum': 129900,
                  },
                ],
              }),
            ),
          ),
        ),
      ),
    );
    final paper = find.descendant(
      of: find.byType(OrderReceipt),
      matching: find.byType(PhysicalShape),
    );
    expect(t.widget<PhysicalShape>(paper).color, const Color(0xff26282f));
    expect(
      DefaultTextStyle.of(t.element(find.text('ИТОГО'))).style.color,
      Colors.white,
    );
    await t.tap(find.text('Заказ № 42'));
    await t.pumpAndSettle();
    expect(find.text('ИТОГО'), findsOneWidget);
    expect(find.text('1299 ₽'), findsNWidgets(2));
    expect(find.text('0 ₽'), findsOneWidget);
    expect(find.textContaining('лососем'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
  testWidgets(
    'Reduced motion stops card sway but leaves the barcode accessible',
    (t) async {
      await t.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: MediaQuery(
              data: MediaQueryData(disableAnimations: true),
              child: SizedBox(
                width: 280,
                child: BonusCard({'number': '123456789'}),
              ),
            ),
          ),
        ),
      );
      final card = find.byType(BonusCard);
      final transform = find
          .descendant(of: card, matching: find.byType(Transform))
          .first;
      for (var step = 0; step < 3; step++) {
        if (step > 0) await t.tap(card);
        await t.pumpAndSettle();
        await t.pump(const Duration(milliseconds: 1500));
        expect(t.widget<Transform>(transform).transform.entry(0, 2), 0);
        expect(
          find.text('123456789'),
          step == 1 ? findsOneWidget : findsNothing,
        );
      }
    },
    variant: TargetPlatformVariant(<TargetPlatform>{
      TargetPlatform.android,
      TargetPlatform.iOS,
    }),
  );
  testWidgets(
    'Bonus card distinguishes zero from unavailable and fits narrow phones',
    (t) async {
      await t.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 280,
              child: BonusCard({
                'number': '123456789',
                'wallets': [
                  {'balance': 0, 'name': 'Sellkit'},
                  {'balance': 120.5, 'name': 'B'},
                ],
              }),
            ),
          ),
        ),
      );
      expect(find.text('0'), findsOneWidget);
      expect(find.text('3%'), findsOneWidget);
      expect(find.byIcon(Icons.stars_rounded), findsOneWidget);
      expect(find.text('120,5'), findsNothing);
      expect(find.text('123456789'), findsNothing);
      final size = t.getSize(find.byType(BonusCard));
      double tilt() => t
          .widget<Transform>(
            find
                .descendant(
                  of: find.byType(BonusCard),
                  matching: find.byType(Transform),
                )
                .first,
          )
          .transform
          .entry(0, 2);
      await t.pump(const Duration(milliseconds: 1500));
      expect(tilt(), greaterThan(0));
      await t.pump(const Duration(seconds: 3));
      expect(tilt(), lessThan(0));
      await t.tap(find.text('Штрихкод'));
      await t.pumpAndSettle();
      expect(tilt(), 0);
      expect(find.text('123456789'), findsOneWidget);
      expect(find.text('Штрихкод'), findsNothing);
      expect(t.getSize(find.byType(BonusCard)), size);
      await t.tap(find.byType(BonusCard));
      await t.pump();
      await t.pump(const Duration(milliseconds: 500));
      expect(tilt(), isNot(0));
      expect(find.text('Штрихкод'), findsOneWidget);
      expect(t.takeException(), isNull);
    },
    variant: TargetPlatformVariant(<TargetPlatform>{
      TargetPlatform.android,
      TargetPlatform.iOS,
    }),
  );
}
