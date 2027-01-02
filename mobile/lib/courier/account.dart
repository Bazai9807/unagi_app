import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:barcode_widget/barcode_widget.dart' show BarcodeWidget, Barcode;
import 'package:geolocator/geolocator.dart';
import 'package:uuid/uuid.dart';
import 'package:flutter/services.dart';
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
  bool byCode = false;
  final phone = TextEditingController(), password = TextEditingController();
  final code = TextEditingController();
  String? bearer, error;
  bool busy = true, foreground = true;
  Data? shift;
  bool share = false;
  bool offline = false;
  Set<String>? known;
  String money(int amount) => '${(amount / 100).toStringAsFixed(2)} ₽';

  Future<void> toggleLocation(bool value) async {
    if (value) {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!mounted) return;
      if (![
        LocationPermission.always,
        LocationPermission.whileInUse,
      ].contains(permission)) {
        setState(
          () => error = 'Нет доступа к GPS. Смена доступна без геолокации.',
        );
        return;
      }
    }
    if (!mounted) return;
    setState(() => share = value);
    if (!busy) {
      await sync('read');
    }
  }

  Future<Data?> locate() async {
    if (!share ||
        !foreground ||
        shift == null ||
        !jobs(shift!).any((j) => j['status'] == 'delivering')) {
      return null;
    }
    try {
      final p = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 6),
        ),
      );
      if (share && foreground && p.accuracy <= 100) {
        return {
          'lat': p.latitude,
          'lon': p.longitude,
          'at': p.timestamp.millisecondsSinceEpoch,
        };
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  Future<void> operation(String action, {Data? job}) async {
    final incident = action == 'incident', cash = action == 'cash';
    final value = await showDialog<String>(
      context: context,
      builder: (ctx) {
        var input = '';
        return AlertDialog(
          shape: appShape,
          title: Text(
            incident
                ? 'Сообщить о проблеме'
                : cash
                ? 'Наличные получены?'
                : 'Сдать наличные',
          ),
          content: cash
              ? Text(
                  'Подтвердите фактическое получение ${money(job!['totalMinor'])} по заказу № ${job['number']}. Отдельно оформите оплату в iiko Front.',
                )
              : TextField(
                  autofocus: true,
                  maxLength: incident ? 300 : 12,
                  onChanged: (v) => input = v.trim(),
                  keyboardType: incident
                      ? TextInputType.text
                      : const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(
                    labelText: incident ? 'Что произошло?' : 'Сумма в рублях',
                  ),
                ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Отмена'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, input),
              child: const Text('Подтвердить'),
            ),
          ],
        );
      },
    );
    if (value == null || !mounted || busy) return;
    if ((incident && value.isEmpty) ||
        (action == 'deposit' &&
            !RegExp(r'^\d{1,8}([.,]\d{1,2})?$').hasMatch(value))) {
      setState(() => error = 'Проверьте введённое значение.');
      return;
    }
    final payload = <String, dynamic>{
      'operation': const Uuid().v4(),
      if (job != null) 'order': job['id'],
      if (incident) 'note': value,
      if (cash) 'amount': job!['totalMinor'],
      if (action == 'deposit')
        'amount': (double.parse(value.replaceAll(',', '.')) * 100).round(),
    };
    if (incident) {
      if (await _vault.read(key: '$_key.pending') != null) {
        if (mounted) {
          setState(() => error = 'Дождитесь отправки предыдущего сообщения.');
        }
        return;
      }
      await _vault.write(
        key: '$_key.pending',
        value: jsonEncode({'token': bearer, 'payload': payload}),
      );
    }
    await sync(action, payload: payload);
  }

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
    phone.dispose();
    password.dispose();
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
        throw FormatException(
          path == 'login'
              ? 'Неверный телефон или пароль.'
              : path == 'activate'
              ? 'Проверьте код подключения.'
              : 'Войдите снова.',
        );
      }
      if (r.statusCode == 409) {
        throw FormatException(
          body['action'] == 'route'
              ? 'Обновите назначения. Маршрут доступен после выезда и сверки с iiko.'
              : body['action'] == 'close'
              ? 'Завершите назначения в iiko Front.'
              : 'Операция отклонена. Обновите смену и проверьте историю.',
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

  Future<void> sync(String action, {List<Data>? route, Data? payload}) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      if (action == 'activate') {
        final value = code.text.trim();
        if (byCode && !RegExp(r'^[a-fA-F0-9]{16}$').hasMatch(value)) {
          throw const FormatException('Код состоит из 16 символов.');
        }
        final digits = phone.text.replaceAll(RegExp(r'\D'), '');
        if (!byCode && !RegExp(r'^(?:[78])?\d{10}$').hasMatch(digits)) {
          throw const FormatException('Введите номер телефона.');
        }
        if (!byCode && password.text.trim().length < 10) {
          throw const FormatException('Введите пароль от 10 символов.');
        }
        final result = byCode
            ? await request('activate', {'code': value})
            : await request('login', {
                'phone': digits,
                'password': password.text,
              });
        bearer = result['token'];
        await _vault.write(key: _key, value: bearer);
        if (mounted) {
          password.clear();
          code.clear();
        }
        action = 'read';
      }
      if (action == 'read') {
        final pending = await _vault.read(key: '$_key.pending');
        if (pending != null) {
          final saved = jsonDecode(pending);
          if (saved['token'] == bearer) {
            action = 'incident';
            payload = saved['payload'];
          } else {
            await _vault.delete(key: '$_key.pending');
          }
        }
      }
      final position = await locate();
      final result = await request('shift', {
        ...?payload,
        'position': position,
        'action': action,
        if (route != null) 'route': route.map((j) => j['id']).toList(),
      });
      offline = false;
      if (action == 'incident' || action == 'logout') {
        await _vault.delete(key: '$_key.pending');
      }
      if (action == 'logout') {
        known = null;
        share = false;
        bearer = null;
        shift = null;
        await _vault.delete(key: _key);
      } else if (foreground) {
        final current = jobs(result).map((j) => j['id'] as String).toSet();
        if (known != null && current.difference(known!).isNotEmpty && mounted) {
          HapticFeedback.mediumImpact();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Новое назначение iiko')),
          );
        }
        known = current;
        if (result['start'] == null) {
          share = false;
        }
        shift = result;
      }
    } catch (e) {
      offline = e is SocketException || e is TimeoutException;
      if (!offline) {
        shift = null;
      }
      if (action == 'incident' &&
          e is FormatException &&
          (bearer == null || e.message.startsWith('Операция отклонена'))) {
        await _vault.delete(key: '$_key.pending');
      }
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
              Text('Вход для курьера', style: theme.textTheme.headlineSmall),
              const SizedBox(height: 10),
              Text(
                byCode
                    ? 'Введите одноразовый код из кабинета.'
                    : 'Введите номер телефона и пароль, который вам выдал администратор.',
              ),
              const SizedBox(height: 20),
              if (!byCode) ...[
                TextField(
                  controller: phone,
                  keyboardType: TextInputType.phone,
                  textInputAction: TextInputAction.next,
                  decoration: const InputDecoration(
                    labelText: 'Телефон',
                    hintText: '+7 900 000-00-00',
                    border: OutlineInputBorder(borderRadius: appCorners),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: password,
                  obscureText: true,
                  enableSuggestions: false,
                  autocorrect: false,
                  onSubmitted: (_) => sync('activate'),
                  decoration: const InputDecoration(
                    labelText: 'Пароль',
                    border: OutlineInputBorder(borderRadius: appCorners),
                  ),
                ),
              ] else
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
                onPressed: () => setState(() {
                  byCode = !byCode;
                  error = null;
                  password.clear();
                  code.clear();
                }),
                child: Text(byCode ? 'Войти по телефону' : 'Войти по коду'),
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
              Text(
                'На руках · ${money(s['balance'])}',
                style: theme.textTheme.titleLarge,
              ),
              if ((s['pending'] as List).any((p) => p['kind'] == 'deposit'))
                const Text('Сдача ожидает подтверждения')
              else if (s['balance'] > 0)
                OutlinedButton(
                  onPressed: busy || offline
                      ? null
                      : () => operation('deposit'),
                  child: const Text('Сдать деньги'),
                ),
              if ((s['history'] as List).isNotEmpty)
                ExpansionTile(
                  title: const Text('Последние операции'),
                  children: [
                    for (final h in s['history'])
                      ListTile(
                        title: Text(
                          "${const {'cash': 'Получено', 'incident': 'Проблема', 'deposit': 'Сдача'}[h['kind']]} ${h['amount'] == 0 ? '' : money(h['amount'])}",
                        ),
                        subtitle: Text(
                          "${time(DateTime.parse(h['created_at']).millisecondsSinceEpoch)} · ${const {'reject': 'Отклонено', 'confirm': 'Подтверждено', 'transfer': 'Передано', 'return': 'Возвращено', 'continue': 'Продолжить'}[h['decision']] ?? (h['kind'] == 'cash' ? 'Учтено' : 'На проверке')}",
                        ),
                      ),
                  ],
                ),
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
                SwitchListTile(
                  value: share,
                  onChanged: busy ? null : toggleLocation,
                  title: const Text('Передавать GPS в пути'),
                  subtitle: Text(
                    'Пока приложение открыто. Диспетчеру и последнему получателю. ${s['position'] == null ? 'Нет координат' : 'Обновлено ${time(s['position']['at'])}'}',
                  ),
                ),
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
                          if ((s['pending'] as List).any(
                            (p) => p['order_id'] == j['id'],
                          ))
                            const Text('Проблема передана диспетчеру')
                          else if (j['fresh'])
                            TextButton(
                              onPressed: busy
                                  ? null
                                  : () => operation('incident', job: j),
                              child: const Text('Сообщить о проблеме'),
                            ),
                          if (j['sbpAllowed'] == true)
                            OutlinedButton(
                              onPressed: busy || offline
                                  ? null
                                  : () async {
                                      final ok = await showDialog<bool>(
                                        context: context,
                                        builder: (ctx) => AlertDialog(
                                          shape: appShape,
                                          title: const Text(
                                            'Сформировать QR СБП?',
                                          ),
                                          content: Text(
                                            'Заказ № ${j['number']} · ${money(j['totalMinor'])}. Дождитесь сверки с банком перед сменой способа оплаты.',
                                          ),
                                          actions: [
                                            TextButton(
                                              onPressed: () =>
                                                  Navigator.pop(ctx, false),
                                              child: const Text('Отмена'),
                                            ),
                                            FilledButton(
                                              onPressed: () =>
                                                  Navigator.pop(ctx, true),
                                              child: const Text('Получить QR'),
                                            ),
                                          ],
                                        ),
                                      );
                                      if (ok == true && mounted) {
                                        await sync(
                                          'sbp',
                                          payload: {
                                            'order': j['id'],
                                            'amount': j['totalMinor'],
                                          },
                                        );
                                      }
                                    },
                              child: const Text('Оплата по СБП'),
                            ),
                          if (j['sbp'] != null)
                            Text(
                              const {
                                'initializing': 'СБП · требуется сверка',
                                'pending': 'СБП · ждём подтверждения банка',
                                'confirmed':
                                    'Банк подтвердил СБП. Сверьте оплату в iiko Front.',
                                'cancelled': 'СБП отменена',
                                'review':
                                    'СБП · уточните результат у администратора',
                              }[j['sbp']]!,
                            ),
                          if (j['link'] != null &&
                              !offline &&
                              DateTime.now().millisecondsSinceEpoch -
                                      (j['checked'] as int) <
                                  90000)
                            Center(
                              child: Container(
                                color: white,
                                padding: const EdgeInsets.all(18),
                                child: BarcodeWidget(
                                  barcode: Barcode.qrCode(),
                                  data: j['link'],
                                  width: 190,
                                  height: 190,
                                ),
                              ),
                            ),
                          if (j['cashAllowed'] == true)
                            FilledButton(
                              onPressed: busy || offline
                                  ? null
                                  : () => operation('cash', job: j),
                              child: const Text('Получил наличные'),
                            ),
                          if (!j['fresh'] ||
                              DateTime.now().millisecondsSinceEpoch -
                                      (j['checked'] as int) >
                                  90000)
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
