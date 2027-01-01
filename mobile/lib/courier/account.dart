import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import '../shared/app_style.dart';
import 'shift.dart';

const _vault = FlutterSecureStorage();
const _key = 'unagi.courier.session.1';

class CourierAccount extends StatefulWidget {
  const CourierAccount({super.key});
  @override
  State<CourierAccount> createState() => _Account();
}

class _Account extends State<CourierAccount> with WidgetsBindingObserver {
  final code = TextEditingController();
  String? bearer, error;
  bool busy = true, foreground = true;
  Data? shift;
  Timer? timer;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    restore();
    timer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (foreground && !busy && bearer != null) {
        sync('read');
      }
    });
  }

  Future<void> restore() async {
    try {
      bearer = await _vault.read(key: _key);
    } catch (_) {
      error = 'Не удалось открыть хранилище устройства.';
    }
    if (!mounted) return;
    setState(() => busy = false);
    if (bearer != null) {
      await sync('read');
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    foreground = state == AppLifecycleState.resumed;
    if (!foreground) {
      setState(() => shift = null);
    } else if (bearer != null && !busy) {
      sync('read');
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    timer?.cancel();
    code.dispose();
    super.dispose();
  }

  Future<Data> request(String path, Data body) async {
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 7);
    try {
      final req = await client.postUrl(
        Uri.https('newapp.unagirolls.com', '/api/courier/$path'),
      );
      req.followRedirects = false;
      req.headers.contentType = ContentType.json;
      if (bearer != null) {
        req.headers.set('Authorization', 'Bearer $bearer');
      }
      req.write(jsonEncode(body));
      final r = await req.close().timeout(const Duration(seconds: 12));
      if (r.statusCode == 401) {
        bearer = null;
        shift = null;
        await _vault.delete(key: _key);
        throw const FormatException('Запросите новый код в кабинете.');
      }
      if (r.statusCode == 409) {
        throw FormatException(
          body['action'] == 'route'
              ? 'Обновите назначения. Маршрут доступен после выезда и сверки с iiko.'
              : 'Завершите назначения в iiko Front.',
        );
      }
      if (r.statusCode == 404) {
        throw const FormatException('Сервис курьеров пока не опубликован.');
      }
      if (r.statusCode != 200) {
        throw const FormatException(
          'Запрос отклонён. Проверьте доступ у администратора.',
        );
      }
      return jsonDecode(
        await utf8.decoder.bind(r).join().timeout(const Duration(seconds: 10)),
      );
    } finally {
      client.close(force: true);
    }
  }

  Future<void> sync(String action, {List<Data>? route}) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (action == 'activate') {
        final value = code.text.trim();
        if (!RegExp(r'^[a-fA-F0-9]{16}$').hasMatch(value)) {
          throw const FormatException('Код состоит из 16 символов.');
        }
        final result = await request('activate', {'code': value});
        bearer = result['token'];
        await _vault.write(key: _key, value: bearer);
        if (mounted) {
          code.clear();
        }
        action = 'read';
      }
      final result = await request('shift', {
        'action': action,
        if (route != null) 'route': route.map((j) => j['id']).toList(),
      });
      if (action == 'logout') {
        bearer = null;
        shift = null;
        await _vault.delete(key: _key);
      } else if (foreground) {
        shift = result;
      }
    } catch (e) {
      shift = null;
      error = e is FormatException && e.source == null
          ? e.message
          : 'Связь потеряна. Обновите данные смены.';
    } finally {
      if (mounted) {
        setState(() => busy = false);
      }
    }
  }

  Future<void> open(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) {
        return;
      }
    } catch (_) {}
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Не удалось открыть приложение')),
      );
    }
  }

  String time(int? ms) => ms == null
      ? '—'
      : DateTime.fromMillisecondsSinceEpoch(ms).toString().substring(5, 16);
  @override
  Widget build(BuildContext context) {
    final s = shift;
    final list = s == null ? <Data>[] : jobs(s);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Text('Моя смена'),
        actions: [
          if (bearer != null)
            IconButton(
              tooltip: 'Обновить',
              onPressed: busy ? null : () => sync('read'),
              icon: const Icon(Icons.refresh),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(18),
          children: [
            if (busy) const LinearProgressIndicator(),
            if (error != null)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  error!,
                  style: TextStyle(color: theme.colorScheme.error),
                ),
              ),
            if (bearer == null && !busy) ...[
              Text(
                'Подключить устройство',
                style: theme.textTheme.headlineSmall,
              ),
              const SizedBox(height: 10),
              const Text(
                'Получите одноразовый код у владельца в разделе «Курьеры». Он действует 15 минут.',
              ),
              const SizedBox(height: 20),
              TextField(
                controller: code,
                autocorrect: false,
                enableSuggestions: false,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Код подключения',
                  border: OutlineInputBorder(borderRadius: appCorners),
                ),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => sync('activate'),
                child: const Text('Войти'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Открыть демо'),
              ),
            ],
            if (s != null) ...[
              Text(s['name'], style: theme.textTheme.headlineMedium),
              Text(s['branch'], style: theme.textTheme.titleMedium),
              const SizedBox(height: 12),
              const Text(
                'Назначения, статусы и оплату меняет iiko Front. Сведения могут обновляться с задержкой.',
              ),
              const SizedBox(height: 16),
              if (s['start'] == null)
                FilledButton(
                  onPressed: busy ? null : () => sync('start'),
                  child: const Text('Открыть смену'),
                )
              else ...[
                Text(
                  'Назначения · ${list.length}',
                  style: theme.textTheme.titleLarge,
                ),
                if (list.length > 1 &&
                    list.every((j) => j['status'] == 'delivering')) ...[
                  const Text(
                    'Выберите первую остановку или подтвердите текущий порядок. Клиенты увидят число доставок перед ними.',
                  ),
                  FilledButton(
                    onPressed: busy ? null : () => sync('route', route: list),
                    child: const Text('Подтвердить порядок'),
                  ),
                ],
                for (final j in list)
                  Card(
                    shape: appShape,
                    margin: const EdgeInsets.only(top: 12),
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        spacing: 10,
                        children: [
                          Text(
                            "№ ${j['number']} · ${const {'accepted': 'Принят', 'preparing': 'Готовится', 'ready': 'Готов', 'delivering': 'В пути'}[j['status']]}",
                            style: theme.textTheme.titleMedium,
                          ),
                          Text(
                            "К ${time(j['due'])}   ·   ${(j['totalMinor'] / 100).toStringAsFixed(2)} ₽",
                          ),
                          Text(
                            j['paid'] ? 'Оплачен' : 'Оплата не подтверждена',
                          ),
                          Text("Сверка с iiko · ${time(j['checked'])}"),
                          if (j != list.first &&
                              list.every((v) => v['status'] == 'delivering'))
                            OutlinedButton(
                              onPressed: busy
                                  ? null
                                  : () => sync(
                                      'route',
                                      route: [j, ...list.where((v) => v != j)],
                                    ),
                              child: const Text('Поставить первым и сохранить'),
                            ),
                          if (!j['fresh'])
                            const Text(
                              'Данные устарели. Уточните назначение у диспетчера.',
                            )
                          else ...[
                            if (j['address'] != '') ...[
                              SelectableText(
                                j['address'],
                                style: theme.textTheme.titleLarge,
                              ),
                              if (j['comment'] != '') Text(j['comment']),
                              FilledButton(
                                onPressed: () => open(
                                  Uri.https('yandex.ru', '/maps/', {
                                    'rtext':
                                        '~${(j['address'] as String).split(RegExp(r', (кв\.|подъезд|этаж)')).first}',
                                    'rtt': 'auto',
                                  }),
                                ),
                                child: const Text('Построить маршрут'),
                              ),
                            ],
                            if (RegExp(
                              r'^\+?[0-9]{10,15}$',
                            ).hasMatch(j['phone']))
                              OutlinedButton(
                                onPressed: () =>
                                    open(Uri(scheme: 'tel', path: j['phone'])),
                                child: const Text('Позвонить по заказу'),
                              ),
                          ],
                        ],
                      ),
                    ),
                  ),
                if (list.isEmpty)
                  FilledButton(
                    onPressed: busy ? null : () => sync('close'),
                    child: const Text('Закрыть смену'),
                  ),
              ],
            ],
            if (bearer != null)
              TextButton(
                onPressed: busy ? null : () => sync('logout'),
                child: const Text('Отключить устройство'),
              ),
          ],
        ),
      ),
    );
  }
}
