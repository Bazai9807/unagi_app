typedef Data = Map<String, dynamic>;
const stages = [
  'Свободен',
  'Назначен',
  'У курьера',
  'В пути',
  'Прибыл',
  'Оплачен',
  'Доставлен',
  'Закрыт',
  'Возвращён',
];
const actions = [
  'Взять заказ',
  'Забрать заказ',
  'Выехал',
  'Прибыл',
  'Получить наличные',
  'Доставлен',
  'Закрыть заказ',
];
const issues = [
  'Нет ответа',
  'Неверный адрес',
  'Отказ',
  'Проблема с оплатой',
  'Повреждение',
  'Другое',
];
Data pilot() {
  final now = DateTime.now().millisecondsSinceEpoch;
  return {
    'rev': 0,
    'start': 0,
    'pause': false,
    'cash': 0,
    'pending': 0,
    'events': [],
    'jobs': [
      for (var i = 0; i < 4; i++)
        <String, dynamic>{
          'id': 1842 + i,
          'address': [
            'Москва, Арбат, 24',
            'Москва, Поварская, 10',
            'Москва, Новый Арбат, 17',
            'Москва, Смоленская площадь, 3',
          ][i],
          'amount': [1890, 2360, 980, 1540][i],
          'paid': i.isOdd,
          'due': now + (20 + i * 14) * 60000,
          'stage': 0,
          'issue': '',
          'qr': false,
        },
    ],
  };
}

List<Data> jobs(Data s) => (s['jobs'] as List).cast<Data>();
bool active(Data j) => j['stage'] > 0 && j['stage'] < 7;
Data change(
  Data s,
  String op, {
  int id = 0,
  int value = 0,
  String note = '',
  bool dispatcher = false,
}) {
  void check(bool ok) {
    if (!ok) {
      throw StateError('Действие недоступно. Проверьте состояние смены.');
    }
  }

  final list = jobs(s), mine = list.where(active);
  final open = s['start'] != 0;
  var log = op;
  check(
    dispatcher ==
        [
          'Подтвердить сдачу',
          'Отклонить сдачу',
          'Продолжить',
          'Принять возврат',
          'Банк подтвердил',
          'Банк отклонил',
          'Назначить',
        ].contains(op),
  );
  switch (op) {
    case 'Открыть смену':
      check(!open);
      s['start'] = DateTime.now().millisecondsSinceEpoch;
    case 'Закрыть смену':
      check(open && mine.isEmpty);
      s['start'] = 0;
      s['pause'] = false;
    case 'Перерыв':
    case 'Вернуться':
      check(open && mine.isEmpty);
      s['pause'] = op == 'Перерыв';
    case 'Сдать деньги':
      check(value > 0 && value <= s['cash'] && s['pending'] == 0);
      s['pending'] = value;
      log += ' · $value ₽';
    case 'Подтвердить сдачу':
    case 'Отклонить сдачу':
      check(s['pending'] > 0);
      log += ' · ${s['pending']} ₽';
      if (op == 'Подтвердить сдачу') s['cash'] -= s['pending'];
      s['pending'] = 0;
    default:
      check(open && !s['pause'] && list.any((j) => j['id'] == id));
      final j = list.firstWhere((j) => j['id'] == id);
      final int step = j['stage'];
      check(step < 7);
      log = '#$id · $op';
      if (j['qr']) {
        check(op == 'Банк подтвердил' || op == 'Банк отклонил');
        j['qr'] = false;
        if (op == 'Банк подтвердил') {
          j['paid'] = true;
          j['stage'] = 5;
        }
      } else if (j['issue'] != '') {
        check(op == 'Продолжить' || (op == 'Принять возврат' && step < 5));
        j['issue'] = '';
        if (op == 'Принять возврат') j['stage'] = 8;
      } else if (op == 'Первым') {
        check(active(j));
        list.remove(j);
        list.insert(0, j);
      } else if (op == 'Проблема' || op == 'Отказаться') {
        check(
          step > 0 && step < 6 && note.trim().isNotEmpty && note.length <= 200,
        );
        if (op == 'Отказаться') {
          check(step == 1);
          j['stage'] = 0;
        } else {
          j['issue'] = note;
        }
        log += ' · $note';
      } else if (op == 'СБП') {
        check(step == 4);
        j['qr'] = true;
      } else {
        check(op == actions[step] || (step == 0 && op == 'Назначить'));
        if (step == 0) check(mine.length < 3);
        if (step == 4) {
          check(value >= j['amount']);
          s['cash'] += j['amount'];
          log += ' · ${j['amount']} ₽';
        }
        j['stage'] = step == 3 && j['paid'] ? 5 : step + 1;
      }
  }
  s['rev']++;
  (s['events'] as List).insert(
    0,
    '${DateTime.now().toString().substring(11, 16)}  $log',
  );
  return s;
}
