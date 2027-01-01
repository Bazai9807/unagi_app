part of '../../main.dart';

final guestPush = GuestPush();

class GuestPush {
  static const channel = MethodChannel('unagi/push');
  bool marketing = false, loyalty = false, remoteOrders = false;
  Future<bool> _pending = Future.value(false);
  Future<void> init() async {
    final prefs = await SharedPreferences.getInstance();
    if (bearer == null) {
      await clear();
    }
    marketing = prefs.getBool('unagi.push.marketing') ?? false;
    loyalty = prefs.getBool('unagi.push.loyalty') ?? false;
    channel.setMethodCallHandler((call) async {
      if (call.method == 'renew') unawaited(sync());
    });
    unawaited(sync());
  }

  Future<void> configure([Json? options]) async {
    try {
      await channel.invokeMethod<void>('configure', options);
    } catch (_) {}
  }

  Future<void> clear() async {
    marketing = loyalty = remoteOrders = false;
    await configure();
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('unagi.push.marketing');
    await prefs.remove('unagi.push.loyalty');
    await prefs.remove('unagi.push.registered');
  }

  Future<void> disable(String key) async {
    if (key == 'orders') remoteOrders = false;
    try {
      await channel.invokeMethod<void>('disable', key);
    } catch (_) {}
  }

  Future<bool> sync() {
    final owner = bearer;
    return _pending = _pending.then((_) async {
      if (owner == null || owner != bearer) return false;
      try {
        final prefs = await SharedPreferences.getInstance();
        if (!marketing &&
            !loyalty &&
            !tracker.allowed &&
            prefs.getBool('unagi.push.registered') != true) {
          await configure();
          return true;
        }
        final state = await channel
            .invokeMapMethod<String, dynamic>('token')
            .timeout(const Duration(seconds: 15));
        if (state == null || state['token'] == null || owner != bearer) {
          return false;
        }
        final choices = <String, dynamic>{
          'marketing': marketing && state['marketing'] == true,
          'loyalty': loyalty && state['loyalty'] == true,
          'orders': tracker.allowed && state['orders'] == true,
        };
        final response = await api('auth/push', {
          'token': state['token'],
          ...choices,
        }).timeout(const Duration(seconds: 12));
        if (owner != bearer ||
            (!marketing && choices['marketing'] == true) ||
            (!loyalty && choices['loyalty'] == true) ||
            (!tracker.allowed && choices['orders'] == true)) {
          return false;
        }
        await prefs.setBool('unagi.push.registered', true);
        remoteOrders = response['enabled'] == true && choices['orders'] == true;
        await configure({
          ...choices,
          'orders': remoteOrders,
          'session': response['session'],
        });
        return response['enabled'] == true &&
            (!marketing || choices['marketing'] == true) &&
            (!loyalty || choices['loyalty'] == true);
      } catch (_) {
        return false;
      }
    });
  }

  Future<String?> change(String key, bool on) async {
    final owner = bearer;
    if (on && !await tracker.requestPermission()) {
      return 'Разрешите уведомления в настройках телефона';
    }
    if (owner == null || owner != bearer) return 'Войдите заново';
    final prefs = await SharedPreferences.getInstance();
    if (key == 'marketing') {
      marketing = on;
    } else {
      loyalty = on;
    }
    await prefs.setBool('unagi.push.$key', on);
    if (!on) await disable(key);
    if (await sync()) return null;
    return 'Не удалось подтвердить подписку. Проверьте сеть и разрешения телефона. Повторим при открытии приложения.';
  }
}

class PushSwitch extends StatefulWidget {
  const PushSwitch(this.category, this.title, {super.key});
  final String category, title;
  @override
  State<PushSwitch> createState() => _PushSwitchState();
}

class _PushSwitchState extends State<PushSwitch> {
  bool busy = false;
  @override
  Widget build(BuildContext context) => SwitchListTile(
    title: Text(widget.title),
    subtitle: widget.category == 'marketing'
        ? const Text('Согласен получать рекламные уведомления UNAGI')
        : null,
    value: widget.category == 'marketing'
        ? guestPush.marketing
        : guestPush.loyalty,
    onChanged: busy
        ? null
        : (on) async {
            setState(() => busy = true);
            try {
              final message = await guestPush.change(widget.category, on);
              if (context.mounted && message != null) {
                final messenger = ScaffoldMessenger.of(context);
                Navigator.pop(context);
                messenger.showSnackBar(SnackBar(content: Text(message)));
              }
            } finally {
              if (mounted) setState(() => busy = false);
            }
          },
  );
}
