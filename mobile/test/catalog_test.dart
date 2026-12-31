import 'package:flutter_test/flutter_test.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show CupertinoDatePicker;
import 'package:unagi_pilot/catalog.dart';
import 'package:unagi_pilot/main.dart';
import 'package:material_ui/material_ui.dart';

Json dish(String id, String category) => {
  'id': id,
  'category': category,
  'name': 'Ролл $id',
  'priceMinor': 19900,
};
Catalog sample() => Catalog({
  'revision': 12,
  'source': 'iiko',
  'products': [dish('1', 'a'), dish('2', 'b')],
  'categories': [
    ['all', 'Всё меню'],
    ['a', 'Рыба'],
    ['b', 'Овощи'],
  ],
  'parents': [
    {
      'name': 'Основное',
      'categoryIds': ['a'],
    },
    {
      'name': 'Закуски',
      'categoryIds': ['b'],
    },
  ],
});

class LocalBasket extends Basket {
  LocalBasket() : super(sample());
  @override
  Future<int> quote() async => total;
  @override
  Future<Json> delivery(String address) async => {
    'delivery': {
      'branchId': 'a',
      'branchName': 'Точка с длинным названием на улице Шамиля Джикаева',
      'minutes': 75,
    },
    'totalMinor': total + 5000,
    'deliveryFeeMinor': 5000,
  };
}

