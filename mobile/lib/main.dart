import 'package:in_app_update/in_app_update.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'dart:convert';
import 'dart:async';
import 'package:barcode_widget/barcode_widget.dart' show BarcodeWidget, Barcode;
import 'package:url_launcher/url_launcher.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'session.dart';
import 'dart:ui' show ImageFilter;
import 'dart:math' as math;

import 'package:cupertino_ui/cupertino_ui.dart'
    show CupertinoPageRoute, CupertinoDatePicker, CupertinoDatePickerMode;
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter/scheduler.dart' show Ticker;
import 'snow_motion.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:video_player/video_player.dart';

import 'catalog.dart';
part 'details.dart';
part 'account.dart';
part 'orders.dart';
part 'receive.dart';
part 'settings.dart';
part 'for_you.dart';
part 'swipe_basket.dart';
part 'basket_winter.dart';

const appCorner = Radius.circular(22);
const appCorners = BorderRadius.all(appCorner);
const appShape = RoundedRectangleBorder(borderRadius: appCorners);
const orange = Color(0xffc94d00);
const muted = Color(0xff93959b);
const white = Colors.white;
const dark = Color(0xff161920);
const tile = Color(0xff141517);

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  final prefs = await SharedPreferences.getInstance();
  restaurant.restore(prefs);
  final saved = prefs.getString('unagi.theme');
  appearance.value = ['light', 'dark'].contains(saved) ? saved! : 'auto';
  runApp(Unagi(playIntro: await shouldPlayIntro(prefs)));
}

Future<bool> shouldPlayIntro(SharedPreferences prefs) async {
  const key = 'unagi.intro.session';
  try {
    final id = await const MethodChannel(
      'unagi/launch',
    ).invokeMethod<String>('session');
    if (id == null || id.isEmpty) return true;
    if (prefs.getString(key) == id) return false;
    await prefs.setString(key, id);
  } on MissingPluginException {
    return true;
  } on PlatformException {
    return true;
  }
  return true;
}

final appearance = ValueNotifier('auto');

class Unagi extends StatefulWidget {
  const Unagi({super.key, this.playIntro = true});
  final bool playIntro;
  @override
  State<Unagi> createState() => _UnagiState();
}

class _UnagiState extends State<Unagi> with WidgetsBindingObserver {
  late final Timer clock;
  ThemeMode sun = daylight(DateTime.now());
  late final changes = Listenable.merge([restaurant, appearance]);
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(restaurant.refresh());
    clock = Timer.periodic(const Duration(minutes: 1), (t) {
      tick();
      if (t.tick % 5 == 0 &&
          WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) {
        restaurant.refresh();
      }
    });
  }

  void tick() {
    final next = daylight(DateTime.now());
    if (next != sun) setState(() => sun = next);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      tick();
      restaurant.refresh();
      tracker.refresh();
    }
  }

  @override
  void dispose() {
    clock.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: changes,
    builder: (_, child) => MaterialApp(
      title: 'UNAGI',
      debugShowCheckedModeBanner: false,
      locale: const Locale('ru'),
      supportedLocales: const [Locale('ru')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      themeMode: switch (appearance.value) {
        'dark' => ThemeMode.dark,
        'light' => ThemeMode.light,
        _ => sun,
      },
      theme: restaurant.theme(false),
      darkTheme: restaurant.theme(true),
      home: Start(playIntro: widget.playIntro),
    ),
  );
}

class Start extends StatefulWidget {
  const Start({super.key, required this.playIntro});
  final bool playIntro;
  @override
  State<Start> createState() => _StartState();
}

class _StartState extends State<Start> with WidgetsBindingObserver {
  late Future<Basket> future = load();
  late bool opening = widget.playIntro;
  late bool showIntro = widget.playIntro;
  bool interrupted = false;
  Timer? timeout;
  Future<Basket> load() async {
    final catalog = Catalog(await getApi('published-menu/unagi-1'));
    final cart = Basket(catalog);
    try {
      final prefs = await SharedPreferences.getInstance();
      cart.restore(
        prefs.getString('unagi.pilot.cart.${catalog.revision}') ?? '[]',
      );
    } catch (_) {
      /* Corrupt device cache must not block opening the menu. */
    }
    return cart;
  }

  void finish() {
    if (!mounted || !opening) return;
    timeout?.cancel();
    setState(() => opening = false);
    unawaited(tracker.firstPermission());
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (opening) {
      timeout = Timer(const Duration(seconds: 9), finish);
    } else {
      unawaited(tracker.firstPermission());
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused && showIntro) {
      timeout?.cancel();
      interrupted = opening;
      setState(() {
        opening = false;
        showIntro = false;
      });
    } else if (state == AppLifecycleState.resumed && interrupted) {
      interrupted = false;
      unawaited(tracker.firstPermission());
    }
  }

