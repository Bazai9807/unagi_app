import 'dart:math' as math;
import 'status.dart' show states;
import 'package:material_ui/material_ui.dart';
import '../../catalog.dart';
import '../../shared/app_style.dart';

class OrderReceipt extends StatelessWidget {
  const OrderReceipt(this.order, {super.key, this.actions = const []});
  final Json order;
  final List<Widget> actions;
  static const bold = TextStyle(fontSize: 19, fontWeight: FontWeight.w800);
  Widget line(String name, String? amount, {bool total = false}) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 4),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(flex: 3, child: Text(name, style: total ? bold : null)),
        if (amount != null) ...[
          const SizedBox(width: 10),
          Flexible(
            flex: 2,
            fit: FlexFit.tight,
            child: Text(
              amount,
              textAlign: TextAlign.end,
              style: total
                  ? bold
                  : const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ],
    ),
  );

  Widget _divider(bool night) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: LayoutBuilder(
      builder: (_, c) => Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: List.generate(
          (c.maxWidth / 8).floor(),
          (_) => SizedBox(
            width: 4,
            height: 1,
            child: ColoredBox(
              color: night ? const Color(0xff72747c) : const Color(0xffaaa9a5),
            ),
          ),
        ),
      ),
    ),
  );
  @override
  Widget build(BuildContext context) {
    final o = order;
    final night = Theme.of(context).brightness == Brightness.dark;
    final divider = _divider(night);
    final note = TextStyle(
      color: night ? const Color(0xffc7c8ce) : const Color(0xff59595c),
      fontSize: 13,
      height: 1.4,
    );
    final created = DateTime.tryParse(o['created'] ?? '')?.toLocal();
    String pad(int n) => n.toString().padLeft(2, '0');
    final pickup = o['mode'] == 'pickup';
    final branch = o['branch']?.toString().trim() ?? '';
    final address = o['address']?.toString().trim() ?? '';
    final discount = o['discount'];
    final current = const {
      'sending',
      'review',
      'unconfirmed',
      'accepted',
      'preparing',
      'ready',
      'delivering',
      'delivered',
    }.contains(o['status']);
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 8, 4, 12),
      child: PhysicalShape(
        color: night ? const Color(0xff26282f) : white,
        shadowColor: Colors.black38,
        elevation: 3,
        clipper: const _ReceiptEdges(),
        clipBehavior: Clip.antiAlias,
        child: DefaultTextStyle(
          style: TextStyle(
            color: night ? white : const Color(0xff19191b),
            fontSize: 15,
            height: 1.32,
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(18, 23, 18, 22),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (current)
                  Container(
                    margin: const EdgeInsets.only(bottom: 14),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 9,
                    ),
                    decoration: const BoxDecoration(
                      color: orange,
                      borderRadius: appCorners,
                    ),
                    child: const Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(Icons.access_time_rounded, color: white, size: 20),
                        SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            'Текущий заказ',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: white,
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                const Text(
                  'UNAGI',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontWeight: FontWeight.w900,
                    fontSize: 20,
                    letterSpacing: 3,
                  ),
                ),
                if (branch.isNotEmpty)
                  Text(branch, textAlign: TextAlign.center, style: note),
                divider,
                Text('Заказ № ${o['number'] ?? '—'}', style: bold),
                if (created != null)
                  Text(
                    '${pad(created.day)}.${pad(created.month)}.${created.year}  ·  ${pad(created.hour)}:${pad(created.minute)}',
                    style: note,
                  ),
                const SizedBox(height: 8),
                Text(
                  "${pickup ? 'Самовывоз' : 'Доставка'} · ${states[o['status']] ?? 'Статус уточняется'}",
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                if (!pickup && address.isNotEmpty) Text(address, style: note),
                if (current && o['stale'] == true)
                  Text('Статус уточняется', style: note),
                divider,
                for (final l in o['lines'] ?? [])
                  line(
                    "${l['name']} × ${l['quantity']}",
                    l['sum'] is int ? price(l['sum']) : null,
                  ),
                if (!pickup && o['fee'] is int)
                  line('Доставка', price(o['fee'])),
                if (!pickup && discount is int && discount > 0)
                  Text(
                    'Скидка на доставку учтена · ${price(discount)}',
                    style: note,
                  ),
                divider,
                line('ИТОГО', price(o['total']), total: true),
                if ((o['method'] ?? '').toString().trim().isNotEmpty)
                  Text("Оплата · ${o['method']}", style: note),
                ...actions,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ReceiptEdges extends CustomClipper<Path> {
  const _ReceiptEdges();
  @override
  Path getClip(Size size) {
    final count = math.max(1, (size.width / 12).round());
    final step = size.width / count;
    final path = Path();
    for (var i = 0; i < count; i++) {
      path.lineTo((i + .5) * step, 5);
      path.lineTo((i + 1) * step, 0);
    }
    path.lineTo(size.width, size.height);
    for (var i = count; i > 0; i--) {
      path.lineTo((i - .5) * step, size.height - 5);
      path.lineTo((i - 1) * step, size.height);
    }
    return path..close();
  }

  @override
  bool shouldReclip(_ReceiptEdges oldClipper) => false;
}
