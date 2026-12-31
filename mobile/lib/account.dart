part of 'main.dart';

Future<void> profile(BuildContext context) => Navigator.push(
  context,
  CupertinoPageRoute(builder: (_) => const Account()),
);
Future<void> external(BuildContext context, Uri uri) async {
  try {
    if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
  } catch (_) {}
  if (context.mounted) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Не удалось открыть $uri')));
  }
}

// Session-only cache. No card numbers or order details written to disk.
final profileCache = _ProfileCache();

class _ProfileCache {
  final values = <String, Json>{};
  final requests = <String, Future<Json>>{};
  void clear() {
    values.clear();
    requests.clear();
  }

  Future<Json> read(String path) {
    final owner = bearer;
    return requests.putIfAbsent(path, () async {
      try {
        final data = await api(
          path,
          path == 'orders/history' ? {'before': null} : null,
        );
        if (owner != bearer) throw Problem('Сессия изменена');
        values[path] = data;
        return data;
      } finally {
        if (owner == bearer) requests.remove(path);
      }
    });
  }

  Future<void> warm() async {
    if (bearer == null) return;
    await Future.wait(
      ['auth/me', 'auth/card', 'orders/history'].map((path) async {
        try {
          await read(path);
        } catch (_) {
          /* Retry on opening the profile. */
        }
      }),
    );
  }
}

class Account extends StatefulWidget {
  const Account({super.key, this.menu});
  final Catalog? menu;
  @override
  State<Account> createState() => _AccountState();
}

class _AccountState extends State<Account> {
  Json? guest, challenge, card;
  bool login = false;
  Json methods = {};
  String first = '', last = '', phone = '', code = '', error = '';
  bool busy = false;
  Timer? timer, auto;
  int delay = 0, remaining = 0;
  @override
  void initState() {
    super.initState();
    guest = profileCache.values['auth/me'];
    card = profileCache.values['auth/card'];
    run(load);
  }

  Future<void> load() async {
    await tracker.ready;
    if (bearer != null) {
      try {
        guest = await profileCache.read('auth/me');
      } on Problem catch (e) {
        if (e.status != 401) rethrow;
        guest = card = null;
        await tracker.clear();
      }
    }
    if (guest == null) {
      methods = await api('auth/methods');
    } else {
      if (mounted) setState(() {});
      try {
        card = await profileCache.read('auth/card');
      } catch (_) {
        card ??= {'available': false};
      }
    }
  }