  @override
  void dispose() {
    timeout?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    resizeToAvoidBottomInset: false,
    body: Stack(
      fit: StackFit.expand,
      children: [
        FutureBuilder(
          future: future,
          builder: (context, snapshot) {
            if (snapshot.hasData) {
              return Store(cart: snapshot.requireData, active: !opening);
            }
            if (snapshot.hasError) {
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text('Не удалось загрузить меню'),
                    const SizedBox(height: 16),
                    FilledButton(
                      onPressed: () => setState(() => future = load()),
                      child: const Text('Попробовать ещё раз'),
                    ),
                  ],
                ),
              );
            }
            return const Center(child: CircularProgressIndicator());
          },
        ),
        if (showIntro)
          IgnorePointer(
            ignoring: !opening,
            child: AnimatedOpacity(
              opacity: opening ? 1 : 0,
              duration: const Duration(seconds: 1),
              onEnd: () {
                if (mounted && !opening) setState(() => showIntro = false);
              },
              child: ColoredBox(
                color: const Color(0xffec7019),
                child: Film('assets/unagi-intro.mp4', end: finish),
              ),
            ),
          ),
      ],
    ),
  );
}

class Film extends StatefulWidget {
  const Film(
    this.url, {
    super.key,
    this.end,
    this.silent = true,
    this.poster = '',
    this.placeholder,
    this.asset = false,
  });
  final String url, poster;
  final Widget? placeholder;
  final VoidCallback? end;
  final bool silent;
  final bool asset;
  @override
  State<Film> createState() => _FilmState();
}

class _FilmState extends State<Film> {
  late final VideoPlayerController video;
  late bool silent = widget.silent;
  bool ready = false;
  void check() {
    if (widget.asset && video.value.hasError && mounted && ready) {
      setState(() => ready = false);
    }
    if (video.value.isCompleted || video.value.hasError) widget.end?.call();
  }

  @override
  void initState() {
    super.initState();
    video = widget.asset || widget.end != null
        ? VideoPlayerController.asset(widget.url)
        : VideoPlayerController.networkUrl(Uri.parse(widget.url));
    play();
  }

  Future<void> play() async {
    try {
      await video.initialize();
      if (!mounted) return;
      video.addListener(check);
      await video.setLooping(widget.end == null && !widget.asset);
      await video.setVolume(silent ? 0 : 1);
      if (!mounted) return;
      await video.play();
      if (mounted && !video.value.hasError) setState(() => ready = true);
    } catch (_) {
      if (mounted) widget.end?.call();
    }
  }

  @override
  void dispose() {
    video.removeListener(check);
    video.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) {
      if (widget.placeholder != null) return widget.placeholder!;
      return widget.poster.isEmpty
          ? const SizedBox.expand()
          : photo(widget.poster, width: 1080);
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        ClipRect(
          child: FittedBox(
            fit: widget.end == null ? BoxFit.cover : BoxFit.contain,
            child: SizedBox.fromSize(
              size: video.value.size,
              child: VideoPlayer(video),
            ),
          ),
        ),
        if (!widget.silent)
          Positioned(
            right: 12,
            top: MediaQuery.paddingOf(context).top + 4,
            child: IconButton(
              tooltip: silent ? 'Включить звук' : 'Выключить звук',
              icon: Icon(
                silent ? Icons.volume_off_outlined : Icons.volume_up_outlined,
                size: 20,
              ),
              onPressed: () {
                setState(() => silent = !silent);
                video.setVolume(silent ? 0 : 1);
              },
            ),
          ),
      ],
    );
  }
}

String frame(String url) => url.replaceFirst(RegExp(r'\.mp4$'), '.jpg');
Widget photo(String url, {int width = 650}) {
  const empty = ColoredBox(
    color: tile,
    child: Center(child: Icon(Icons.restaurant_outlined, color: muted)),
  );
  if (url.isEmpty) return empty;
  return Image.network(
    url,
    fit: BoxFit.cover,
    cacheWidth: width,
    errorBuilder: (_, _, _) => empty,
  );
}

