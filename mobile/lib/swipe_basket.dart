part of 'main.dart';

class SwipeBasket extends StatefulWidget {
  const SwipeBasket({
    super.key,
    required this.cart,
    required this.minutes,
    required this.onOpen,
    required this.onSbp,
  });
  final Basket cart;
  final int? minutes;
  final VoidCallback onOpen, onSbp;
  @override
  State<SwipeBasket> createState() => _SwipeBasketState();
}

class _SwipeBasketState extends State<SwipeBasket>
    with SingleTickerProviderStateMixin {
  late final motion = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );
  Timer? timer;
  double distance = 0, start = 0;
  bool held = false;
  @override
  void initState() {
    super.initState();
    timer = Timer.periodic(const Duration(seconds: 4), (_) {
      if (!held &&
          !MediaQuery.disableAnimationsOf(context) &&
          ModalRoute.of(context)?.isCurrent == true) {
        motion.forward(from: 0);
      }
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    motion.dispose();
    super.dispose();
  }

  void finish(bool pay) {
    setState(() {
      held = false;
      distance = 0;
    });
    if (pay) widget.onSbp();
  }

  @override
  Widget build(BuildContext context) {
    final lines = widget.cart.lines.values.toList().reversed.take(3).toList();
    final time = widget.minutes;
    return SizedBox(
      height: 64,
      width: 350,
      child: Stack(
        clipBehavior: Clip.none,
        fit: StackFit.expand,
        children: [
          DecoratedBox(
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(34),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x59bd4200),
                  blurRadius: 18,
                  offset: Offset(0, 6),
                ),
              ],
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(34),
              child: BackdropFilter(
                filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
                child: Container(
                  foregroundDecoration: const BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        Color(0x99fff2cc),
                        Color(0x00ffcf80),
                        Color(0x00ffcf80),
                        Color(0x66ffcf80),
                      ],
                      stops: [0, .18, .86, 1],
                    ),
                  ),
                  padding: const EdgeInsets.all(5),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(34),
                    border: Border.all(color: const Color(0xbfffdfad)),
                    gradient: const LinearGradient(
                      begin: Alignment(-1, -.65),
                      end: Alignment(1, .65),
                      colors: [
                        Color(0xeaff970e),
                        Color(0xeaff6a00),
                        Color(0xf5ae3600),
                        Color(0xebff6300),
                        Color(0xeaffab28),
                      ],
                      stops: [0, .19, .5, .82, 1],
                    ),
                  ),
                  child: LayoutBuilder(
                    builder: (_, bounds) {
                      final knob = math.min(88.0, bounds.maxWidth * .28);
                      final travel = bounds.maxWidth - knob;
                      return Stack(
                        alignment: Alignment.center,
                        children: [
                          Positioned.fill(
                            left: knob,
                            child: IgnorePointer(
                              ignoring: held,
                              child: Semantics(
                                button: true,
                                label: 'Корзина',
                                child: GestureDetector(
                                  behavior: HitTestBehavior.opaque,
                                  onTap: widget.onOpen,
                                  child: AnimatedOpacity(
                                    opacity: held ? 0 : 1,
                                    duration: const Duration(milliseconds: 115),
                                    child: Row(
                                      children: [
                                        Expanded(
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 6,
                                            ),
                                            child: FittedBox(
                                              fit: BoxFit.scaleDown,
                                              child: Column(
                                                children: [
                                                  if (time != null)
                                                    Row(
                                                      children: [
                                                        const Icon(
                                                          Icons.schedule,
                                                          size: 14,
                                                          color: white,
                                                        ),
                                                        Text(
                                                          ' ≈ $time мин',
                                                          style:
                                                              const TextStyle(
                                                                color: Colors
                                                                    .white70,
                                                                fontSize: 13,
                                                              ),
                                                        ),
                                                      ],
                                                    ),
                                                  Text(
                                                    price(widget.cart.total),
                                                    style: const TextStyle(
                                                      fontSize: 21,
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      color: white,
                                                    ),
                                                  ),
                                                ],
                                              ),
                                            ),
                                          ),
                                        ),
                                        SizedBox(
                                          width: knob,
                                          height: 48,
                                          child: Stack(
                                            alignment: Alignment.centerRight,
                                            children: [
                                              for (final (n, line)
                                                  in lines.indexed)
                                                Positioned(
                                                  right: n * (knob - 44) / 2,
                                                  child: Container(
                                                    width: 44,
                                                    height: 44,
                                                    padding:
                                                        const EdgeInsets.all(
                                                          1.3,
                                                        ),
                                                    decoration:
                                                        const BoxDecoration(
                                                          shape:
                                                              BoxShape.circle,
                                                          color: Color(
                                                            0xbbe3f4ff,
                                                          ),
                                                        ),
                                                    child: ClipOval(
                                                      child: photo(
                                                        line.dish.photo,
                                                        width: 160,
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                          if (held)
                            Positioned(
                              left: knob + 6,
                              right: 8,
                              child: const FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Text(
                                  'Тяни для оплаты  →',
                                  style: TextStyle(
                                    color: white,
                                    fontSize: 17,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ),
                          AnimatedPositioned(
                            duration: held
                                ? Duration.zero
                                : const Duration(milliseconds: 230),
                            curve: Curves.easeOutCubic,
                            left: distance,
                            width: knob,
                            top: 0,
                            bottom: 0,
                            child: AnimatedBuilder(
                              animation: motion,
                              builder: (_, child) => Transform.translate(
                                offset: Offset(
                                  held
                                      ? 0
                                      : 4 *
                                            (1 -
                                                math.cos(
                                                  motion.value * 4 * math.pi,
                                                )),
                                  0,
                                ),
                                child: child,
                              ),
                              child: Semantics(
                                label: 'Оплата через СБП',
                                button: true,
                                onTap: widget.onSbp,
                                child: GestureDetector(
                                  key: const ValueKey('sbp-thumb'),
                                  behavior: HitTestBehavior.opaque,
                                  excludeFromSemantics: true,
                                  onHorizontalDragDown: (d) {
                                    motion.reset();
                                    setState(() {
                                      start = d.globalPosition.dx;
                                      held = true;
                                    });
                                  },
                                  onHorizontalDragUpdate: (d) => setState(
                                    () =>
                                        distance = (d.globalPosition.dx - start)
                                            .clamp(0, travel)
                                            .toDouble(),
                                  ),
                                  onHorizontalDragEnd: (_) =>
                                      finish(held && distance >= travel * .85),
                                  onHorizontalDragCancel: () => finish(false),
                                  child: Container(
                                    decoration: BoxDecoration(
                                      gradient: const LinearGradient(
                                        begin: Alignment.topLeft,
                                        end: Alignment.bottomRight,
                                        colors: [
                                          Color(0x88ebfaff),
                                          Color(0x245d7ba3),
                                          Color(0x467c79db),
                                          Color(0x70d1f6ff),
                                        ],
                                      ),
                                      borderRadius: BorderRadius.circular(28),
                                      border: Border.all(color: Colors.white54),
                                    ),
                                    alignment: Alignment.center,
                                    child: const FittedBox(
                                      child: Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          CustomPaint(
                                            size: Size(19, 24),
                                            painter: _SbpMark(),
                                          ),
                                          SizedBox(width: 4),
                                          Text(
                                            'СБП',
                                            style: TextStyle(
                                              color: white,
                                              fontWeight: FontWeight.bold,
                                              fontSize: 13,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ),
            ),
          ),
          const Positioned(
            top: -46,
            left: 0,
            right: 0,
            height: 55,
            child: IgnorePointer(
              child: RepaintBoundary(child: CustomPaint(painter: _SnowCap())),
            ),
          ),
          const Positioned(
            top: -46,
            right: 25,
            width: 46,
            height: 48,
            child: IgnorePointer(child: _TwinklingTree()),
          ),
        ],
      ),
    );
  }
}

class _SbpMark extends CustomPainter {
  const _SbpMark();
  @override
  void paint(Canvas canvas, Size size) {
    void triangle(int color, Offset a, Offset b, Offset c) => canvas.drawPath(
      Path()..addPolygon([a, b, c], true),
      Paint()..color = Color(color),
    );
    const a = Offset(1, 5),
        b = Offset(1, 19),
        c = Offset(7, 9),
        d = Offset(7, 15),
        e = Offset(7, 1),
        f = Offset(7, 23),
        g = Offset(14, 5),
        h = Offset(14, 19),
        j = Offset(19, 12);
    triangle(0xff5b9cff, a, b, c);
    triangle(0xffa758d8, b, c, d);
    triangle(0xfff04b52, e, c, g);
    triangle(0xffffb320, c, g, j);
    triangle(0xff92cc36, c, d, j);
    triangle(0xff00af76, d, h, j);
    triangle(0xff24d3ce, d, f, h);
  }

  @override
  bool shouldRepaint(_SbpMark old) => false;
}
