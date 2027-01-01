import 'package:material_ui/material_ui.dart';
import '../../catalog.dart';
import '../../shared/app_style.dart';
import 'dart:math' as math;
import 'package:barcode_widget/barcode_widget.dart' show BarcodeWidget, Barcode;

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