class Quantity extends StatelessWidget {
  const Quantity(this.line, this.save, {super.key});
  final Line line;
  final VoidCallback save;
  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    Widget step(int delta) => IconButton(
      style: IconButton.styleFrom(
        minimumSize: const Size(32, 42),
        padding: EdgeInsets.zero,
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
      ),
      tooltip: delta > 0 ? 'Увеличить' : 'Уменьшить',
      onPressed: delta > 0 && line.count >= 30
          ? null
          : () {
              line.count += delta;
              save();
            },
      icon: Icon(delta > 0 ? Icons.add : Icons.remove, size: 18),
    );
    return SizedBox(
      height: 48,
      child: Center(
        child: Material(
          color: scheme.primaryContainer,
          borderRadius: appCorners,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              step(-1),
              Text(
                '${line.count}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              step(1),
            ],
          ),
        ),
      ),
    );
  }
}

class MenuScrollPhysics extends ClampingScrollPhysics {
  const MenuScrollPhysics({super.parent});

  @override
  MenuScrollPhysics applyTo(ScrollPhysics? ancestor) =>
      MenuScrollPhysics(parent: buildParent(ancestor));

  @override
  Simulation? createBallisticSimulation(
    ScrollMetrics position,
    double velocity,
  ) {
    final fling = super.createBallisticSimulation(position, velocity);
    if (fling is! ClampingScrollSimulation) return fling;
    return ClampingScrollSimulation(
      position: fling.position,
      velocity: fling.velocity,
      // Half the coast distance of build 207 at the same release velocity.
      friction: 0.061528,
      tolerance: fling.tolerance,
    );
  }
}

class Store extends StatefulWidget {
  const Store({super.key, required this.cart, required this.active});
  final Basket cart;
  final bool active;
  @override
  State<Store> createState() => _StoreState();
}

