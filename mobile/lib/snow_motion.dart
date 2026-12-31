import 'dart:math' as math;

class SnowGrain {
  SnowGrain(this.x, this.y, this.vx, this.vy, this.radius);
  double x, y, vx, vy;
  final double radius;
  double age = 0;
}

class SnowMotion {
  double x = 46, velocity = 0, roll = 0, lean = 0, drift = 0;
  double _tilt = 0, _leanSpeed = 0, _driftSpeed = 0, _trail = 0;
  final grains = <SnowGrain>[];
  final _random = math.Random(24);

  double surface(double px, double width) {
    final t = (px - 30) / math.max(1, width - 60);
    return 40.5 + 1.6 * math.sin(11 * t - drift * .19) - drift * (2 * t - 1);
  }

  bool advance(double seconds, double input, double width) {
    final end = math.max(46.0, width - 90);
    x = x.clamp(30, end).toDouble();
    var remaining = seconds.clamp(0.0, .05).toDouble();
    while (remaining > 0) {
      final dt = math.min(remaining, 1 / 120);
      remaining -= dt;
      _tilt += (input.clamp(-1, 1) - _tilt) * (1 - math.exp(-dt * 12));
      final slope = _tilt.sign * math.max(0.0, _tilt.abs() - .047);
      final old = x;
      final force = 1600 * slope;
      velocity = (velocity + force * dt) * math.exp(-3.6 * dt);
      velocity = velocity.sign * math.max(0.0, velocity.abs() - 40 * dt);
      x += velocity * dt;
      if (x < 30 || x > end) {
        x = x.clamp(30, end).toDouble();
        if (velocity.abs() > 20) _leanSpeed += velocity * .009;
        if (velocity.abs() > 65) _scatter(velocity.sign, 5);
        velocity = velocity.abs() > 45 ? -velocity * .17 : 0;
      }
      final dx = x - old;
      roll += dx / 11;
      _trail += dx.abs();
      if (_trail > 6) {
        _scatter(-dx.sign, 2);
        _trail = 0;
      }
      final target = (velocity * .00065 + slope * .1).clamp(-.26, .26);
      _leanSpeed += ((target - lean) * 115 - 14 * _leanSpeed) * dt;
      lean += _leanSpeed * dt;
      _driftSpeed +=
          (((slope * 9.5).clamp(-5.0, 5.0) - drift) * 48 - 10 * _driftSpeed) *
          dt;
      drift = (drift + _driftSpeed * dt).clamp(-5.0, 5.0);
      for (final g in grains) {
        g.age += dt;
        g.vx += slope * 360 * dt;
        g.vy += 380 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
      }
      grains.removeWhere(
        (g) => g.age > .48 || g.y > 48 || g.x < 2 || g.x > width - 2,
      );
    }
    return velocity.abs() > .05 ||
        grains.isNotEmpty ||
        _leanSpeed.abs() > .003 ||
        _driftSpeed.abs() > .02 ||
        (_tilt - input).abs() > .002;
  }

  void _scatter(double side, int count) {
    for (int i = 0; i < count && grains.length < 32; i++) {
      grains.add(
        SnowGrain(
          x + side * 7,
          37,
          side * (15 + _random.nextDouble() * 42),
          -32 - _random.nextDouble() * 52,
          .65 + _random.nextDouble() * 1.25,
        ),
      );
    }
  }
}
