import 'package:material_ui/material_ui.dart';
import '../../catalog.dart';
import '../../shared/app_style.dart';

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