class _StoreState extends State<Store> with SingleTickerProviderStateMixin {
  late final sheet = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 290),
  );
  bool draggingOrder = false;
  Basket get cart => widget.cart;
  Catalog get menu => cart.menu;
  late final feed = ForYou(menu);
  late final departments = [feed.department, ...menu.departments];
  int generation = 0;
  Future<void> refreshFeed() async {
    if (!widget.active) return;
    final request = ++generation;
    await tracker.ready;
    if (!mounted || generation != request) return;
    final session = bearer;
    if (feed.session != session) setState(() => feed.reset(session));
    Future<void> fetch(bool mine) async {
      Json? result;
      try {
        result = mine ? await api('for-you/mine') : await getApi('for-you');
      } catch (_) {}
      if (!mounted || request != generation || session != bearer) return;
      setState(() => feed.update(mine, result));
    }

    await Future.wait([fetch(false), if (session != null) fetch(true)]);
  }

  late final List<ScrollController> scrolls = List.generate(
    departments.length,
    (_) => ScrollController(),
  );
  final pages = PageController(), heroPages = PageController();
  final search = TextEditingController();
  final focus = FocusNode();
  final parentStrip = ScrollController(), childStrip = ScrollController();
  final keys = <String, GlobalKey>{};
  int parent = 0, cover = 0;
  final activeSection = ValueNotifier<int>(0);
  bool expanded = false, detail = false, allowClose = false;
  String query = '';
  int? scrollingTo;
  double rowHeight = 0, drag = 0;
  Department get current => departments[parent];
  List<Section> get sections => current.sections;
  @override
  void initState() {
    super.initState();
    tracker.addListener(orderChanged);
    tracker.start();
    restaurant.addListener(refreshPoint);
    if (widget.active) checkOnLaunch();
    for (final (i, sc) in scrolls.indexed) {
      sc.addListener(() {
        if (i == parent) track();
      });
    }
    focus.addListener(() {
      if (focus.hasFocus) expand(true);
    });
  }

  @override
  void dispose() {
    restaurant.removeListener(refreshPoint);
    tracker.removeListener(orderChanged);
    tracker.stop();
    sheet.dispose();
    activeSection.dispose();
    for (final sc in scrolls) {
      sc.dispose();
    }
    pages.dispose();
    heroPages.dispose();
    focus.dispose();
    search.dispose();
    parentStrip.dispose();
    childStrip.dispose();
    super.dispose();
  }

  void refreshPoint() {
    if (mounted) setState(() {});
  }

  @override
  void didUpdateWidget(Store oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!oldWidget.active && widget.active) checkOnLaunch();
  }

  Future<void> checkOnLaunch() async {
    unawaited(refreshFeed());
    if (defaultTargetPlatform != TargetPlatform.android) return;
    try {
      final p = await PackageInfo.fromPlatform();
      if (p.installerStore != 'com.android.vending' ||
          p.packageName != 'ru.unagi.mobile.preview') {
        return;
      }
      final info = await InAppUpdate.checkForUpdate();
      if (!mounted || ModalRoute.of(context)?.isCurrent != true) return;
      if (info.updateAvailability ==
          UpdateAvailability.developerTriggeredUpdateInProgress) {
        await InAppUpdate.performImmediateUpdate();
      } else if (info.updateAvailability ==
          UpdateAvailability.updateAvailable) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: const Text('Доступно обновление Unagi Rolls'),
            action: SnackBarAction(
              label: 'Подробнее',
              onPressed: () {
                if (mounted) {
                  showModalBottomSheet<void>(
                    context: context,
                    builder: (_) => const SafeArea(child: UpdateTile()),
                  );
                }
              },
            ),
          ),
        );
      }
    } catch (_) {
      /* Offline startup must not block menu navigation. */
    }
  }

  void expand(bool value) {
    if (menu.covers.isEmpty && !value) return;
    if (!value) focus.unfocus();
    if (hasOrder) sheet.animateTo(value ? 1 : 0, curve: Curves.easeOutCubic);
    if (mounted && expanded != value) setState(() => expanded = value);
  }

  double offset(int n) => parent == 0
      ? List.generate(
          n,
          (i) => 54 + featureHeight(i),
        ).fold<double>(0, (a, b) => a + b)
      : sections
            .take(n)
            .fold<double>(
              0,
              (sum, s) => sum + 54 + ((s.items.length + 1) ~/ 2) * rowHeight,
            );
  void centerTab(bool top, int n) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final ctx = keys['$top-$n']?.currentContext;
      if (ctx != null) {
        Scrollable.of(ctx).position.ensureVisible(
          ctx.findRenderObject()!,
          alignment: .5,
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void track() {
    final sc = scrolls[parent];
    if (!sc.hasClients || query.isNotEmpty || scrollingTo != null) return;
    var index = 0;
    while (index + 1 < sections.length && offset(index + 1) <= sc.offset + 16) {
      index++;
    }
    if (sc.position.maxScrollExtent > 0 && sc.position.extentAfter <= 1) {
      index = sections.length - 1;
    }
    if (index != activeSection.value) {
      activeSection.value = index;
      centerTab(false, index);
    }
  }

  void change(int i) {
    focus.unfocus();
    setState(() {
      parent = i;
      activeSection.value = 0;
      scrollingTo = null;
    });
    centerTab(true, i);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        track();
        centerTab(false, activeSection.value);
      }
    });
  }

  Future<void> jump(int i) async {
    expand(true);
    final sc = scrolls[parent];
    if (!sc.hasClients) return;
    scrollingTo = i;
    activeSection.value = i;
    centerTab(false, i);
    await sc.animateTo(
      offset(i).clamp(0, sc.position.maxScrollExtent),
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
    );
    if (mounted && scrollingTo == i) {
      scrollingTo = null;
    }
  }

  bool inBasket = false, checkingOrder = false;
  String? checkedSession;
  String? pendingKey;
  bool hasOrder = tracker.value.isNotEmpty;
  void orderChanged() {
    if (hasOrder != tracker.value.isNotEmpty) {
      draggingOrder = false;
      sheet.value = expanded ? 1 : 0;
      setState(() => hasOrder = tracker.value.isNotEmpty);
    }
    unawaited(checkPending());
  }

  Future<void> checkPending() async {
    final owner = bearer;
    if (owner == null || checkingOrder || inBasket || cart.lines.isEmpty) {
      return;
    }
    checkingOrder = true;
    try {
      if (checkedSession != owner) {
        final me = await api('auth/me');
        if (!mounted || owner != bearer) return;
        pendingKey = "pending.${me['phone']}";
        checkedSession = owner;
      }
      final key = pendingKey!;
      final raw = await vault.read(key: key);
      if (raw == null || !mounted || inBasket || owner != bearer) return;
      final saved = jsonDecode(raw);
      final flow = Checkout((_) async {
        if (await vault.read(key: key) == raw) await vault.delete(key: key);
      }, api)..pending = saved['key'] as String;
      await flow.submit(
        {},
        () async => false,
        onCreated: () async {
          if (!mounted || inBasket || owner != bearer) {
            throw StateError('Session changed');
          }
          await completeCart(saved['cart']);
        },
      );
    } catch (_) {
      // The next tracker refresh retries by key without submitting a new order.
    } finally {
      checkingOrder = false;
    }
  }

  Future<void> completeCart(String snapshot) async {
    if (cart.encode() != snapshot) return;
    cart.lines.clear();
    if (mounted) setState(() {});
    final prefs = await SharedPreferences.getInstance();
    if (cart.lines.isEmpty) {
      await prefs.remove('unagi.pilot.cart.${menu.revision}');
    }
  }

  void save() {
    cart.lines.removeWhere((_, line) => line.count <= 0);
    final value = cart.encode();
    SharedPreferences.getInstance().then(
      (prefs) => prefs.setString('unagi.pilot.cart.${menu.revision}', value),
    );
    setState(() {});
  }

  void add(Dish dish, Picks picks) {
    if (cart.lines.length >= 50 && !cart.lines.containsKey(dish.id)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('В корзине уже 50 разных блюд')),
      );
      return;
    }
    cart.add(dish, picks);
    save();
  }

  Future<void> open(Dish dish) async {
    focus.unfocus();
    setState(() => detail = true);
    final picks = await Navigator.push<Picks>(
      context,
      CupertinoPageRoute(
        builder: (_) => Details(dish, cart.lines[dish.id]?.options),
      ),
    );
    if (!mounted) return;
    setState(() => detail = false);
    if (picks != null) add(dish, picks);
  }

  Future<void> showProfile() async {
    setState(() => detail = true);
    final section = await Navigator.push<Section>(
      context,
      CupertinoPageRoute(builder: (_) => Account(menu: menu)),
    );
    if (!mounted) return;
    setState(() => detail = false);
    unawaited(refreshFeed());
    if (section == null) return;
    final index = departments.indexWhere((d) => d.sections.contains(section));
    if (index < 0) return;
    expand(true);
    pages.jumpToPage(index);
    await WidgetsBinding.instance.endOfFrame;
    if (mounted && parent == index) await jump(sections.indexOf(section));
  }

  Future<void> basket({bool sbp = false}) async {
    focus.unfocus();
    setState(() => detail = true);
    inBasket = true;
    await Navigator.push<void>(
      context,
      CupertinoPageRoute(
        builder: (_) =>
            Receive(cart, sbp: sbp, save: save, onCreated: completeCart),
      ),
    );
    inBasket = false;
    if (!mounted) return;
    unawaited(refreshFeed());
    setState(() => detail = false);
    unawaited(checkPending());
  }

  Widget strip(bool top, List<String> names, int selected) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      controller: top ? parentStrip : childStrip,
      physics: const ClampingScrollPhysics(),
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: [
          for (final (i, name) in names.indexed)
            Semantics(
              button: true,
              selected: selected == i,
              child: GestureDetector(
                key: keys.putIfAbsent('$top-$i', () => GlobalKey()),
                behavior: HitTestBehavior.opaque,
                onTap: () {
                  expand(true);
                  if (top) {
                    pages.animateToPage(
                      i,
                      duration: const Duration(milliseconds: 300),
                      curve: Curves.easeOutCubic,
                    );
                  } else {
                    jump(i);
                  }
                },
                child: Container(
                  height: top ? 40 : 36,
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  child: AnimatedDefaultTextStyle(
                    duration: const Duration(milliseconds: 230),
                    curve: Curves.easeOut,
                    style: TextStyle(
                      fontSize:
                          (top ? 18.0 : 14.0) * (i == selected ? 1.18 : 1),
                      color: selected == i
                          ? (top
                                ? Theme.of(context).colorScheme.primary
                                : Theme.of(context).colorScheme.onSurface)
                          : Theme.of(context).colorScheme.onSurfaceVariant,
                      fontWeight: i == selected
                          ? FontWeight.w700
                          : FontWeight.w400,
                    ),
                    child: Text(name),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget card(Dish d) => Material(
    color: Theme.of(context).colorScheme.surfaceContainerLow,
    clipBehavior: Clip.antiAlias,
    borderRadius: appCorners,
    child: InkWell(
      onTap: () => open(d),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: photo(
              d.photo,
              width:
                  (MediaQuery.sizeOf(context).width *
                          MediaQuery.devicePixelRatioOf(context) /
                          2)
                      .round()
                      .clamp(320, 720),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 9, 10, 0),
            child: SizedBox(
              height:
                  (MediaQuery.textScalerOf(context).scale(16) * 1.13)
                      .ceilToDouble() *
                  2,
              child: Text(
                d.name,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 16, height: 1.13),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 6, 6),
            child: SizedBox(
              height: 48,
              child: Row(
                children: [
                  Expanded(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(
                        price(d.data['priceMinor']),
                        style: TextStyle(
                          color: Theme.of(context).brightness == Brightness.dark
                              ? white
                              : restaurant.color(
                                  'price',
                                  Theme.of(context).colorScheme.onSurface,
                                ),
                          fontSize: 17,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                  if (cart.lines[d.id] case final line?)
                    Quantity(line, save)
                  else
                    IconButton.filled(
                      style: IconButton.styleFrom(
                        backgroundColor: const Color(0xff303034),
                        foregroundColor: white,
                        minimumSize: const Size.square(36),
                        shape: RoundedRectangleBorder(borderRadius: appCorners),
                      ),
                      onPressed: () => d.groups.isEmpty ? add(d, {}) : open(d),
                      tooltip: d.groups.isEmpty ? 'Добавить' : 'Настроить',
                      icon: Icon(
                        d.groups.isEmpty ? Icons.add : Icons.chevron_right,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    ),
  );
  Widget grid(List<Dish> items) => SliverGrid(
    delegate: SliverChildBuilderDelegate(
      (_, i) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: card(items[i]),
      ),
      childCount: items.length,
    ),
    gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
      crossAxisCount: 2,
      crossAxisSpacing: 10,
      mainAxisExtent: rowHeight,
    ),
  );
  Widget department(int i) => CustomScrollView(
    key: PageStorageKey(i),
    controller: scrolls[i],
    physics: const MenuScrollPhysics(),
    slivers: [
      for (final (j, s) in departments[i].sections.indexed) ...[
        SliverToBoxAdapter(
          child: SizedBox(
            height: 54,
            child: Align(
              alignment: Alignment.centerLeft,
              child: Padding(
                padding: const EdgeInsets.only(left: 12),
                child: Text(
                  s.name,
                  style: const TextStyle(fontSize: 23),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
          ),
        ),
        if (i == 0)
          SliverToBoxAdapter(
            child: SizedBox(height: featureHeight(j), child: feature(j, s)),
          )
        else
          grid(s.items),
      ],
      const SliverToBoxAdapter(child: SizedBox(height: 104)),
    ],
  );
  Widget results() {
    final matches = menu.dishes.values
        .where(
          (d) => '${d.name} ${d.description}'.toLowerCase().contains(query),
        )
        .toList();
    if (matches.isEmpty) return const Center(child: Text('Ничего не нашлось'));
    return CustomScrollView(
      key: ValueKey(query),
      physics: const MenuScrollPhysics(),
      keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
      slivers: [
        grid(matches),
        SliverToBoxAdapter(
          child: SizedBox(
            height: 104 + MediaQuery.viewInsetsOf(context).bottom,
          ),
        ),
      ],
    );
  }

  double get orderHeight => hasOrder
      ? 124 + (MediaQuery.textScalerOf(context).scale(14) - 14).clamp(0, 12) * 3
      : 0;
  Widget hero(double top) {
    final slides = menu.covers;
    return Stack(
      fit: StackFit.expand,
      children: [
        PageView.builder(
          controller: heroPages,
          itemCount: slides.length,
          onPageChanged: (i) => setState(() => cover = i),
          itemBuilder: (_, i) {
            final slide = slides[i], dish = menu.dishes[slide['productId']];
            return GestureDetector(
              onTap: dish == null ? null : () => open(dish),
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (i == cover && widget.active && !detail && !expanded)
                    Film(slide['video'], poster: frame(slide['video']))
                  else
                    photo(frame(slide['video']), width: 1080),
                  const DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [
                          Colors.black54,
                          Colors.transparent,
                          Colors.black26,
                        ],
                        stops: [0, .42, 1],
                      ),
                    ),
                  ),
                  Positioned(
                    top: top + 70,
                    left: 24,
                    right: 24,
                    child: Text(
                      slide['title'] ?? '',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        color: white,
                        fontSize: 26,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            );
          },
        ),
        Positioned(
          top: top + 8,
          left: 96,
          right: 96,
          height: 48,
          child: TextButton(
            onPressed: () => choosePoint(context),
            style: TextButton.styleFrom(
              foregroundColor: white,
              padding: const EdgeInsets.symmetric(horizontal: 2),
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const Icon(Icons.near_me, size: 14, color: white),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    restaurant.current == null
                        ? 'Выбрать точку'
                        : branchLabel(restaurant.current!),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      fontSize: 13,
                      height: 1.13,
                      shadows: [Shadow(color: Colors.black, blurRadius: 6)],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        Positioned(
          top: top + 8,
          right: 16,
          child: IconButton.filledTonal(
            tooltip: "Профиль",
            style: IconButton.styleFrom(
              backgroundColor: Colors.black38,
              foregroundColor: white,
            ),
            onPressed: showProfile,
            icon: const Icon(Icons.person_outline),
          ),
        ),
        Positioned(
          top: top + 8,
          left: 6,
          child: RepaintBoundary(
            child: SizedBox(
              width: 88,
              height: 46,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ImageFiltered(
                    imageFilter: ImageFilter.blur(sigmaX: 4, sigmaY: 4),
                    child: Image.asset(
                      'assets/unagi-logo.png',
                      color: white,
                      fit: BoxFit.contain,
                    ),
                  ),
                  Image.asset('assets/unagi-logo.png', fit: BoxFit.contain),
                ],
              ),
            ),
          ),
        ),
        Positioned(
          bottom: cart.lines.isEmpty ? 40 : 102,
          left: 0,
          right: 0,
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (int i = 0; i < slides.length; i++)
                AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  margin: const EdgeInsets.all(4),
                  height: 6,
                  width: cover == i ? 22 : 6,
                  decoration: BoxDecoration(
                    color: cover == i ? white : Colors.white54,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context),
        safe = MediaQuery.viewPaddingOf(context);
    rowHeight = (size.width - 10) / 2 + 114;
    final closed = !expanded && menu.covers.isNotEmpty;
    final foldedHeight = hasOrder ? orderHeight : 146.0;
    final travel = math.max(0.0, size.height - safe.bottom - foldedHeight);
    final orderTravel = travel + orderHeight + safe.top;
    final movable = hasOrder && menu.covers.isNotEmpty && query.isEmpty;
    final coverLayer = menu.covers.isEmpty ? null : hero(safe.top);
    void finishDrag(double velocity) {
      draggingOrder = false;
      expand(
        velocity.abs() > 250
            ? velocity < 0
            : drag.abs() > 24
            ? drag < 0
            : sheet.value >= .5,
      );
    }

    return Scaffold(
      resizeToAvoidBottomInset: false,
      body: Listener(
        onPointerDown: (event) {
          drag = 0;
          allowClose =
              expanded &&
              query.isEmpty &&
              scrolls[parent].hasClients &&
              scrolls[parent].offset <= 0;
        },
        onPointerMove: (event) {
          if (!allowClose || draggingOrder) return;
          if (event.delta.dx.abs() > event.delta.dy.abs() && drag == 0) {
            allowClose = false;
            return;
          }
          drag += event.delta.dy;
          if (drag < -4) allowClose = false;
          if (drag > 70) {
            allowClose = false;
            expand(false);
          }
        },
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onVerticalDragStart: (_) => drag = 0,
          onVerticalDragUpdate: (d) => drag += d.delta.dy,
          onVerticalDragEnd: (d) {
            if (drag < -16 || d.velocity.pixelsPerSecond.dy < -250) {
              expand(true);
            }
          },
          child: AnimatedBuilder(
            animation: sheet,
            child: Column(
              children: [
                GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onVerticalDragStart: (_) => drag = 0,
                  onVerticalDragUpdate: (d) => drag += d.delta.dy,
                  onVerticalDragEnd: (_) {
                    if (drag < -12) expand(true);
                    if (drag > 24 && query.isEmpty) expand(false);
                  },
                  child: Column(
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(14, 10, 14, 4),
                        child: SizedBox(
                          height: 46,
                          child: TextField(
                            focusNode: focus,
                            controller: search,
                            onTap: () => expand(true),
                            onChanged: (s) =>
                                setState(() => query = s.trim().toLowerCase()),
                            decoration: InputDecoration(
                              filled: true,
                              fillColor:
                                  Theme.of(context).brightness ==
                                      Brightness.dark
                                  ? const Color(0xff22252b)
                                  : const Color(0xffeeeeef),
                              hintText: 'Найти любимое блюдо',
                              prefixIcon: const Icon(Icons.search),
                              suffixIcon: query.isEmpty
                                  ? null
                                  : IconButton(
                                      icon: const Icon(Icons.clear),
                                      onPressed: () {
                                        search.clear();
                                        setState(() => query = '');
                                        focus.unfocus();
                                      },
                                    ),
                              contentPadding: EdgeInsets.zero,
                              border: OutlineInputBorder(
                                borderRadius: appCorners,
                                borderSide: BorderSide.none,
                              ),
                            ),
                          ),
                        ),
                      ),
                      if (query.isEmpty) ...[
                        strip(
                          true,
                          departments.map((e) => e.name).toList(),
                          parent,
                        ),
                        ValueListenableBuilder<int>(
                          valueListenable: activeSection,
                          builder: (_, selected, child) => strip(
                            false,
                            sections.map((s) => s.name).toList(),
                            selected,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                Expanded(
                  child: IgnorePointer(
                    ignoring: closed && !hasOrder,
                    child: AnimatedOpacity(
                      opacity: closed && !hasOrder ? 0 : 1,
                      duration: const Duration(milliseconds: 220),
                      child: RepaintBoundary(
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Offstage(
                              offstage: query.isNotEmpty,
                              child: PageView.builder(
                                controller: pages,
                                itemCount: departments.length,
                                onPageChanged: change,
                                itemBuilder: (_, i) => department(i),
                              ),
                            ),
                            if (query.isNotEmpty) results(),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
            builder: (_, menuBody) {
              final progress = menu.covers.isEmpty ? 1.0 : sheet.value;
              final orderTop = travel - orderTravel * progress;
              final panelHeight =
                  orderHeight +
                  safe.top * progress +
                  safe.bottom * (1 - progress);
              final panelBottom = orderTop + panelHeight;
              final edge = hasOrder
                  ? math.max(safe.top, panelBottom)
                  : closed
                  ? travel
                  : safe.top;
              return Stack(
                children: [
                  if (coverLayer != null)
                    Positioned(
                      top: 0,
                      left: 0,
                      right: 0,
                      height: size.height - safe.bottom - foldedHeight + 26,
                      child: coverLayer,
                    ),
                  AnimatedPositioned(
                    key: const ValueKey('menu'),
                    duration: hasOrder
                        ? Duration.zero
                        : const Duration(milliseconds: 290),
                    curve: Curves.easeOutCubic,
                    left: 0,
                    right: 0,
                    top: edge,
                    height: size.height - safe.top,
                    child: Container(
                      decoration: BoxDecoration(
                        color: Theme.of(context).scaffoldBackgroundColor,
                        borderRadius: BorderRadius.vertical(
                          top: closed && !hasOrder ? appCorner : Radius.zero,
                        ),
                      ),
                      child: menuBody,
                    ),
                  ),
                  if (hasOrder && progress < 1)
                    Positioned(
                      left: 0,
                      right: 0,
                      top: orderTop + appCorner.y * (1 - progress),
                      height: panelHeight - appCorner.y * (1 - progress),
                      child: ColoredBox(
                        color: Theme.of(context).scaffoldBackgroundColor,
                      ),
                    ),
                  if (hasOrder && (progress < 1 || draggingOrder))
                    Positioned(
                      top: orderTop,
                      left: 0,
                      right: 0,
                      height: panelHeight,
                      child: GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onVerticalDragStart: !movable
                            ? null
                            : (_) {
                                allowClose = false;
                                draggingOrder = true;
                                drag = 0;
                                sheet.stop();
                              },
                        onVerticalDragUpdate: !movable
                            ? null
                            : (d) {
                                drag += d.delta.dy;
                                if (orderTravel > 0) {
                                  sheet.value -= d.delta.dy / orderTravel;
                                }
                              },
                        onVerticalDragEnd: !movable
                            ? null
                            : (d) => finishDrag(d.primaryVelocity ?? 0),
                        onVerticalDragCancel: !movable
                            ? null
                            : () {
                                if (draggingOrder) {
                                  draggingOrder = false;
                                  expand(expanded);
                                }
                              },
                        child: TrackingBar(progress: progress),
                      ),
                    ),
                  if (hasOrder ? panelBottom < safe.top : !closed)
                    Positioned(
                      top: hasOrder ? panelBottom : 0,
                      left: 0,
                      right: 0,
                      height: hasOrder ? safe.top - panelBottom : safe.top,
                      child: ColoredBox(
                        color: Theme.of(context).scaffoldBackgroundColor,
                      ),
                    ),
                  if (cart.lines.isNotEmpty &&
                      MediaQuery.viewInsetsOf(context).bottom == 0)
                    AnimatedPositioned(
                      duration: hasOrder
                          ? Duration.zero
                          : const Duration(milliseconds: 290),
                      curve: Curves.easeOutCubic,
                      bottom:
                          safe.bottom +
                          (hasOrder
                              ? 12 + (foldedHeight - 2) * (1 - progress)
                              : closed
                              ? 156
                              : 12),
                      left: 16,
                      right: 16,
                      child: Center(
                        child: SwipeBasket(
                          cart: cart,
                          minutes: feed.eta(restaurant.current?['id']),
                          onOpen: basket,
                          onSbp: () => basket(sbp: true),
                        ),
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}