void main() {
  testWidgets(
    'Single-page basket on a narrow phone updates extras and reaches review',
    (t) async {
      await t.binding.setSurfaceSize(const Size(320, 720));
      addTearDown(() => t.binding.setSurfaceSize(null));
      final cart = LocalBasket();
      cart.add(cart.menu.dishes['1']!, {});
      cart.menu.dishes['2']!.data['name'] = 'Соус сырный';
      var saves = 0;
      await t.pumpWidget(
        MaterialApp(
          home: Receive(
            cart,
            save: () => saves++,
            load: (_) async => {
              'branches': [
                {
                  'name': 'Точка',
                  'address': 'Лесная, 1',
                  'id': 'a',
                  'opening': '00:00',
                  'closing': '00:00',
                  'pickupMinutes': 47,
                  'appPayments': [
                    {
                      'id': 'unagi-1-cash',
                      'name': 'Наличные',
                      'modes': ['pickup'],
                      'available': true,
                    },
                    {
                      'id': 'unagi-1-sbp',
                      'name': 'СБП',
                      'modes': ['pickup'],
                      'available': false,
                      'reason': 'Онлайн-оплата пока не подключена',
                    },
                    {
                      'id': 'unagi-1-card',
                      'name': 'Картой онлайн',
                      'modes': ['delivery'],
                      'available': false,
                    },
                  ],
                  'modes': {'pickup': true, 'scheduled': true},
                },
              ],
            },
          ),
        ),
      );
      await t.pumpAndSettle();
      Future<void> tap(Finder f) async {
        await t.ensureVisible(f);
        await t.pumpAndSettle();
        await t.tap(f);
        await t.pumpAndSettle();
      }

      expect(find.byType(AppBar), findsNothing);
      expect(find.byIcon(Icons.more_horiz), findsNothing);
      final backPosition = t.getCenter(find.byType(BackButton));
      await tap(find.byIcon(Icons.add).first);
      expect(cart.total, 39800);
      expect(find.text('Соус сырный'), findsOneWidget);
      expect(
        t
            .widget<ListView>(find.byKey(const PageStorageKey('cart-extras')))
            .scrollDirection,
        Axis.horizontal,
      );
      await tap(find.byIcon(Icons.add).at(1));
      expect(cart.total, 59700);
      expect(saves, 2);
      await tap(find.text('Самовывоз'));
      await tap(find.text('Точка'));
      final hours = find.byKey(const ValueKey('receive-hour'));
      final minutes = find.byKey(const ValueKey('receive-minute'));
      expect(t.getSize(hours), const Size(40, 40));
      expect(t.getSize(minutes), const Size(40, 40));
      expect(find.byKey(const ValueKey('arrow-Когда получить')), findsNothing);
      expect(
        t.getTopRight(minutes).dx,
        t.getTopRight(find.byKey(const ValueKey('arrow-Оплата'))).dx,
      );
      await tap(minutes);
      expect(find.text('Ко времени'), findsOneWidget);
      final picker = t.widget<CupertinoDatePicker>(
        find.byType(CupertinoDatePicker),
      );
      expect(picker.minuteInterval, 10);
      expect(picker.use24hFormat, isTrue);
      final lead = picker.initialDateTime.difference(
        DateTime.now().toUtc().add(const Duration(hours: 3)),
      );
      expect(lead.inMinutes, inInclusiveRange(46, 57));
      expect(
        find.descendant(
          of: hours,
          matching: find.text(
            picker.initialDateTime.hour.toString().padLeft(2, '0'),
          ),
        ),
        findsOneWidget,
      );
      picker.onDateTimeChanged(
        picker.initialDateTime.add(const Duration(minutes: 10)),
      );
      await t.pumpAndSettle();
      await tap(find.textContaining('Выбрать ·'));
      expect(find.text('Выберите способ оплаты'), findsOneWidget);
      await tap(find.text('Когда получить'));
      await tap(find.text('Как можно скорее'));
      await tap(find.text('Выберите способ оплаты'));
      expect(find.text('Картой онлайн'), findsNothing);
      expect(
        t.widget<ListTile>(find.widgetWithText(ListTile, 'СБП')).enabled,
        isFalse,
      );
      await tap(find.text('Наличные'));
      await tap(find.text('Проверить заказ'));
      expect(t.getCenter(find.byType(BackButton)), backPosition);
      expect(find.byType(BackButton).hitTestable(), findsOneWidget);
      expect(find.text('Проверить наличие и сумму'), findsOneWidget);
      expect(find.text('597 ₽'), findsOneWidget);
    },
  );
  test('Group rules, defaults, free portions and extras apply per dish', () {
    final d = Dish({
      ...dish('1', 'a'),
      'modifierGroups': [
        {
          'restrictions': {'minQuantity': 1, 'maxQuantity': 3},
          'items': [
            {
              'name': 'Соус',
              'priceMinor': 4900,
              'restrictions': {
                'freeQuantity': 1,
                'defaultQuantity': 1,
                'maxQuantity': 2,
              },
            },
            {'priceMinor': 100, 'isHidden': true},
          ],
        },
      ],
    });
    expect(d.cost({}), isNull);
    expect(d.cost(d.defaults()), 19900);
    expect(d.cost({(0, 0): 2}), 24800);
    expect(d.cost({(0, 0): 3}), isNull);
    expect(d.cost({(0, 1): 1}), isNull);
    expect(d.cost({(5, 1): 1}), isNull);
  });
  test('Cart keeps IDs, caps quantity and restores from JSON', () {
    final menu = sample();
    final basket = Basket(menu);
    for (int i = 0; i < 32; i++) {
      basket.add(menu.dishes['1']!, {});
    }
    expect(basket.total, 30 * 19900);
    final restored = Basket(menu)..restore(basket.encode());
    expect(restored.total, basket.total);
    expect(restored.encode(), '[["1",30]]');
    expect(menu.departments.length, 2);
    expect(price(19950), '199,50 ₽');
  });
  testWidgets('Search across groups, open a dish and return to menu', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final basket = Basket(sample());
    await tester.pumpWidget(
      MaterialApp(home: Store(cart: basket, active: false)),
    );
    await tester.pumpAndSettle();
    expect(find.text('Для тебя'), findsOneWidget);
    await tester.tap(find.text('Основное'));
    await tester.pumpAndSettle();
    expect(find.text('Рыба'), findsWidgets);
    await tester.drag(find.text('Ролл 1'), const Offset(-500, 0));
    await tester.pumpAndSettle();
    expect(find.text('Ролл 2'), findsOneWidget);
    await tester.enterText(find.byType(TextField), 'Ролл 1');
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(InkWell, 'Ролл 1').last);
    await tester.pumpAndSettle();
    expect(find.text('Состав'), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(basket.lines, isEmpty);
  });

  testWidgets(
    'Compact phone with a cover keeps the first row behind the fold',
    (tester) async {
      tester.view.physicalSize = const Size(360, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final menu = sample();
      menu.covers.add({'video': '', 'title': 'UNAGI'});
      await tester.pumpWidget(
        MaterialApp(home: Store(cart: Basket(menu), active: false)),
      );
      await tester.pumpAndSettle();
      expect(find.text('Ролл 1').hitTestable(), findsNothing);
      await tester.tap(find.byType(TextField));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Основное'));
      await tester.pumpAndSettle();
      expect(find.text('Ролл 1').hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('Only classic pepperoni uses the bundled silent animation', (
    tester,
  ) async {
    const classic = 'fd4d23ab-84ee-476f-baac-2c242cac3500';
    for (final (id, reduced) in [
      (classic, true),
      ('other', false),
      (classic, false),
    ]) {
      final item = Dish({...dish('1', 'a'), 'productId': id});
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(disableAnimations: reduced),
            child: Details(item, null, key: ValueKey((id, reduced))),
          ),
        ),
      );
      if (id != classic || reduced) {
        expect(find.byType(Film), findsNothing);
      } else {
        final film = tester.widget<Film>(find.byType(Film));
        expect(film.url, 'assets/pepperoni.mp4');
        expect(film.asset && film.silent, isTrue);
      }
    }
  });
  testWidgets('BBQ uses a silent clip and keeps the photo for reduced motion', (
    tester,
  ) async {
    const bbq = 'd7336514-a39c-43ad-a5a3-2d6131f7d64e';
    for (final (id, reduced) in [(bbq, false), (bbq, true), ('other', false)]) {
      final item = Dish({...dish('1', 'a'), 'productId': id});
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(disableAnimations: reduced),
            child: Details(item, null, key: ValueKey((id, reduced))),
          ),
        ),
      );
      if (id == bbq && !reduced) {
        final film = tester.widget<Film>(find.byType(Film));
        expect(film.url, 'assets/bbq-pizza.mp4');
        expect(film.silent && film.asset, isTrue);
      } else {
        expect(find.byType(Film), findsNothing);
      }
      expect(
        find.image(const AssetImage('assets/bbq-pizza.png')),
        id == bbq ? findsOneWidget : findsNothing,
      );
    }
  });
  testWidgets('Required extras can be inspected on a compact screen', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final d = Dish({
      ...dish('1', 'a'),
      'modifierGroups': [
        {
          'name': 'Добавить соус',
          'restrictions': {'minQuantity': 1, 'maxQuantity': 3},
          'items': [
            {
              'name': 'Соус',
              'priceMinor': 4900,
              'restrictions': {'freeQuantity': 0, 'maxQuantity': 2},
            },
          ],
        },
      ],
    });
    await tester.pumpWidget(MaterialApp(home: Details(d, null)));
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.expand_less));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Соус'));
    await tester.pumpAndSettle();
    expect(find.text('248 ₽'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Pickup is available with incomplete delivery details', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(320, 720));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    Future<Json> load(String path) async => path == 'config'
        ? {
            'liftPriceMinor': 5000,
            'branches': [
              {
                'id': 'a',
                'name': 'Точка',
                'address': 'Адрес',
                'modes': {'pickup': true},
              },
            ],
          }
        : {
            'streets': [
              [
                'Город, Лесная',
                [
                  ['5', 'abcdef1234567890'],
                  ['5А', 'abcdef1234567891'],
                ],
              ],
              ['Город, Лесной проезд', []],
            ],
          };
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: Receive(LocalBasket(), load: load)),
      ),
    );
    expect(find.text('Подъём'), findsNothing);
    await tester.tap(find.text('Доставка'));
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.search), findsOneWidget);
    expect(find.text('Дом'), findsOneWidget);
    expect(find.text('Квартира / офис'), findsOneWidget);
    await tester.enterText(find.byType(TextField).at(2), '27');
    expect(find.textContaining('OpenStreetMap'), findsNothing);
    await tester.tap(find.byTooltip('Источник адресов'));
    await tester.pumpAndSettle();
    expect(find.textContaining('OpenStreetMap'), findsOneWidget);
    await tester.tap(find.text('Закрыть'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).first, 'Лес');
    await tester.pumpAndSettle();
    final dropdown = find.descendant(
      of: find.byType(Suggestions),
      matching: find.byType(Divider),
    );
    expect(dropdown, findsOneWidget);
    await tester.ensureVisible(find.text('Город, Лесная'));
    await tester.tap(find.text('Город, Лесная'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(1), '5');
    await tester.pumpAndSettle();
    expect(dropdown, findsOneWidget);
    final suggestion = find.widgetWithText(ListTile, '5');
    await tester.ensureVisible(suggestion);
    await tester.tap(suggestion);
    await tester.pumpAndSettle();
    expect(find.text('Квартира / офис'), findsOneWidget);
    expect(dropdown, findsNothing);
    expect(find.text('27'), findsOneWidget);
    expect(find.text('75 мин'), findsOneWidget);
    Future<void> chooseLift(String option) async {
      final picker = find.byType(DropdownButton<int>);
      await tester.ensureVisible(picker);
      await tester.tap(picker);
      await tester.pumpAndSettle();
      await tester.tap(find.text(option).last);
      await tester.pumpAndSettle();
    }

    expect(find.text('Подъём'), findsOneWidget);
    expect(
      tester.getTopRight(find.byKey(const ValueKey('lift-icon'))).dx,
      lessThan(tester.getTopLeft(find.text('Подъём')).dx),
    );
    expect(find.text('Выберите, нужен ли подъём'), findsOneWidget);
    await tester.tap(find.text('Выберите, нужен ли подъём'));
    await tester.pumpAndSettle();
    expect(find.byType(DropdownButton<int>).hitTestable(), findsOneWidget);
    await chooseLift('Нужен подъём · 50 ₽');
    expect(find.text('Выберите, нужен ли подъём'), findsNothing);
    expect(find.text('Подъём × 1'), findsOneWidget);
    expect(find.text('100 ₽'), findsOneWidget);
    await tester.tap(find.text('Выберите время'));
    await tester.pumpAndSettle();
    expect(find.text('Эта точка не принимает предзаказы.'), findsOneWidget);
    expect(find.byType(CupertinoDatePicker), findsNothing);
    await tester.tap(find.text('Как можно скорее'));
    await tester.pumpAndSettle();
    expect(find.text('Выберите способ оплаты'), findsOneWidget);
    await chooseLift('Не выбрано');
    expect(find.text('Подъём'), findsOneWidget);
    await chooseLift('Без подъёма');
    expect(find.text('Выберите, нужен ли подъём'), findsNothing);
    expect(find.text('Подъём × 1'), findsNothing);
    await chooseLift('Нужен подъём · 50 ₽');
    expect(find.text('50 ₽'), findsWidgets);
    await tester.enterText(find.byType(TextField).first, 'Лес');
    await tester.pumpAndSettle();
    expect(find.text('Дом'), findsOneWidget);
    expect(find.text('27'), findsNothing);
    expect(find.text('75 мин'), findsNothing);
    await tester.ensureVisible(find.text('Самовывоз'));
    await tester.tap(find.text('Самовывоз'));
    await tester.pumpAndSettle();
    expect(find.text('Точка'), findsOneWidget);
    expect(find.text('Подъём × 1'), findsNothing);
    expect(find.text('Подъём'), findsNothing);
    expect(find.text('Город и улица'), findsNothing);
    expect(find.text('Комментарий к заказу'), findsOneWidget);
  });
}
