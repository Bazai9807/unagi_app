import 'dart:io';
import 'package:unagi_pilot/catalog.dart';

// Read-only smoke test. Never calls a creation, auth or payment endpoint.
Future<void> main() async {
  final catalog = Catalog(await getApi('published-menu/unagi-1'));
  final dish = catalog.dishes.values.firstWhere((d) => d.groups.isEmpty);
  final basket = Basket(catalog)..add(dish, {});
  if (await basket.quote() != basket.total) throw StateError('Quote mismatch');
  final items = catalog.dishes.values.where(
    (d) => d.groups.isNotEmpty && d.cost(d.defaults()) != null,
  );
  if (items.isNotEmpty) {
    final configurable = items.first;
    basket.add(configurable, configurable.defaults());
    if (await basket.quote() != basket.total) {
      throw StateError('Modifier mismatch');
    }
  }
  final config = await getApi('config');
  final addresses = await getApi('addresses/unagi-1');
  stdout.writeln(
    '${catalog.dishes.length} dishes В· ${catalog.departments.length} departments В· ${catalog.covers.length} covers В· ${config['branches'].length} branches В· ${addresses['streets'].length} streets В· ${basket.lines.length} matched prices',
  );
}
