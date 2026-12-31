part of 'main.dart';

class _SnowCap extends CustomPainter {
  const _SnowCap();
  @override
  void paint(Canvas c, Size size) {
    final w = size.width;
    final snow = Path()
      ..moveTo(11, 54)
      ..quadraticBezierTo(20, 40, 40, 41)
      ..cubicTo(69, 35, 78, 46, w * .38, 42)
      ..cubicTo(w * .53, 39, w * .56, 46, w * .7, 42)
      ..cubicTo(w * .78, 41, w - 31, 30, w - 11, 54)
      ..quadraticBezierTo(w - 28, 46, w - 47, 49)
      ..cubicTo(w - 69, 52, w * .78, 45, w * .66, 48)
      ..quadraticBezierTo(w * .54, 50, w * .44, 47)
      ..cubicTo(w * .34, 46, 99, 51, 80, 48)
      ..quadraticBezierTo(72, 47, 70, 51)
      ..quadraticBezierTo(67, 56, 64, 50)
      ..cubicTo(61, 46, 28, 47, 11, 54)
      ..close();
    c.drawPath(
      snow,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [white, white, Color(0xffafdbf9)],
        ).createShader(Rect.fromLTWH(0, 39, w, 14)),
    );
    c.translate(46, 0);
    final twig = Paint()
      ..color = const Color(0xff713b25)
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round;
    for (final d in [-1.0, 1.0]) {
      c.drawLine(Offset(7 * d, 34), Offset(18 * d, 26), twig);
      c.drawLine(Offset(15 * d, 28), Offset(15 * d, 24), twig);
    }
    void ball(Offset center, double r) {
      c.drawCircle(
        center,
        r,
        Paint()
          ..shader = const RadialGradient(
            center: Alignment(-.3, -.4),
            radius: .74,
            colors: [white, Color(0xffeffaff), Color(0xff9ec8ea)],
          ).createShader(Rect.fromCircle(center: center, radius: r)),
      );
    }

    ball(const Offset(0, 33), 11);
    ball(const Offset(0, 17), 9);
    final red = Paint()..color = const Color(0xffed3746);
    c.drawRRect(RRect.fromLTRBR(-8, 23, 9, 28, const Radius.circular(3)), red);
    c.drawRRect(RRect.fromLTRBR(-7, 26, -2, 36, const Radius.circular(2)), red);
    c.drawPath(
      Path()
        ..moveTo(-9, 13)
        ..quadraticBezierTo(-8, 3, 2, 4)
        ..lineTo(11, 13)
        ..close(),
      red,
    );
    c.drawRRect(
      RRect.fromLTRBR(-10, 10, 10, 14, const Radius.circular(2)),
      Paint()..color = const Color(0xffff6c62),
    );
    ball(const Offset(-1, 4), 3.7);
    for (final p in const [
      Offset(-2, 17),
      Offset(5, 17),
      Offset(2, 31),
      Offset(2, 37),
    ]) {
      c.drawCircle(p, 1.35, Paint()..color = const Color(0xff1a2945));
    }
    c.drawPath(
      Path()
        ..moveTo(1, 18)
        ..lineTo(9, 20)
        ..lineTo(1, 21)
        ..close(),
      Paint()..color = const Color(0xffff8018),
    );
    c.drawCircle(
      const Offset(-5, 20),
      1.6,
      Paint()..color = const Color(0xffffa69b),
    );
  }

  @override
  bool shouldRepaint(_SnowCap old) => false;
}

class _TwinklingTree extends StatefulWidget {
  const _TwinklingTree();
  @override
  State<_TwinklingTree> createState() => _TwinklingTreeState();
}

class _TwinklingTreeState extends State<_TwinklingTree> {
  final phase = ValueNotifier<double>(0);
  Timer? timer;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    timer?.cancel();
    if (MediaQuery.disableAnimationsOf(context) ||
        !TickerMode.valuesOf(context).enabled ||
        ModalRoute.of(context)?.isCurrent == false) {
      return;
    }
    timer = Timer.periodic(
      const Duration(milliseconds: 40),
      (t) => phase.value = (t.tick % 100) * math.pi / 50,
    );
  }

  @override
  void dispose() {
    timer?.cancel();
    phase.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      RepaintBoundary(child: CustomPaint(painter: _TreePainter(phase)));
}

class _TreePainter extends CustomPainter {
  _TreePainter(this.phase) : super(repaint: phase);
  final ValueNotifier<double> phase;
  @override
  void paint(Canvas c, Size size) {
    c.translate(23, 0);
    for (final (y, r) in const [(42.0, 19.0), (32.0, 15.0), (22.0, 10.0)]) {
      final tier = Path()
        ..moveTo(0, y - 18)
        ..quadraticBezierTo(-r * .5, y - 6, -r, y)
        ..quadraticBezierTo(0, y + 6, r, y)
        ..quadraticBezierTo(r * .5, y - 6, 0, y - 18)
        ..close();
      c.drawPath(
        tier,
        Paint()
          ..shader = const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xff69e9ad), Color(0xff097354), Color(0xff033839)],
          ).createShader(tier.getBounds()),
      );
      c.drawPath(
        Path()
          ..moveTo(-r, y)
          ..quadraticBezierTo(0, y + 6, r, y)
          ..quadraticBezierTo(0, y + 10, -r, y),
        Paint()..color = const Color(0xffd5faff),
      );
      c.drawPath(
        Path()
          ..moveTo(-r * .72, y - 5)
          ..quadraticBezierTo(0, y + 2, r * .65, y - 7),
        Paint()
          ..color = const Color(0xffffdd83)
          ..style = PaintingStyle.stroke
          ..strokeWidth = .85,
      );
    }
    final star = Path();
    for (var i = 0; i < 10; i++) {
      final a = math.pi * (i / 5 - .5), r = i.isEven ? 6 : 2.8;
      if (i == 0) {
        star.moveTo(0, 0);
      } else {
        star.lineTo(r * math.cos(a), 6 + r * math.sin(a));
      }
    }
    c.drawPath(star..close(), Paint()..color = const Color(0xffffda5f));
    const bulbs = [
      Offset(-7, 17),
      Offset(0, 20),
      Offset(6, 15),
      Offset(10, 25),
      Offset(3, 29),
      Offset(-4, 29),
      Offset(-11, 27),
      Offset(-14, 37),
      Offset(-7, 39),
      Offset(0, 40),
      Offset(7, 38),
      Offset(12, 35),
      Offset(0, 6),
    ];
    for (final (i, p) in bulbs.indexed) {
      final light = .5 + .5 * math.sin(phase.value * 2 - i * 1.1);
      final tint = const [
        Color(0xffffcb35),
        Color(0xffff4566),
        Color(0xff65eaff),
        Color(0xffed96ff),
      ][i % 4];
      final radius = 4 + light * 4;
      c.drawCircle(
        p,
        radius,
        Paint()
          ..shader = RadialGradient(
            colors: [tint, tint.withValues(alpha: 0)],
          ).createShader(Rect.fromCircle(center: p, radius: radius)),
      );
      c.drawCircle(
        p,
        1.1 + light * .85,
        Paint()..color = Color.lerp(tint, white, light)!,
      );
    }
  }

  @override
  bool shouldRepaint(_TreePainter old) => old.phase != phase;
}
