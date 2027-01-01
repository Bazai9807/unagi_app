part of '../../main.dart';

// Same solar elevation and coordinates as shared/www/domain.js.
ThemeMode daylight(DateTime time) {
  const rad = math.pi / 180;
  final days = time.millisecondsSinceEpoch / 86400000 - 10957.5;
  final anomaly = (357.529 + 0.98560028 * days) * rad;
  final ecliptic =
      (280.459 +
          0.98564736 * days +
          1.915 * math.sin(anomaly) +
          0.020 * math.sin(2 * anomaly)) *
      rad;
  final tilt = (23.439 - 0.00000036 * days) * rad;
  final declination = math.asin(math.sin(tilt) * math.sin(ecliptic));
  final ascension = math.atan2(
    math.cos(tilt) * math.sin(ecliptic),
    math.cos(ecliptic),
  );
  final angle =
      (280.46061837 + 360.98564736629 * days + 44.646854) * rad - ascension;
  const lat = 43.029139 * rad;
  final altitude =
      math.sin(lat) * math.sin(declination) +
      math.cos(lat) * math.cos(declination) * math.cos(angle);
  return altitude >= math.sin(-0.833 * rad) ? ThemeMode.light : ThemeMode.dark;
}

String branchLabel(Json b) =>
    (b['address'] ?? '').toString().trim().isEmpty ? b['name'] : b['address'];
bool available(Json b, [String? mode]) =>
    b['acceptingOrders'] != false &&
    (mode == null
        ? (b['modes']?['delivery'] == true || b['modes']?['pickup'] == true)
        : b['modes']?[mode] == true);
final restaurant = Restaurant();

class Restaurant extends ChangeNotifier {
  List<Json> branches = [];
  Json palette = {};
  String? selected;
  bool loading = false, failed = false;
  static const key = 'unagi.branch.unagi-1';
  Json? get current =>
      branches.where((b) => b['id'] == selected).firstOrNull ??
      (branches.length == 1 ? branches.first : null);
  String? get pickup =>
      current?['modes']?['pickup'] == true ? (current?['id']) : null;
  void restore(SharedPreferences prefs) {
    selected = prefs.getString(key);
    try {
      palette = jsonDecode(prefs.getString('unagi.palette') ?? '{}');
    } catch (_) {}
  }

  Future<void> select(String id) async {
    selected = id;
    notifyListeners();
    await (await SharedPreferences.getInstance()).setString(key, id);
  }

  Future<void> refresh() async {
    if (loading) return;
    loading = true;
    try {
      final data = await getApi('config');
      branches = List<Json>.from(
        data['branches'],
      ).where((b) => b['brandId'] == 'unagi-1' && available(b)).toList();
      final brand = List<Json>.from(
        data['brands'],
      ).where((b) => b['id'] == 'unagi-1').firstOrNull;
      palette = brand?['theme'] ?? {};
      failed = false;
      await (await SharedPreferences.getInstance()).setString(
        'unagi.palette',
        jsonEncode(palette),
      );
    } catch (_) {
      failed = true;
    } finally {
      loading = false;
      notifyListeners();
    }
  }

  Color color(String key, Color fallback) {
    final v = palette[key];
    return v is String && RegExp(r'^#[a-fA-F0-9]{6}$').hasMatch(v)
        ? Color(0xff000000 | int.parse(v.substring(1), radix: 16))
        : fallback;
  }

  ThemeData theme(bool night) {
    final accent = color('primary', orange);
    final paper = night ? dark : color('background', const Color(0xfff7f5f0));
    final ink = night
        ? const Color(0xfff7f7f8)
        : color('text', const Color(0xff252b24));
    final scheme = ColorScheme.fromSeed(
      seedColor: accent,
      brightness: night ? Brightness.dark : Brightness.light,
      primary: accent,
      onPrimary: color('onPrimary', white),
      surface: paper,
      onSurface: ink,
      surfaceContainerLow: night ? tile : color('card', white),
      onSurfaceVariant: night
          ? const Color(0xffb6b6bd)
          : color('muted', const Color(0xff6e7669)),
      secondary: night
          ? const Color(0xff303034)
          : color('secondary', const Color(0xffe7af13)),
    );
    return ThemeData(
      colorScheme: scheme,
      scaffoldBackgroundColor: paper,
      cardTheme: const CardThemeData(shape: appShape),
      dialogTheme: const DialogThemeData(shape: appShape),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(shape: appShape),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          shape: appShape,
          backgroundColor: accent,
          foregroundColor: scheme.onPrimary,
          padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 16),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: paper,
        showDragHandle: true,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: appCorner),
        ),
      ),
    );
  }
}

