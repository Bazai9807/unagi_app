import 'dart:async';
import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoDatePicker, CupertinoDatePickerMode;
import 'package:material_ui/material_ui.dart';

const asapLabel = 'Как можно скорее';
const _moscow = Duration(hours: 3);
String _two(int n) => n.toString().padLeft(2, '0');
String _clock(DateTime t) => '${_two(t.hour)}:${_two(t.minute)}';
String slotLabel(DateTime instant) {
  final t = instant.toUtc().add(_moscow);
  return '${_two(t.day)}.${_two(t.month)} · ${_clock(t)}';
}

bool _isOpen(DateTime t, String a, String b) {
  final h = _clock(t);
  return a.compareTo(b) < 0
      ? h.compareTo(a) >= 0 && h.compareTo(b) < 0
      : h.compareTo(a) >= 0 || h.compareTo(b) < 0;
}

DateTime firstSlotAt(
  DateTime now,
  int minutes,
  String opening,
  String closing,
) {
  final step = const Duration(minutes: 10).inMicroseconds;
  DateTime roundUp(DateTime t) => DateTime.fromMicrosecondsSinceEpoch(
    ((t.microsecondsSinceEpoch + step - 1) ~/ step) * step,
    isUtc: true,
  );
  final lead = Duration(minutes: minutes);
  final earliest = roundUp(now.add(lead));
  if (!_isOpen(now, opening, closing) || !_isOpen(earliest, opening, closing)) {
    final parts = opening.split(':');
    var start = DateTime.utc(
      now.year,
      now.month,
      now.day,
      int.parse(parts.first),
      int.parse(parts.last),
    );
    if (start.isBefore(now)) start = start.add(const Duration(days: 1));
    return roundUp(start.add(lead));
  }
  return earliest;
}

class ReceiveClock extends StatefulWidget {
  const ReceiveClock({
    super.key,
    required this.planned,
    required this.minutes,
    required this.opening,
    required this.closing,
  });
  final DateTime? planned;
  final int? minutes;
  final String opening, closing;
  @override
  State<ReceiveClock> createState() => _ReceiveClockState();
}

class _ReceiveClockState extends State<ReceiveClock> {
  Timer? refresh;
  @override
  void initState() {
    super.initState();
    schedule();
  }

  void schedule() {
    final now = DateTime.now();
    refresh = Timer(Duration(seconds: 60 - now.second), () {
      setState(() {});
      schedule();
    });
  }

  @override
  void dispose() {
    refresh?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now().toUtc().add(_moscow);
    final t =
        widget.planned?.toUtc().add(_moscow) ??
        (widget.minutes == null
            ? null
            : firstSlotAt(
                now,
                widget.minutes!,
                widget.opening,
                widget.closing,
              ));
    final theme = Theme.of(context);
    Widget cell(String key, int? n) => Container(
      key: ValueKey(key),
      width: 40,
      height: 40,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: theme.colorScheme.outlineVariant),
      ),
      padding: const EdgeInsets.all(4),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(
          n == null ? '––' : _two(n),
          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 21),
        ),
      ),
    );
    return Semantics(
      button: true,
      hint: 'Изменить время получения',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (t != null &&
              (widget.planned != null || !DateUtils.isSameDay(now, t)))
            Text(
              '${_two(t.day)}.${_two(t.month)}',
              style: theme.textTheme.bodySmall,
            ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              cell('receive-hour', t?.hour),
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  ':',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
                ),
              ),
              cell('receive-minute', t?.minute),
            ],
          ),
        ],
      ),
    );
  }
}

class OrderTimePicker extends StatefulWidget {
  final bool scheduled;
  const OrderTimePicker({
    super.key,
    required this.scheduled,
    required this.minutes,
    required this.opening,
    required this.closing,
    this.initial,
  });
  final int minutes;
  final String opening, closing;
  final DateTime? initial;
  @override
  State<OrderTimePicker> createState() => _OrderTimePickerState();
}

class _OrderTimePickerState extends State<OrderTimePicker> {
  // Keep Moscow calendar fields independent of the handset's time zone.
  DateTime get now => DateTime.now().toUtc().add(_moscow);
  DateTime get earliest => now.add(Duration(minutes: widget.minutes));
  bool open(DateTime t) => _isOpen(t, widget.opening, widget.closing);
  DateTime firstSlot() =>
      firstSlotAt(now, widget.minutes, widget.opening, widget.closing);

  late final first = firstSlot();
  late DateTime value = widget.initial?.add(_moscow) ?? first;
  late final initial = value;

  Future<void> calendar() async {
    final today = now;
    final date = await showDatePicker(
      context: context,
      firstDate: DateTime(today.year, today.month, today.day),
      lastDate: DateTime(today.year + 1, today.month, today.day),
      initialDate: value.isBefore(today) ? today : value,
      helpText: 'Дата получения',
    );
    if (mounted && date != null) {
      setState(
        () => value = DateTime.utc(
          date.year,
          date.month,
          date.day,
          value.hour,
          value.minute,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final error = value.isBefore(earliest)
        ? 'Ближайшее время — ${slotLabel(firstSlot().subtract(_moscow))}'
        : !open(value)
        ? 'Выберите время работы точки'
        : null;
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Когда получить заказ',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.bolt_outlined),
              title: const Text(asapLabel),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.pop(context, asapLabel),
            ),
            if (!widget.scheduled)
              const Text('Эта точка не принимает предзаказы.')
            else ...[
              const Divider(),
              const Text('Ко времени'),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.calendar_today_outlined),
                title: Text(
                  MaterialLocalizations.of(context).formatFullDate(value),
                ),
                trailing: const Icon(Icons.expand_more),
                onTap: calendar,
              ),
              SizedBox(
                height: 190,
                child: CupertinoDatePicker(
                  mode: CupertinoDatePickerMode.time,
                  use24hFormat: true,
                  minuteInterval: 10,
                  initialDateTime: initial,
                  onDateTimeChanged: (t) => setState(
                    () => value = DateTime.utc(
                      value.year,
                      value.month,
                      value.day,
                      t.hour,
                      t.minute,
                    ),
                  ),
                ),
              ),
              Text(
                'Время московское · ${widget.opening}–${widget.closing}',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 10),
              if (error != null)
                Text(
                  error,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              FilledButton(
                onPressed: error != null
                    ? null
                    : () {
                        if (value.isBefore(earliest)) {
                          setState(() {});
                          return;
                        }
                        Navigator.pop(context, value.subtract(_moscow));
                      },
                child: Text('Выбрать · ${_clock(value)}'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
