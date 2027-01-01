import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import 'shared/app_style.dart';
import 'courier/shift.dart';
import 'courier/account.dart';

const server = String.fromEnvironment('PILOT_URL');
const key = 'unagi.courier.pilot.1';
Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  runApp(Courier(prefs, accountFirst: server.isEmpty));
}

class Courier extends StatefulWidget {
  final SharedPreferences prefs;
  final bool accountFirst;
  const Courier(this.prefs, {super.key, this.accountFirst = false});
  @override
  State<Courier> createState() => _Courier();
}

class _Courier extends State<Courier> {
  late Data s = server.isEmpty
      ? jsonDecode(widget.prefs.getString(key) ?? jsonEncode(pilot()))
      : pilot();
  late bool night = widget.prefs.getBool('$key.dark') ?? false;
  int page = 0, selected = 0;
  bool free = false, busy = false, offline = server.isNotEmpty;
  final messenger = GlobalKey<ScaffoldMessengerState>();
  Timer? timer;
  @override
  void initState() {
    super.initState();
    if (server.isNotEmpty) send('');
    timer = Timer.periodic(Duration(seconds: server.isEmpty ? 30 : 4), (_) {
      if (server.isEmpty) {
        setState(() {});
      } else {
        send('');
      }
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  void message(String text) => messenger.currentState
    ?..clearSnackBars()
    ..showSnackBar(SnackBar(content: Text(text)));
  Future<void> send(
    String op, {
    int id = 0,
    int value = 0,
    String note = '',
    bool dispatcher = false,
  }) async {
    if (busy) return;
    busy = true;
    try {
      Data next;
      if (server.isEmpty) {
        next = change(
          jsonDecode(jsonEncode(s)),
          op,
          id: id,
          value: value,
          note: note,
          dispatcher: dispatcher,
        );
        if (!await widget.prefs.setString(key, jsonEncode(next))) {
          throw Exception();
        }
      } else {
        final client = HttpClient()
          ..connectionTimeout = const Duration(seconds: 3);
        try {
          final uri = Uri.parse('$server/pilot');
          if (uri.scheme != 'https' &&
              !['localhost', '127.0.0.1'].contains(uri.host)) {
            throw Exception();
          }
          final req = await client.postUrl(uri);
          req.headers.contentType = ContentType.json;
          req.write(
            jsonEncode({
              'rev': s['rev'],
              'op': op,
              'id': id,
              'value': value,
              'note': note,
            }),
          );
          final res = await req.close().timeout(const Duration(seconds: 5));
          next = jsonDecode(
            await utf8.decoder
                .bind(res)
                .join()
                .timeout(const Duration(seconds: 5)),
          );
          if (res.statusCode != 200) {
            message('Данные изменились. Проверьте заказ.');
          }
        } finally {
          client.close(force: true);
        }
      }
      if (!mounted) return;
      setState(() {
        s = next;
        offline = false;
        if (op == 'Взять заказ') {
          free = false;
          selected = id;
        }
        if (!jobs(s).any((j) => j['id'] == selected && active(j))) selected = 0;
      });
      if (op != '') HapticFeedback.selectionClick();
    } on StateError catch (e) {
      message(e.message);
    } catch (_) {
      if (mounted) setState(() => offline = true);
      if (op != '') {
        message('Не удалось сохранить. Проверьте связь и состояние заказа.');
      }
    } finally {
      busy = false;
    }
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    debugShowCheckedModeBanner: false,
    scaffoldMessengerKey: messenger,
    theme: ThemeData(
      brightness: night ? Brightness.dark : Brightness.light,
      colorSchemeSeed: orange,
      scaffoldBackgroundColor: night ? dark : const Color(0xfff4f4f6),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: orange,
          foregroundColor: white,
          minimumSize: const Size(0, 52),
          shape: appShape,
        ),
      ),
    ),
    initialRoute: widget.accountFirst ? '/account' : '/',
    routes: {'/account': (_) => const CourierAccount()},
    home: Builder(builder: screen),
  );
  Widget title(String t) => Text(
    t,
    style: const TextStyle(
      fontWeight: FontWeight.w800,
      fontSize: 21,
      letterSpacing: -.6,
    ),
  );
  Widget panel(List<Widget> children, {Color? color}) => Container(
    margin: const EdgeInsets.only(bottom: 12),
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      borderRadius: appCorners,
      color: color ?? (night ? const Color(0xff242832) : white),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 10,
      children: children,
    ),
  );
  Widget button(String t, VoidCallback f) =>
      FilledButton(onPressed: f, child: Text(t));
  String clock(int ms) =>
      DateTime.fromMillisecondsSinceEpoch(ms).toString().substring(11, 16);
  Future<void> confirm(
    BuildContext c,
    String op, {
    Data? job,
    bool amount = false,
    String hint = '',
  }) async {
    var input = '';
    final rev = s['rev'];
    final ok = await showDialog<bool>(
      context: c,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, refresh) => AlertDialog(
          shape: appShape,
          title: Text(op),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (hint != '') Text(hint),
              if (amount) ...[
                TextField(
                  autofocus: true,
                  keyboardType: TextInputType.number,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  maxLength: 8,
                  decoration: const InputDecoration(labelText: 'Сумма, ₽'),
                  onChanged: (v) => refresh(() => input = v),
                ),
                if (job != null)
                  Text(
                    'Сдача  ${((int.tryParse(input) ?? 0) - (job['amount'] as int)).clamp(0, 99999999)} ₽',
                  ),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Отмена'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Подтвердить'),
            ),
          ],
        ),
      ),
    );
    if (ok == true) {
      if (s['rev'] != rev) {
        message('Данные изменились. Проверьте заказ.');
        return;
      }
      await send(op, id: job?['id'] ?? 0, value: int.tryParse(input) ?? 0);
    }
  }

  Future<void> problem(BuildContext c, Data j) async {
    final reason = await showModalBottomSheet<String>(
      context: c,
      shape: appShape,
      builder: (ctx) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          children: [
            for (final v in issues)
              ListTile(title: Text(v), onTap: () => Navigator.pop(ctx, v)),
          ],
        ),
      ),
    );
    if (reason != null) {
      await send(
        j['stage'] == 1 ? 'Отказаться' : 'Проблема',
        id: j['id'],
        note: reason,
      );
    }
  }

  Widget screen(BuildContext c) {
    final open = s['start'] != 0;
    final all = jobs(s),
        mine = all.where(active).toList(),
        available = all.where((j) => j['stage'] == 0).toList();
    final detail = mine.where((j) => j['id'] == selected).firstOrNull;
    final cash = "${s['cash']} ₽";
    Widget card(Data j, {bool full = false, int? stop}) {
      final int n = j['stage'], id = j['id'], due = j['due'];
      final left = DateTime.fromMillisecondsSinceEpoch(
        due,
      ).difference(DateTime.now()).inMinutes;
      final alert = left < 15;
      final status = j['issue'] != ''
          ? 'Проблема · ${j['issue']}'
          : j['qr']
          ? 'Проверяем СБП'
          : stages[n];
      return panel([
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          spacing: 8,
          children: [
            Text('${stop == null ? '' : '$stop. '}№ $id  ·  $status'),
            Text(
              'до ${clock(due)} · ${left < 0 ? 'опоздание ${-left}' : 'осталось $left'} мин',
              style: TextStyle(
                fontWeight: FontWeight.bold,
                color: alert ? (night ? Colors.orangeAccent : orange) : null,
              ),
            ),
          ],
        ),
        title(j['address']),
        Text(
          "${j['amount']} ₽   ·   ${j['paid']
              ? 'Оплачено'
              : n >= 5
              ? 'Наличные получены'
              : 'Наличные / СБП'}",
        ),
        if (n == 0)
          button('Взять заказ', () => send(actions[0], id: id))
        else if (!full)
          button('Открыть', () => setState(() => selected = id))
        else ...[
          const Divider(),
          title('Подъезд 3    Этаж 5    Кв. 52'),
          const Text(
            'Домофон 52К · Не звонить в дверь\nПолучатель · Анна · демо, звонки отключены',
          ),
          const Text('2 пакета · Сет «Унаги» и морс'),
          OutlinedButton.icon(
            icon: const Icon(Icons.navigation_outlined),
            label: const Text('Маршрут в Яндекс Картах'),
            onPressed: () async {
              if (!await launchUrl(
                Uri.https('yandex.ru', '/maps/', {
                  'rtext': '~${j['address']}',
                  'rtt': 'auto',
                }),
                mode: LaunchMode.externalApplication,
              )) {
                message('Не удалось открыть карты');
              }
            },
          ),
          if (j['issue'] != '' || j['qr'])
            const Text('Ждём решения диспетчера · локально в профиле')
          else ...[
            button(
              actions[n],
              () => confirm(
                c,
                actions[n],
                job: j,
                amount: n == 4,
                hint: n == 4 ? 'К оплате ${j['amount']} ₽' : 'Заказ № $id',
              ),
            ),
            if (n == 4)
              OutlinedButton(
                onPressed: () => send('СБП', id: id),
                child: const Text('Проверить СБП · симуляция'),
              ),
            if (n < 6)
              TextButton(
                onPressed: () => problem(c, j),
                child: Text(
                  n == 1 ? 'Отказаться с причиной' : 'Сообщить о проблеме',
                ),
              ),
          ],
        ],
        if (stop != null && stop > 1)
          TextButton(
            onPressed: () => send('Первым', id: id),
            child: const Text('Поставить первым'),
          ),
      ]);
    }

    return PopScope(
      canPop: detail == null,
      onPopInvokedWithResult: (did, _) {
        if (!did) setState(() => selected = 0);
      },
      child: Scaffold(
        appBar: AppBar(
          leading: detail == null
              ? null
              : BackButton(onPressed: () => setState(() => selected = 0)),
          title: title('UNAGI Курьер'),
          actions: [
            if (server.isEmpty)
              IconButton(
                tooltip: 'Моя смена',
                onPressed: () => Navigator.pushNamed(c, '/account'),
                icon: const Icon(Icons.badge_outlined),
              ),
            IconButton(
              onPressed: () {
                setState(() => night = !night);
                widget.prefs.setBool('$key.dark', night);
              },
              icon: Icon(
                night ? Icons.light_mode_outlined : Icons.dark_mode_outlined,
              ),
            ),
          ],
        ),
        body: SafeArea(
          child: Column(
            children: [
              Text(
                'ДЕМО  •  ${server.isEmpty ? 'Локально' : 'Пилот'}${offline ? '  •  Нет связи' : ''}',
                style: TextStyle(
                  color: night ? Colors.orangeAccent : orange,
                  fontWeight: FontWeight.bold,
                ),
              ),
              Expanded(
                child: ListView(
                  key: ValueKey('$page/$selected/$free'),
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (detail != null)
                      card(detail, full: true)
                    else if (page == 0) ...[
                      panel([
                        Text(
                          "Арбат    /    ${!open
                              ? 'Вне смены'
                              : s['pause']
                              ? 'Перерыв'
                              : 'На смене с ${clock(s['start'])}'}",
                        ),
                        title('$cash на руках'),
                        if (!open || s['pause'])
                          button(
                            open ? 'Вернуться' : 'Открыть смену',
                            () => send(open ? 'Вернуться' : 'Открыть смену'),
                          ),
                      ]),
                      if (open && !s['pause']) ...[
                        Row(
                          children: [
                            for (final f in [false, true])
                              Expanded(
                                child: ChoiceChip(
                                  selected: free == f,
                                  label: Text(
                                    f
                                        ? 'Свободные · ${available.length}'
                                        : 'Мои · ${mine.length}',
                                  ),
                                  onSelected: (_) => setState(() => free = f),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        if (!free && mine.isEmpty)
                          panel([
                            title('Нет назначений'),
                            TextButton(
                              onPressed: () => setState(() => free = true),
                              child: const Text('Посмотреть свободные заказы'),
                            ),
                          ]),
                        for (final j in free ? available : mine) card(j),
                      ],
                    ] else if (page == 1) ...[
                      panel([
                        title('Маршрут · ${mine.length}'),
                        const Text(
                          'Координаты недоступны. Выберите первую остановку и откройте заказ для навигации.',
                        ),
                      ]),
                      for (final (i, j) in mine.indexed) card(j, stop: i + 1),
                    ] else if (page == 2) ...[
                      panel([
                        const Text('Наличные на руках'),
                        title(cash),
                        if (s['pending'] > 0)
                          Text("Ждём подтверждения · ${s['pending']} ₽")
                        else if (s['cash'] > 0)
                          button(
                            'Сдать деньги',
                            () => confirm(c, 'Сдать деньги', amount: true),
                          )
                        else if (server.isEmpty)
                          const Text('Подтверждение сдачи в демо — в профиле.'),
                      ]),
                      panel([
                        title('Операции'),
                        for (final e in s['events']) Text(e),
                      ]),
                    ] else ...[
                      panel([
                        title('Александр · Арбат'),
                        if (server.isEmpty) ...[
                          const Text('Симулятор диспетчера и банка · демо'),
                          if (s['pending'] > 0)
                            for (final op in [
                              'Подтвердить сдачу',
                              'Отклонить сдачу',
                            ])
                              button(
                                '$op · ${s['pending']} ₽',
                                () => send(op, dispatcher: true),
                              ),
                          for (final j in mine)
                            for (final op
                                in j['qr']
                                    ? ['Банк подтвердил', 'Банк отклонил']
                                    : j['issue'] != ''
                                    ? [
                                        'Продолжить',
                                        if (j['stage'] < 5) 'Принять возврат',
                                      ]
                                    : <String>[])
                              button(
                                "#${j['id']} · $op",
                                () => send(op, id: j['id'], dispatcher: true),
                              ),
                        ],
                        Text(
                          'Закрыто заказов · ${all.where((j) => j['stage'] == 7).length}',
                        ),
                        if (open && mine.isNotEmpty)
                          const Text(
                            'Для завершения смены закройте активные заказы.',
                          ),
                        if (open && mine.isEmpty) ...[
                          button(
                            s['pause'] ? 'Вернуться' : 'Перерыв',
                            () => send(s['pause'] ? 'Вернуться' : 'Перерыв'),
                          ),
                          TextButton(
                            onPressed: () => confirm(c, 'Закрыть смену'),
                            child: const Text('Закрыть смену'),
                          ),
                        ],
                      ]),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        bottomNavigationBar: NavigationBar(
          selectedIndex: page,
          onDestinationSelected: (i) => setState(() {
            page = i;
            selected = 0;
          }),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.receipt_long_outlined),
              label: 'Заказы',
            ),
            NavigationDestination(
              icon: Icon(Icons.route_outlined),
              label: 'Маршрут',
            ),
            NavigationDestination(
              icon: Icon(Icons.wallet_outlined),
              label: 'Финансы',
            ),
            NavigationDestination(
              icon: Icon(Icons.person_outline),
              label: 'Профиль',
            ),
          ],
        ),
      ),
    );
  }
}
