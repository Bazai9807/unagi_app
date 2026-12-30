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
  const TrackingBar({super.key});
  @override
  State<TrackingBar> createState() => _TrackingBarState();
}

class _TrackingBarState extends State<TrackingBar> {
  double x = 0;
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<List<Json>>(
    valueListenable: tracker,
    builder: (_, rows, child) {
      if (rows.isEmpty) return const SizedBox.shrink();
      final o = rows.first;
      final step = stage(o['status']);
      return AnimatedSlide(
        offset: Offset(x, 0),
        duration: const Duration(milliseconds: 220),
        child: GestureDetector(
          onHorizontalDragEnd: (d) => setState(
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
          child: Material(
            elevation: 8,
            borderRadius: BorderRadius.circular(22),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '№ ${o['number']} · ${states[o['status']] ?? 'Уточняем'}',
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        Text(
                          destination(o),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        if (o['stale'] == true)
                          const Text('Статус уточняется')
                        else if (o['due'] is int)
                          Text(
                            'К ${TimeOfDay.fromDateTime(DateTime.fromMillisecondsSinceEpoch(o['due'])).format(context)}',
                          ),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            for (final (i, icon) in [
                              Icons.schedule,
                              Icons.soup_kitchen_outlined,
                              Icons.delivery_dining,
                              Icons.done_all,
                            ].indexed)
                              Icon(
                                icon,
                                size: 18,
                                color: i <= step ? orange : muted,
                              ),
                          ],
                        ),
                        LinearProgressIndicator(value: step / 3, color: orange),
                      ],
                    ),
                  ),
                  if ((o['phone'] ?? '').isNotEmpty)
                    IconButton(
                      icon: const Icon(Icons.phone_outlined),
                      onPressed: () => external(
                        context,
                        Uri(scheme: 'tel', path: o['phone']),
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
        Card(
          child: ExpansionTile(
            initiallyExpanded: true,
            key: ValueKey(o['id']),
            title: Text('№ ${o['number'] ?? '—'} · ${price(o['total'])}'),
            subtitle: Text(
              '${states[o['status']] ?? 'Статус уточняется'}\n${destination(o)}',
            ),
            children: [
              ListTile(
                title: Text(
                  [o['branch'], o['method']].whereType<String>().join(' · '),
                ),
                subtitle: Text(
                  DateTime.tryParse(
                        o['created'] ?? '',
                      )?.toLocal().toString().split('.').first ??
                      '',
                ),
              ),
              for (final l in o['lines'] ?? [])
                ListTile(
                  title: Text('${l['name']} × ${l['quantity']}'),
                  trailing: l['sum'] is int ? Text(price(l['sum'])) : null,
                ),
              if (o['fee'] is int)
                ListTile(
                  title: const Text('Доставка'),
                  trailing: Text(price(o['fee'])),
                ),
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