  Future<void> run(Future<void> Function() task) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await task();
    } catch (e) {
      error = message(e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  void dispose() {
    timer?.cancel();
    auto?.cancel();
    super.dispose();
  }

  String get digits => phone
      .replaceAll(RegExp(r'\D'), '')
      .replaceFirst(RegExp(r'^8(?=\d{10}$)'), '7');
  bool get valid =>
      RegExp(r'^7\d{10}$').hasMatch(digits) &&
      [first, last].every((v) => v.trim().isNotEmpty);
  void begin(String provider) => run(() async {
    auto?.cancel();
    if (!valid) throw Problem('Введите имя, фамилию и номер с кодом +7.');
    final call = provider == 'call';
    final data = await api(call ? 'auth/call' : 'auth/start', {
      'phone': '+$digits',
      if (!call) 'provider': provider,
    });
    if (!mounted) return;
    code = '';
    challenge = data;
    delay = 10;
    remaining = data['expiresIn'] ?? 300;
    timer?.cancel();
    timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted || challenge == null) {
        t.cancel();
        return;
      }
      setState(() {
        remaining--;
        if (delay > 0) delay--;
      });
      if (remaining <= 0) {
        t.cancel();
        setState(() {
          challenge = null;
          error = 'Время истекло. Запросите новый код.';
        });
      } else if (call && t.tick % 4 == 0 && !busy) {
        verify();
      }
    });
  });
  void verify() => run(() async {
    final c = challenge!;
    final call = c['callTo'] != null;
    final result = await api(call ? 'auth/call/status' : 'auth/verify', {
      'challengeId': c['challengeId'],
      'proof': c['proof'],
      if (!call) 'code': code.trim(),
      'profile': {'firstName': first.trim(), 'lastName': last.trim()},
    });
    if (result['status'] == 'waiting') return;
    if (result['token'] is! String) throw Problem('Подтверждение не получено.');
    timer?.cancel();
    challenge = null;
    await vault.write(key: 'session', value: result['token']);
    profileCache.clear();
    bearer = result['token'];
    unawaited(tracker.syncIcon());
    unawaited(tracker.firstPermission(login: true));
    unawaited(tracker.refresh());
    await load();
  });
  Widget field(
    String title,
    String value,
    ValueChanged<String> set, {
    bool tel = false,
    bool pin = false,
  }) => TextFormField(
    key: ValueKey(pin ? (challenge?['challengeId']) : title),
    initialValue: value,
    readOnly: busy,
    decoration: InputDecoration(labelText: title),
    maxLength: pin
        ? 6
        : tel
        ? 24
        : 50,
    keyboardType: pin
        ? TextInputType.number
        : tel
        ? TextInputType.phone
        : TextInputType.name,
    textCapitalization: tel || pin
        ? TextCapitalization.none
        : TextCapitalization.words,
    autofillHints: pin ? const [AutofillHints.oneTimeCode] : null,
    onChanged: (v) {
      set(v);
      auto?.cancel();
      if (tel &&
          valid &&
          (methods['telegram'] == true || methods['whatsapp'] == true)) {
        auto = Timer(const Duration(milliseconds: 600), () {
          if (mounted && challenge == null) begin('auto');
        });
      }
    },
  );
  Widget action(String label, VoidCallback f) => Padding(
    padding: const EdgeInsets.only(top: 10),
    child: FilledButton(onPressed: busy ? null : f, child: Text(label)),
  );
  @override
  Widget build(BuildContext context) {
    final c = challenge;
    return Scaffold(
      appBar: AppBar(
        centerTitle: true,
        title: const Text('Профиль'),
        actions: [
          IconButton(
            tooltip: 'Контакты ресторана',
            onPressed: () => contacts(context),
            icon: const Icon(Icons.chat_bubble_outline),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                error,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          if (guest != null || widget.menu != null && !login) ...[
            Card(
              clipBehavior: Clip.antiAlias,
              shape: appShape,
              color: Theme.of(context).colorScheme.primary,
              child: ListTile(
                textColor: Theme.of(context).colorScheme.onPrimary,
                iconColor: Theme.of(context).colorScheme.onPrimary,
                leading: const Icon(Icons.person_outline, size: 32),
                contentPadding: const EdgeInsets.all(16),
                title: Text(
                  guest == null ? 'Войти' : guest!['fullName'] ?? 'Мой аккаунт',
                ),
                subtitle: Text(guest?['phone'] ?? 'По номеру телефона'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => guest == null
                    ? setState(() => login = true)
                    : preferences(context),
              ),
            ),
            if (card?['available'] == true) BonusCard(card!),
            const SizedBox(height: 16),
            if (widget.menu != null) stories(widget.menu!),
            if (guest != null)
              const History()
            else ...[
              ListTile(
                leading: const Icon(Icons.settings_outlined),
                title: const Text('Мой аккаунт'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => preferences(context),
              ),
              const SizedBox(height: 34),
              const Icon(Icons.history, size: 54),
              const SizedBox(height: 12),
              const Text(
                'Здесь будет твоя история заказов',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 18),
              FilledButton(
                onPressed: () => Navigator.pop(
                  context,
                  widget.menu!.departments.first.sections.first,
                ),
                child: const Text('Сделать заказ'),
              ),
            ],
          ] else ...[
            if (c == null) ...[
              field('Имя', first, (v) => first = v),
              field('Фамилия', last, (v) => last = v),
              Text(
                methods['telegram'] == true || methods['whatsapp'] == true
                    ? 'При вводе номера отправим код. После подтверждения имя обновится в программе лояльности.'
                    : 'После подтверждения телефона имя обновится в программе лояльности.',
              ),
              field('Телефон +7', phone, (v) => phone = v, tel: true),
              if (methods['telegram'] == true || methods['whatsapp'] == true)
                action('Получить код', () => begin('auto')),
              if (methods['call'] == true)
                action('Войти звонком', () => begin('call')),
              if (!busy &&
                  methods.isNotEmpty &&
                  ![
                    'call',
                    'telegram',
                    'whatsapp',
                  ].any((k) => methods[k] == true))
                const Text('Вход временно недоступен.'),
              if (!busy &&
                  ![
                    'call',
                    'telegram',
                    'whatsapp',
                  ].any((k) => methods[k] == true))
                action('Обновить', () => run(load)),
            ] else ...[
              Text('Подтверждение номера $phone'),
              if (c['callTo'] != null) ...[
                const Text(
                  'Позвоните со своего номера. После проверки звонок завершится.',
                ),
                action(
                  'Позвонить ${c['callTo']}',
                  () =>
                      external(context, Uri(scheme: 'tel', path: c['callTo'])),
                ),
                action('Проверить звонок', verify),
              ] else ...[
                if (c['username'] != null)
                  action(
                    'Открыть Telegram',
                    () => external(
                      context,
                      Uri.https('t.me', '/${c['username']}', {
                        'start': c['challengeId'],
                      }),
                    ),
                  ),
                field('Код подтверждения', code, (v) => code = v, pin: true),
                action('Подтвердить', verify),
              ],
              if (delay > 0)
                Text('Повторная отправка через $delay с')
              else ...[
                if (methods['telegram'] == true)
                  action('Код в Telegram', () => begin('telegram')),
                if (methods['whatsapp'] == true)
                  action('Код в WhatsApp', () => begin('whatsapp')),
                if (methods['call'] == true && c['callTo'] == null)
                  action('Войти звонком', () => begin('call')),
              ],
              TextButton(
                onPressed: busy
                    ? null
                    : () {
                        timer?.cancel();
                        setState(() => challenge = null);
                      },
                child: const Text('Изменить данные'),
              ),
            ],
            ListTile(
              title: const Text('Настройки и конфиденциальность'),
              onTap: () => preferences(context),
            ),
          ],
        ],
      ),
    );
  }

  Widget stories(Catalog menu) {
    final rows = menu.departments
        .expand((d) => d.sections)
        .where((s) => s.items.any((d) => d.photo.isNotEmpty))
        .take(8);
    return SizedBox(
      height: 216,
      child: ListView(
        scrollDirection: Axis.horizontal,
        children: [
          for (final section in rows)
            SizedBox(
              width: 178,
              child: InkWell(
                onTap: () => Navigator.pop(context, section),
                child: Column(
                  children: [
                    ClipRRect(
                      borderRadius: appCorners,
                      child: SizedBox.square(
                        dimension: 164,
                        child: photo(
                          section.items
                              .firstWhere((d) => d.photo.isNotEmpty)
                              .photo,
                          width: 480,
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      section.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 14, height: 1.15),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> preferences(BuildContext context) async {
    bool? iconConsent;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(16),
          children: [
            const Text('Мой аккаунт', style: TextStyle(fontSize: 24)),
            const SizedBox(height: 16),
            const Text('Тема приложения'),
            const SizedBox(height: 10),
            ValueListenableBuilder<String>(
              valueListenable: appearance,
              builder: (_, v, child) => SegmentedButton<String>(
                showSelectedIcon: false,
                segments: const [
                  ButtonSegment(value: 'auto', label: Text('Авто')),
                  ButtonSegment(value: 'light', label: Text('Светлая')),
                  ButtonSegment(value: 'dark', label: Text('Тёмная')),
                ],
                selected: {v},
                onSelectionChanged: (v) async {
                  appearance.value = v.first;
                  await (await SharedPreferences.getInstance()).setString(
                    'unagi.theme',
                    v.first,
                  );
                },
              ),
            ),
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Text(
                'В режиме «Авто» светлая тема включается на восходе, тёмная — на закате во Владикавказе.',
              ),
            ),
            if (guest != null && tracker.android)
              FutureBuilder<bool?>(
                future: Tracker.service.invokeMethod<bool>('iconsAllowed'),
                builder: (_, snapshot) => StatefulBuilder(
                  builder: (context, update) => SwitchListTile(
                    title: const Text('Автоматическая смена иконки'),
                    subtitle: const Text(
                      'UNAGI может менять значок на главном экране после перерыва или по группе заказов. Выключите, чтобы вернуть обычный значок.',
                    ),
                    value: iconConsent ?? snapshot.data ?? false,
                    onChanged: !snapshot.hasData
                        ? null
                        : (enabled) async {
                            await Tracker.service.invokeMethod<void>(
                              'iconConsent',
                              enabled,
                            );
                            if (context.mounted) {
                              update(() => iconConsent = enabled);
                            }
                            if (enabled) unawaited(tracker.syncIcon());
                          },
                  ),
                ),
              ),
            if (guest != null)
              SwitchListTile(
                title: const Text('Уведомления о заказах'),
                value: tracker.allowed,
                onChanged: (enabled) => tracker.permission(ctx, enabled),
              ),
            ListTile(
              leading: const Icon(Icons.delivery_dining),
              title: const Text('Доставка и самовывоз'),
              onTap: () => information(
                ctx,
                'Доставка и самовывоз',
                'Способ получения выбирается в корзине. Для доставки укажите улицу и дом. Мы проверим зону и покажем стоимость с учётом скидок до отправки заказа. Для самовывоза выберите удобный ресторан.',
              ),
            ),
            if (defaultTargetPlatform == TargetPlatform.android)
              const UpdateTile(),
            FutureBuilder(
              future: PackageInfo.fromPlatform(),
              builder: (_, snapshot) => ListTile(
                leading: const Icon(Icons.info_outline),
                title: const Text('О приложении'),
                subtitle: snapshot.hasData
                    ? Text(
                        'Unagi Rolls · ${snapshot.data!.version} (${snapshot.data!.buildNumber})',
                      )
                    : null,
                onTap: () => information(
                  ctx,
                  'Unagi Rolls',
                  'Выбирайте блюда, оформляйте доставку или самовывоз. Следить за статусом и просматривать прошлые заказы можно в профиле.',
                ),
              ),
            ),
            for (final e in {
              'privacy': 'Конфиденциальность',
              'account-deletion': 'Запросить удаление аккаунта',
            }.entries)
              ListTile(
                title: Text(e.value),
                onTap: () => external(ctx, Uri.https(host, '/shop/${e.key}/')),
              ),
            if (guest != null)
              ListTile(
                title: const Text('Выйти'),
                onTap: () {
                  Navigator.pop(ctx);
                  run(() async {
                    try {
                      await api('auth/logout', {});
                    } finally {
                      await tracker.clear();
                      guest = card = null;
                      first = last = phone = code = '';
                    }
                    await load();
                  });
                },
              ),
          ],
        ),
      ),
    );
  }
}

class BonusCard extends StatefulWidget {
  const BonusCard(this.data, {super.key});
  final Json data;
  @override
  State<BonusCard> createState() => _BonusCardState();
}

class _BonusCardState extends State<BonusCard>
    with SingleTickerProviderStateMixin {
  bool showBarcode = false;
  final staticPeriod = const Duration(seconds: 6);
  late final sway = AnimationController(vsync: this, duration: staticPeriod);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    syncSway();
  }

  void syncSway() {
    if (MediaQuery.disableAnimationsOf(context)) {
      sway.reset();
    } else if (showBarcode) {
      sway.stop();
    } else if (!sway.isAnimating) {
      sway.repeat();
    }
  }

  @override
  void dispose() {
    sway.dispose();
    super.dispose();
  }

  String display(num n) => n
      .toStringAsFixed(2)
      .replaceFirst(RegExp(r'\.?0+$'), '')
      .replaceAll('.', ',');
  @override
  Widget build(BuildContext context) {
    final data = widget.data;
    final wallets = List<Json>.from(data['wallets'] ?? [])
        .where(
          (w) =>
              w['balance'] is num &&
              w['name']?.toString().trim().toLowerCase() == 'sellkit',
        )
        .take(1)
        .toList();
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 10, 4, 0),
      child: Semantics(
        button: true,
        hint: showBarcode ? 'Вернуть карту' : 'Показать штрихкод',
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () {
            setState(() => showBarcode = !showBarcode);
            syncSway();
          },
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: 0.0, end: showBarcode ? 1.0 : 0.0),
            duration: const Duration(milliseconds: 480),
            curve: Curves.easeInOutCubic,
            builder: (_, progress, _) {
              final back = progress >= .5;
              return AnimatedBuilder(
                animation: sway,
                child: RepaintBoundary(child: _card(data, wallets, back)),
                builder: (_, child) {
                  final tilt = back
                      ? 0.0
                      : math.sin(2 * math.pi * sway.value) *
                            (math.pi / 18) *
                            (1 - 2 * progress);
                  return Transform(
                    alignment: Alignment.center,
                    transform: Matrix4.identity()
                      ..setEntry(3, 2, .001)
                      ..rotateY(
                        math.pi * (back ? progress - 1 : progress) + tilt,
                      ),
                    child: child,
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }

  Widget _card(Json data, List<Json> wallets, bool back) {
    const ink = Color(0xff351506);
    final rate = data['earnPercent'] ?? 3; // UNAGI Sellkit
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: appCorners,
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [Color(0xffffd477), Color(0xffff9437), Color(0xffff5729)],
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x33f86213),
            offset: Offset(0, 6),
            blurRadius: 12,
          ),
        ],
      ),
      child: Stack(
        children: [
          const Positioned.fill(child: CustomPaint(painter: _CardWaves())),
          Padding(
            padding: const EdgeInsets.all(16),
            child: IndexedStack(
              index: back ? 1 : 0,
              alignment: Alignment.center,
              children: [
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'UNAGI',
                                style: TextStyle(
                                  color: ink,
                                  fontSize: 21,
                                  letterSpacing: 2,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                              Text(
                                'Бонусная карта',
                                style: TextStyle(color: ink, fontSize: 12),
                              ),
                            ],
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              if (wallets.isEmpty)
                                const Text(
                                  'Баланс недоступен',
                                  textAlign: TextAlign.right,
                                  style: TextStyle(color: ink, fontSize: 13),
                                ),
                              for (final w in wallets) ...[
                                FittedBox(
                                  fit: BoxFit.scaleDown,
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Text(
                                        display(w['balance']),
                                        textAlign: TextAlign.end,
                                        style: const TextStyle(
                                          color: ink,
                                          fontWeight: FontWeight.w700,
                                          fontSize: 21,
                                          height: 1.05,
                                        ),
                                      ),
                                      const SizedBox(width: 5),
                                      const Icon(
                                        Icons.stars_rounded,
                                        color: ink,
                                        size: 23,
                                      ),
                                    ],
                                  ),
                                ),
                                Text(
                                  'Бонусы',
                                  textAlign: TextAlign.end,
                                  style: const TextStyle(
                                    color: ink,
                                    fontSize: 11,
                                  ),
                                ),
                                const SizedBox(height: 4),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 54),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: rate is num && rate >= 0 && rate <= 100
                              ? Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      '${display(rate)}%',
                                      style: const TextStyle(
                                        color: ink,
                                        fontSize: 26,
                                        height: 1.1,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const Text(
                                      'от заказа бонусами',
                                      style: TextStyle(
                                        color: ink,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ],
                                )
                              : const SizedBox.shrink(),
                        ),
                        const SizedBox(width: 6),
                        DecoratedBox(
                          decoration: BoxDecoration(
                            color: ink,
                            borderRadius: appCorners,
                          ),
                          child: const Padding(
                            padding: EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 12,
                            ),
                            child: Text(
                              'Штрихкод',
                              style: TextStyle(
                                color: white,
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
                Container(
                  width: double.infinity,
                  decoration: BoxDecoration(
                    color: white,
                    borderRadius: appCorners,
                  ),
                  padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      BarcodeWidget(
                        barcode: Barcode.code128(),
                        data: data['number'].toString(),
                        height: 76,
                        drawText: false,
                        errorBuilder: (_, e) => const SizedBox.shrink(),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        data['number'].toString(),
                        style: const TextStyle(
                          fontSize: 13,
                          color: Colors.black,
                          letterSpacing: 2,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _CardWaves extends CustomPainter {
  const _CardWaves();

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width, h = size.height;
    final sun = Offset(w * .61, h * .53);
    final radius = math.min(w * .15, h * .27);
    canvas.drawCircle(
      sun,
      radius,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xffffefac), Color(0x00ffca46)],
        ).createShader(Rect.fromCircle(center: sun, radius: radius)),
    );
    final line = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = .85;
    for (var i = 0; i < 19; i++) {
      final a = i / 18;
      line.color = Color.lerp(
        const Color(0xbafff4ce),
        const Color(0x00fff4ce),
        a,
      )!;
      final path = Path()
        ..moveTo(0, h * (.46 + .25 * a))
        ..cubicTo(
          w * .28,
          h * (.75 + .17 * a),
          w * .34,
          h * (.28 + .5 * a),
          w * .59,
          h * (.51 + .19 * a),
        )
        ..cubicTo(
          w * .8,
          h * (.71 + .1 * a),
          w * .85,
          h * (.39 + .34 * a),
          w,
          h * (.36 + .19 * a),
        );
      canvas.drawPath(path, line);
    }
  }

  @override
  bool shouldRepaint(_CardWaves oldDelegate) => false;
}
