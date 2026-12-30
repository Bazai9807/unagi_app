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

class Account extends StatefulWidget {
  const Account({super.key});
  @override
  State<Account> createState() => _AccountState();
}

class _AccountState extends State<Account> {
  Json? guest, challenge, card;
  Json methods = {};
  String first = '', last = '', phone = '', code = '', error = '';
  bool busy = false;
  Timer? timer, auto;
  int delay = 0, remaining = 0;
  @override
  void initState() {
    super.initState();
    run(load);
  }

  Future<void> load() async {
    await tracker.ready;
    if (bearer != null) {
      try {
        guest = await api('auth/me');
      } on Problem catch (e) {
        if (e.status != 401) rethrow;
        await tracker.clear();
      }
    }
    if (guest == null) {
      methods = await api('auth/methods');
    } else {
      if (mounted) setState(() {});
      try {
        card = await api('auth/card');
      } catch (_) {
        card = {'available': false};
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
    bearer = result['token'];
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
      appBar: AppBar(title: const Text('Профиль')),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          if (busy) const LinearProgressIndicator(),
          if (error.isNotEmpty)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                error,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          if (guest != null) ...[
            Card(
              color: orange,
              child: ListTile(
                textColor: white,
                iconColor: white,
                contentPadding: const EdgeInsets.all(16),
                title: Text(guest!['fullName'] ?? 'Мой аккаунт'),
                subtitle: Text(guest!['phone']),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => preferences(context),
              ),
            ),
            if (card?['available'] == true)
              Card(
                color: white,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    children: [
                      const Text(
                        'Бонусная карта',
                        style: TextStyle(
                          color: Colors.black,
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      BarcodeWidget(
                        barcode: Barcode.code128(),
                        data: card!['number'].toString(),
                        height: 54,
                        width: 260,
                        drawText: false,
                        errorBuilder: (_, e) => const SizedBox.shrink(),
                      ),
                      Text(
                        card!['number'].toString(),
                        style: const TextStyle(
                          color: Colors.black,
                          letterSpacing: 2,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 16),
            const History(),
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

  Future<void> preferences(BuildContext context) async {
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
                segments: const [
                  ButtonSegment(value: 'system', label: Text('Авто')),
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
            if (guest != null)
              ListTile(
                leading: const Icon(Icons.notifications_outlined),
                title: const Text('Разрешить уведомления о заказах'),
                onTap: () => tracker.permission(ctx),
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
