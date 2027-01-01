import 'package:material_ui/material_ui.dart';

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
