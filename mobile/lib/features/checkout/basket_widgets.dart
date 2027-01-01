import 'package:material_ui/material_ui.dart';

class LiftIcon extends CustomPainter {
  const LiftIcon(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 32, size.height / 32);
    final pen = Paint()
      ..color = color
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..strokeWidth = 1.8
      ..style = PaintingStyle.stroke;
    canvas.drawPath(
      Path()
        ..moveTo(2, 30)
        ..lineTo(13, 30)
        ..lineTo(13, 24)
        ..lineTo(24, 24)
        ..lineTo(24, 18)
        ..lineTo(30, 18),
      pen,
    );
    canvas.drawCircle(const Offset(16, 4), 2.65, Paint()..color = color);
    canvas.drawPath(
      Path()
        ..moveTo(13, 9)
        ..lineTo(10, 17)
        ..lineTo(7, 22)
        ..lineTo(3, 26)
        ..moveTo(10, 17)
        ..lineTo(18, 16)
        ..lineTo(19, 21)
        ..moveTo(5, 15)
        ..lineTo(7, 10)
        ..lineTo(13, 9)
        ..lineTo(17, 12)
        ..lineTo(24, 6),
      pen..strokeWidth = 2.7,
    );
    pen.strokeWidth = 1.6;
    canvas.drawPath(
      Path()
        ..moveTo(23, 9)
        ..cubicTo(23, 4, 27, 4, 27, 9),
      pen,
    );
    canvas.drawRRect(
      RRect.fromLTRBR(21.5, 9, 29, 15, const Radius.circular(1.2)),
      Paint()..color = color,
    );
  }

  @override
  bool shouldRepaint(LiftIcon old) => color != old.color;
}

class BasketBody extends StatelessWidget {
  const BasketBody({super.key, required this.child, required this.padding});
  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      SingleChildScrollView(padding: padding, child: child),
      Positioned(
        top: 8,
        left: 12,
        child: Material(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          shape: const CircleBorder(),
          elevation: 2,
          clipBehavior: Clip.antiAlias,
          child: const BackButton(),
        ),
      ),
    ],
  );
}