Future<void> choosePoint(BuildContext context) async {
  unawaited(restaurant.refresh());
  await showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    builder: (ctx) => SafeArea(
      child: ListenableBuilder(
        listenable: restaurant,
        builder: (_, child) => ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.fromLTRB(18, 0, 18, 22),
          children: [
            Text('Точка заказа', style: Theme.of(ctx).textTheme.headlineSmall),
            const SizedBox(height: 12),
            if (restaurant.loading) const LinearProgressIndicator(),
            if (restaurant.failed)
              TextButton(
                onPressed: restaurant.refresh,
                child: const Text('Не удалось обновить точки. Повторить'),
              ),
            if (!restaurant.loading &&
                !restaurant.failed &&
                restaurant.branches.isEmpty)
              const Text('Нет доступных точек'),
            for (final b in restaurant.branches)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.place_outlined),
                title: Text(branchLabel(b)),
                subtitle: b['pickupMinutes'] == null
                    ? null
                    : Text('Самовывоз · ${b['pickupMinutes']} мин'),
                selected: b == restaurant.current,
                trailing: b == restaurant.current
                    ? const Icon(Icons.check_circle)
                    : null,
                onTap: () {
                  restaurant.select(b['id']);
                  Navigator.pop(ctx);
                },
              ),
            const Text('При доставке выберем ресторан по вашему адресу.'),
          ],
        ),
      ),
    ),
  );
}

Future<void> information(
  BuildContext context,
  String title,
  String body, {
  String? phone,
}) => showModalBottomSheet<void>(
  context: context,
  useSafeArea: true,
  builder: (ctx) => SafeArea(
    child: ListView(
      shrinkWrap: true,
      padding: const EdgeInsets.fromLTRB(24, 0, 24, 28),
      children: [
        Text(title, style: Theme.of(ctx).textTheme.headlineSmall),
        const SizedBox(height: 14),
        Text(body, style: const TextStyle(fontSize: 16, height: 1.45)),
        if (phone != null)
          FilledButton.icon(
            onPressed: () => external(ctx, Uri(scheme: 'tel', path: phone)),
            icon: const Icon(Icons.phone),
            label: Text(phone),
          ),
      ],
    ),
  ),
);
void contacts(BuildContext context) {
  final point = restaurant.current;
  final phone =
      [
            point?['phone'],
            point?['contactPhone'],
            ...tracker.value
                .where((o) => point == null || o['branch'] == point['name'])
                .map((o) => o['phone']),
            if (point?['id'] == 'point-1') '+78672289717',
          ]
          .whereType<String>()
          .where((s) => RegExp(r'^\+?\d{10,15}$').hasMatch(s))
          .firstOrNull;
  information(
    context,
    'Связаться с рестораном',
    phone == null
        ? (point == null
              ? 'Сначала выберите точку на главной странице.'
              : 'Телефон этой точки пока не указан.')
        : point == null
        ? 'Телефон ресторана'
        : branchLabel(point),
    phone: phone,
  );
}

class UpdateTile extends StatefulWidget {
  const UpdateTile({super.key});
  @override
  State<UpdateTile> createState() => _UpdateTileState();
}

class _UpdateTileState extends State<UpdateTile> {
  bool checking = false;
  String status = '';
  Future<void> check() async {
    if (checking) return;
    setState(() => checking = true);
    try {
      final package = await PackageInfo.fromPlatform();
      if (package.packageName != 'ru.unagi.mobile.preview' ||
          package.installerStore != 'com.android.vending') {
        status = 'Для проверки нужна версия из Google Play.';
        return;
      }
      final info = await InAppUpdate.checkForUpdate();
      if (!mounted) return;
      if (info.updateAvailability == UpdateAvailability.updateNotAvailable) {
        status = 'Установлена последняя версия';
        return;
      }
      if (info.updateAvailability == UpdateAvailability.unknown) {
        status = 'Google Play не ответил. Повторите позже.';
        return;
      }
      if (info.immediateUpdateAllowed ||
          info.updateAvailability ==
              UpdateAvailability.developerTriggeredUpdateInProgress) {
        await InAppUpdate.performImmediateUpdate();
      } else if (info.flexibleUpdateAllowed) {
        final result = await InAppUpdate.startFlexibleUpdate();
        if (result == AppUpdateResult.success) {
          await InAppUpdate.completeFlexibleUpdate();
        }
      } else {
        status = 'Обновление доступно в Google Play.';
      }
    } catch (_) {
      status = 'Не удалось проверить обновления. Попробуйте позже.';
    } finally {
      if (mounted) setState(() => checking = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListTile(
    leading: const Icon(Icons.system_update),
    title: const Text('Проверить обновления'),
    subtitle: status.isEmpty ? null : Text(status),
    onTap: checking ? null : check,
    trailing: checking
        ? const SizedBox.square(
            dimension: 20,
            child: CircularProgressIndicator(),
          )
        : null,
  );
}
