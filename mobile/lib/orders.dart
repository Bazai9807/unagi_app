part of 'main.dart';

final tracker = Tracker();

class Tracker extends ValueNotifier<List<Json>> {
  Tracker() : super([]);
  final plugin = FlutterLocalNotificationsPlugin();
  Timer? timer;
  late final Future<void> ready = init();
  static const service = MethodChannel('unagi/orders');
  bool get android => defaultTargetPlatform == TargetPlatform.android;
  bool polling = false, allowed = false;
  Future<void> syncIcon() async {
    if (!android) return;
    final session = bearer;
    try {
      if (session == null) {
        await service.invokeMethod<void>('iconPolicy');
      } else if (await service.invokeMethod<bool>('iconsAllowed') == true) {
        final policy = await api('auth/icons', {});
        if (session == bearer) {
          await service.invokeMethod<void>('iconPolicy', jsonEncode(policy));
        }
      }
    } catch (_) {
      // Offline devices keep the last valid schedule.
    }
  }

  Future<void> init() async {
    try {
      bearer = await vault.read(key: 'session');
      if (android) {
        final old = await service.invokeMethod<String>('legacy');
        if (old != null && old.isNotEmpty) {
          if (bearer == null) {
            await vault.write(key: 'session', value: old);
            bearer = old;
          }
          await service.invokeMethod('forgetLegacy');
        }
      }
    } catch (_) {}
    unawaited(syncIcon());
    try {
      await plugin.initialize(
        settings: const InitializationSettings(
          android: AndroidInitializationSettings('@mipmap/ic_launcher'),
          iOS: DarwinInitializationSettings(
            requestAlertPermission: false,
            requestBadgePermission: false,
            requestSoundPermission: false,
          ),
        ),
      );
      allowed =
          (await SharedPreferences.getInstance()).getBool('unagi.notify') ??
          false;
    } catch (_) {}
  }

  bool requesting = false;
  Future<void> firstPermission({bool login = false}) async {
    await ready;
    final prefs = await SharedPreferences.getInstance();
    final key = login ? 'unagi.notify.login' : 'unagi.notify.start';
    if (requesting ||
        prefs.getBool(key) == true ||
        prefs.getBool('unagi.notify.disabled') == true) {
      return;
    }
    requesting = true;
    try {
      await permission(null, true);
      await prefs.setBool(key, true);
    } on PlatformException {
      /* Retry when the app returns to the foreground. */
    } finally {
      requesting = false;
    }
  }

  Future<void> permission(BuildContext? context, bool enabled) async {
    await ready;
    final granted = !enabled
        ? false
        : await plugin
                  .resolvePlatformSpecificImplementation<
                    AndroidFlutterLocalNotificationsPlugin
                  >()
                  ?.requestNotificationsPermission() ??
              await plugin
                  .resolvePlatformSpecificImplementation<
                    IOSFlutterLocalNotificationsPlugin
                  >()
                  ?.requestPermissions(alert: true, badge: true, sound: true) ??
              false;
    allowed = granted;
    if (!enabled) {
      if (android) await service.invokeMethod('stop');
      await plugin.cancelAll();
    }
    if (granted) unawaited(refresh());
    await (await SharedPreferences.getInstance()).setBool(
      'unagi.notify',
      granted,
    );
    if (context != null) {
      await (await SharedPreferences.getInstance()).setBool(
        'unagi.notify.disabled',
        !enabled,
      );
    }
    if (context != null && context.mounted) {
      Navigator.pop(context);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            granted
                ? android
                      ? 'Уведомления о заказах включены'
                      : 'Уведомления включены при работе приложения'
                : enabled
                ? 'Проверьте разрешение в настройках телефона'
                : 'Уведомления отключены',
          ),
        ),
      );
    }
  }

  Future<void> clear() async {
    bearer = null;
    unawaited(syncIcon());
    value = [];
    await vault.delete(key: 'session');

    try {
      if (android) await service.invokeMethod('stop');
      await plugin.cancelAll();
    } catch (_) {}
  }

  void start() {
    refresh();
    timer?.cancel();
    timer = Timer.periodic(const Duration(seconds: 22), (_) => refresh());
  }

  void stop() => timer?.cancel();
  Future<void> refresh() async {
    await ready;
    if (polling || bearer == null) return;
    final owner = bearer;
    polling = true;
    try {
      final data = await api('orders/active');
      if (owner != bearer) return;
      final rows = List<Json>.from(data['orders']);
      final prior = {for (final o in value) o['id']: o['status']};
      value = rows.where((o) => o['active'] == true).toList();
      if (allowed && android) {
        if (value.isNotEmpty &&
            WidgetsBinding.instance.lifecycleState ==
                AppLifecycleState.resumed) {
          await service.invokeMethod('start', owner);
        }
        return;
      }
      if (allowed) {
        for (final o in rows) {
          if (owner != bearer) return;
          final prev = prior[o['id']];
          if (prev == o['status'] || prev == null && o['active'] != true) {
            continue;
          }
          await plugin.show(
            id: o['id'].toString().codeUnits.fold<int>(
              0,
              (n, i) => (n * 31 + i) & 0x7fffffff,
            ),
            title: 'UNAGI · № ${o['number']}',
            body: states[o['status']] ?? 'Статус изменился',
            notificationDetails: NotificationDetails(
              android: AndroidNotificationDetails(
                'orders',
                'Заказы',
                ongoing: o['active'] == true,
                onlyAlertOnce: true,
                showProgress: o['active'] == true,
                maxProgress: 3,
                progress: stage(o['status']),
              ),
              iOS: const DarwinNotificationDetails(),
            ),
          );
        }
      }
    } on Problem catch (e) {
      if (e.status == 401 && owner == bearer) await clear();
    } catch (_) {
      if (value.isNotEmpty) {
        value = [
          for (final o in value) {...o, 'stale': true},
        ];
      }
    } finally {
      polling = false;
    }
  }
}

