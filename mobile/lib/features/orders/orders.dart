part of '../../main.dart';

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
    unawaited(profileCache.warm());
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
    await guestPush.init();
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

  Future<bool> requestPermission() async =>
      await plugin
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
  Future<void> permission(BuildContext? context, bool enabled) async {
    await ready;
    final granted = enabled && await requestPermission();
    allowed = granted;
    if (!enabled) {
      await guestPush.disable('orders');
    }
    unawaited(guestPush.sync());
    if (!enabled) {
      if (android) await service.invokeMethod('stop');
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
                ? 'Уведомления о заказах включены'
                : enabled
                ? 'Проверьте разрешение в настройках телефона'
                : 'Уведомления о заказах отключены',
          ),
        ),
      );
    }
  }

  Future<void> clear() async {
    profileCache.clear();
    bearer = null;
    await guestPush.clear();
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
    timer = Timer.periodic(const Duration(seconds: 11), (timer) {
      if (value.isNotEmpty || timer.tick.isEven) refresh();
    });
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
      if (allowed && !guestPush.remoteOrders) {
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

class TrackingBar extends StatelessWidget {
  const TrackingBar({super.key, this.progress = 1});
  final double progress;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Json>>(
    valueListenable: tracker,
    builder: (_, rows, child) {
      if (rows.isEmpty) return const SizedBox.shrink();
      final o = rows.first;
      final step = o['mode'] == 'pickup' && o['status'] == 'ready'
          ? 2
          : stage(o['status']);
      final courier = o['courierPhone'] as String?;
      final pickup = o['mode'] == 'pickup';
      final stale = o['stale'] == true;
      final due = o['due'];
      final status = stale
          ? 'Статус уточняется'
          : pickup && o['status'] == 'ready'
          ? 'Готов к выдаче'
          : o['status'] == 'delivering' && o['etaMinutes'] is int
          ? 'В пути · примерно ${o['etaMinutes']} мин'
          : o['status'] == 'delivering' && o['stopsAhead'] is int
          ? (o['stopsAhead'] == 0
                ? 'В пути · вы следующие'
                : 'В пути · доставок перед вами: ${o['stopsAhead']}')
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
      return GestureDetector(
        onTap: () => profile(context),
        child: AnnotatedRegion<SystemUiOverlayStyle>(
          value: SystemUiOverlayStyle.light.copyWith(
            statusBarColor: Colors.transparent,
          ),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: orange,
              borderRadius: BorderRadius.vertical(
                top: appCorner * (1 - progress),
                bottom: appCorner * progress,
              ),
            ),
            child: Padding(
              padding: EdgeInsets.fromLTRB(
                14,
                MediaQuery.viewPaddingOf(context).top * progress + 16,
                12,
                8 + MediaQuery.viewPaddingOf(context).bottom * (1 - progress),
              ),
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
                              color: white,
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
                              color: white,
                              fontSize: 15,
                              height: 1.15,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                      Icon(Icons.chevron_right_rounded, size: 20, color: white),
                    ],
                  ),
                  Text(
                    '№ ${o['number']}  ·  ${destination(o)}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: white, fontSize: 13, height: 1.2),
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
                                        color: i <= step
                                            ? white
                                            : Colors.white38,
                                      ),
                                    ),
                                  AnimatedContainer(
                                    duration: const Duration(milliseconds: 260),
                                    width: 28,
                                    height: 28,
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: i == step
                                          ? white
                                          : i < step
                                          ? Colors.white30
                                          : Colors.white12,
                                      boxShadow: i == step
                                          ? [
                                              BoxShadow(
                                                color: Colors.white24,
                                                spreadRadius: 4,
                                              ),
                                            ]
                                          : null,
                                    ),
                                    child: Icon(
                                      icon,
                                      size: 17,
                                      color: i == step
                                          ? orange
                                          : i < step
                                          ? white
                                          : Colors.white70,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                        if (!stale &&
                            o['position'] is Map &&
                            o['status'] == 'delivering' &&
                            DateTime.now().millisecondsSinceEpoch -
                                    (o['position']['at'] as int) <
                                90000)
                          IconButton(
                            tooltip:
                                'Курьер на карте · ${TimeOfDay.fromDateTime(DateTime.fromMillisecondsSinceEpoch(o['position']['at'])).format(context)}',
                            icon: const Icon(Icons.map_outlined, color: white),
                            onPressed: () => external(
                              context,
                              Uri.https('yandex.ru', '/maps/', {
                                'pt':
                                    '${o['position']['lon']},${o['position']['lat']}',
                                'z': '16',
                              }),
                            ),
                          ),
                        if (canCall)
                          Padding(
                            padding: const EdgeInsets.only(left: 6),
                            child: IconButton.filledTonal(
                              style: IconButton.styleFrom(
                                backgroundColor: white,
                                foregroundColor: orange,
                              ),
                              tooltip: 'Позвонить курьеру',
                              icon: const Icon(Icons.phone_outlined, size: 21),
                              onPressed: () => external(
                                context,
                                Uri(scheme: 'tel', path: courier),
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
    final cached = widget.fetch == api
        ? profileCache.values['orders/history']
        : null;
    if (cached != null) {
      rows = List<Json>.from(cached['orders']);
      next = cached['next'];
    }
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
      final result = !more && widget.fetch == api
          ? await profileCache.read('orders/history')
          : await widget.fetch('orders/history', {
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