String destination(Json o) => o['mode'] == 'pickup'
    ? 'Самовывоз · ${o['branch'] ?? ''}'
    : o['address'] ?? o['branch'] ?? 'Доставка';

class TrackingBar extends StatefulWidget {
  const TrackingBar({
    super.key,
    required this.total,
    required this.hasItems,
    required this.onBasket,
  });
  final int total;
  final bool hasItems;
  final VoidCallback onBasket;
  @override
  State<TrackingBar> createState() => _TrackingBarState();
}

class _TrackingBarState extends State<TrackingBar> {
  double x = 0;
  @override
  void didUpdateWidget(TrackingBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.hasItems) x = 0;
  }

  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Json>>(
    valueListenable: tracker,
    builder: (_, rows, child) {
      if (rows.isEmpty) return const SizedBox.shrink();
      final o = rows.first;
      final step = stage(o['status']);
      final courier = o['courierPhone'] as String?;
      final night = Theme.of(context).brightness == Brightness.dark;
      final ink = night ? white : const Color(0xff271d18);
      final secondary = night
          ? const Color(0xffc7c4c3)
          : const Color(0xff665951);
      final accent = night ? const Color(0xffff994f) : orange;
      final track = night ? const Color(0xff53545b) : const Color(0xffded8d4);
      final pickup = o['mode'] == 'pickup';
      final stale = o['stale'] == true;
      final due = o['due'];
      final status = stale
          ? 'Статус уточняется'
          : states[o['status']] ?? 'Уточняем';
      final canCall =
          o['mode'] == 'delivery' &&
          o['status'] == 'delivering' &&
          !stale &&
          courier != null &&
          RegExp(r'^\+7\d{10}$').hasMatch(courier);
      final icons = [
        Icons.schedule,
        Icons.soup_kitchen_outlined,
        pickup ? Icons.storefront_outlined : Icons.delivery_dining,
        Icons.done_all,
      ];
      return AnimatedSlide(
        offset: Offset(x, 0),
        duration: const Duration(milliseconds: 220),
        child: GestureDetector(
          onHorizontalDragEnd: widget.hasItems
              ? null
              : (d) => setState(
                  () => x = x != 0
                      ? 0
                      : (d.primaryVelocity ?? 0) < 0
                      ? -.95
                      : .95,
                ),
          onTap: () {
            if (x != 0) {
              setState(() => x = 0);
            } else {
              profile(context);
            }
          },
          child: DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: appCorners,
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: night
                    ? const [
                        Color(0xff352a25),
                        Color(0xff222329),
                        Color(0xff202127),
                      ]
                    : const [Color(0xfffff0df), white, Color(0xfffffaf6)],
              ),
              border: Border.all(color: accent.withValues(alpha: .23)),
            ),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 12, 8),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          alignment: Alignment.centerLeft,
                          child: Text(
                            status,
                            style: TextStyle(
                              color: ink,
                              fontSize: 20,
                              height: 1.15,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -.45,
                            ),
                          ),
                        ),
                      ),
                      if (!stale && due is int)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: Text(
                            'К ${TimeOfDay.fromDateTime(DateTime.fromMillisecondsSinceEpoch(due)).format(context)}',
                            style: TextStyle(
                              color: accent,
                              fontSize: 15,
                              height: 1.15,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      Icon(
                        Icons.chevron_right_rounded,
                        size: 20,
                        color: secondary,
                      ),
                    ],
                  ),
                  Text(
                    '№ ${o['number']}  ·  ${destination(o)}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: secondary,
                      fontSize: 13,
                      height: 1.2,
                    ),
                  ),
                  SizedBox(
                    height: 48,
                    child: Row(
                      children: [
                        Expanded(
                          child: Semantics(
                            label: 'Этап ${step + 1} из 4',
                            child: Row(
                              children: [
                                for (final (i, icon) in icons.indexed) ...[
                                  if (i > 0)
                                    Expanded(
                                      child: AnimatedContainer(
                                        duration: const Duration(
                                          milliseconds: 320,
                                        ),
                                        height: 3,
                                        color: i <= step ? accent : track,
                                      ),
                                    ),
                                  AnimatedContainer(
                                    duration: const Duration(milliseconds: 260),
                                    width: 28,
                                    height: 28,
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: i == step
                                          ? orange
                                          : i < step
                                          ? accent.withValues(alpha: .15)
                                          : track.withValues(alpha: .45),
                                      boxShadow: i == step
                                          ? [
                                              BoxShadow(
                                                color: accent.withValues(
                                                  alpha: .16,
                                                ),
                                                spreadRadius: 4,
                                              ),
                                            ]
                                          : null,
                                    ),
                                    child: Icon(
                                      icon,
                                      size: 17,
                                      color: i == step
                                          ? white
                                          : i < step
                                          ? accent
                                          : secondary,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                        if (canCall)
                          Padding(
                            padding: const EdgeInsets.only(left: 6),
                            child: IconButton.filledTonal(
                              style: IconButton.styleFrom(
                                backgroundColor: accent.withValues(alpha: .14),
                                foregroundColor: accent,
                              ),
                              tooltip: 'Позвонить курьеру',
                              icon: const Icon(Icons.phone_outlined, size: 21),
                              onPressed: () => external(
                                context,
                                Uri(scheme: 'tel', path: courier),
                              ),
                            ),
                          ),
                        if (widget.hasItems)
                          Padding(
                            padding: EdgeInsets.only(left: canCall ? 2 : 12),
                            child: SizedBox(
                              width: 88,
                              height: 46,
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                  backgroundColor: orange,
                                  foregroundColor: white,
                                  shape: appShape,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                  ),
                                ),
                                onPressed: widget.onBasket,
                                child: FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      const Text(
                                        'Корзина',
                                        style: TextStyle(
                                          fontSize: 11,
                                          height: 1.15,
                                        ),
                                      ),
                                      Text(
                                        price(widget.total),
                                        style: const TextStyle(
                                          fontSize: 15,
                                          height: 1.25,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    },
  );
}

class History extends StatefulWidget {
  const History({super.key, this.fetch = api});
  final Future<Json> Function(String, Json) fetch;
  @override
  State<History> createState() => _HistoryState();
}

class _HistoryState extends State<History> {
  List<Json> rows = [];
  String? next;
  int limit = 4;
  bool busy = false;
  String error = '';
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load({bool more = false, String? cancel}) async {
    if (busy) return;
    if (more && rows.length >= limit + 4) {
      setState(() => limit += 4);
      return;
    }
    setState(() {
      busy = true;
      error = '';
    });
    try {
      if (cancel != null) {
        await api('orders/cancel', {'id': cancel});
        unawaited(tracker.refresh());
      }
      final result = await widget.fetch('orders/history', {
        'before': more ? next : null,
      });
      rows = [if (more) ...rows, ...List<Json>.from(result['orders'])];
      next = result['next'];
      limit = more ? limit + 4 : 4;
    } catch (e) {
      error = message(e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      Row(
        children: [
          const Expanded(
            child: Text(
              'История заказов',
              style: TextStyle(fontSize: 21, fontWeight: FontWeight.w600),
            ),
          ),
          IconButton(
            onPressed: busy ? null : () => load(),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      if (busy) const LinearProgressIndicator(),
      if (error.isNotEmpty)
        Text(error)
      else if (rows.isEmpty && !busy)
        const Text('Заказов пока нет'),
      for (final o in rows.take(limit))
        OrderReceipt(
          o,
          key: ValueKey(o['id']),
          actions: [
            if (o['pending'] == true)
              const Text('Ожидаем отмены')
            else if (o['canCancel'] == true && o['stale'] != true)
              TextButton(
                onPressed: busy
                    ? null
                    : () async {
                        if (await confirmAction(
                              context,
                              'Отменить заказ № ${o['number']}?',
                              'Отменить заказ',
                            ) &&
                            mounted) {
                          await load(cancel: o['id']);
                        }
                      },
                child: const Text('Отменить заказ'),
              ),
          ],
        ),
      if (next != null || limit < rows.length)
        TextButton(
          onPressed: busy
              ? null
              : () {
                  if (next == null) {
                    setState(() => limit += 4);
                  } else {
                    load(more: true);
                  }
                },
          child: const Text('Показать ещё'),
        ),
    ],
  );
}

Future<bool> confirmAction(
  BuildContext context,
  String title,
  String action,
) async =>
    await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Назад'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(action),
          ),
        ],
      ),
    ) ??
    false;

class OrderReceipt extends StatelessWidget {
  const OrderReceipt(this.order, {super.key, this.actions = const []});
  final Json order;
  final List<Widget> actions;
  static const bold = TextStyle(fontSize: 19, fontWeight: FontWeight.w800);
  Widget line(String name, String? amount, {bool total = false}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(flex: 3, child: Text(name, style: total ? bold : null)),
        if (amount != null) ...[
          const SizedBox(width: 10),
          Flexible(
            flex: 2,
            fit: FlexFit.tight,
            child: Text(
              amount,
              textAlign: TextAlign.end,
              style: total
                  ? bold
                  : const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ],
    ),
  );

  Widget _divider(bool night) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: LayoutBuilder(
      builder: (_, c) => Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: List.generate(
          (c.maxWidth / 8).floor(),
          (_) => SizedBox(
            width: 4,
            height: 1,
            child: ColoredBox(
              color: night ? const Color(0xff72747c) : const Color(0xffaaa9a5),
            ),
          ),
        ),
      ),
    ),
  );
  @override
  Widget build(BuildContext context) {
    final o = order;
    final night = Theme.of(context).brightness == Brightness.dark;
    final divider = _divider(night);
    final note = TextStyle(
      color: night ? const Color(0xffc7c8ce) : const Color(0xff59595c),
      fontSize: 13,
      height: 1.4,
    );
    final created = DateTime.tryParse(o['created'] ?? '')?.toLocal();
    String pad(int n) => n.toString().padLeft(2, '0');
    final pickup = o['mode'] == 'pickup';
    final branch = o['branch']?.toString().trim() ?? '';
    final address = o['address']?.toString().trim() ?? '';
    final discount = o['discount'];
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 8, 4, 12),
      child: PhysicalShape(
        color: night ? const Color(0xff26282f) : white,
        shadowColor: Colors.black38,
        elevation: 3,
        clipper: const _ReceiptEdges(),
        clipBehavior: Clip.antiAlias,
        child: DefaultTextStyle(
          style: TextStyle(
            color: night ? white : const Color(0xff19191b),
            fontSize: 15,
            height: 1.32,
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 23, 18, 22),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'UNAGI',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 20,
                    letterSpacing: 3,
                  ),
                ),
                if (branch.isNotEmpty)
                  Text(branch, textAlign: TextAlign.center, style: note),
                divider,
                Text('Заказ № ${o['number'] ?? '—'}', style: bold),
                if (created != null)
                  Text(
                    '${pad(created.day)}.${pad(created.month)}.${created.year}  ·  ${pad(created.hour)}:${pad(created.minute)}',
                    style: note,
                  ),
                const SizedBox(height: 8),
                Text(
                  "${pickup ? 'Самовывоз' : 'Доставка'} · ${states[o['status']] ?? 'Статус уточняется'}",
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                if (!pickup && address.isNotEmpty) Text(address, style: note),
                divider,
                for (final l in o['lines'] ?? [])
                  line(
                    "${l['name']} × ${l['quantity']}",
                    l['sum'] is int ? price(l['sum']) : null,
                  ),
                if (!pickup && o['fee'] is int)
                  line('Доставка', price(o['fee'])),
                if (!pickup && discount is int && discount > 0)
                  Text(
                    'Скидка на доставку учтена · ${price(discount)}',
                    style: note,
                  ),
                divider,
                line('ИТОГО', price(o['total']), total: true),
                if ((o['method'] ?? '').toString().trim().isNotEmpty)
                  Text("Оплата · ${o['method']}", style: note),
                ...actions,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ReceiptEdges extends CustomClipper<Path> {
  const _ReceiptEdges();
  @override
  Path getClip(Size size) {
    final count = math.max(1, (size.width / 12).round());
    final step = size.width / count;
    final path = Path();
    for (var i = 0; i < count; i++) {
      path.lineTo((i + .5) * step, 5);
      path.lineTo((i + 1) * step, 0);
    }
    path.lineTo(size.width, size.height);
    for (var i = count; i > 0; i--) {
      path.lineTo((i - .5) * step, size.height - 5);
      path.lineTo((i - 1) * step, size.height);
    }
    return path..close();
  }

  @override
  bool shouldReclip(_ReceiptEdges oldClipper) => false;
}
