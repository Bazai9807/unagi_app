import 'dart:convert';
import 'dart:io';

typedef Json = Map<String, dynamic>;
typedef Pick = (int, int);
typedef Picks = Map<Pick, int>;
String price(int n) =>
    '${n ~/ 100}${n % 100 == 0 ? '' : ',${(n % 100).toString().padLeft(2, '0')}'} ₽';
const host = 'newapp.unagirolls.com';
Future<Json> getApi(String endpoint, [Map<String, String>? params]) async {
  final http = HttpClient()..connectionTimeout = const Duration(seconds: 10);
  try {
    final request = await http.getUrl(
      Uri.https(host, '/api/public/unagi/$endpoint', params),
    );
    request.followRedirects = false;
    final response = await request.close().timeout(const Duration(seconds: 15));
    final body = await utf8.decoder
        .bind(response)
        .join()
        .timeout(const Duration(seconds: 15));
    if (response.statusCode != 200) {
      throw HttpException('HTTP ${response.statusCode}');
    }
    return jsonDecode(body) as Json;
  } finally {
    http.close(force: true);
  }
}

class Dish {
  Dish(this.data);
  final Json data;
  String get id => data['id'];
  String get name => data['name'];
  String get photo => data['image'] ?? '';
  String get video => data['video'] ?? '';
  String get description => [
    data['description'],
    data['ingredients'],
  ].whereType<String>().where((s) => s.trim().isNotEmpty).toSet().join('\n');
  List get groups => data['modifierGroups'] ?? [];
  Picks defaults() {
    final result = <Pick, int>{};
    for (final (g, group) in groups.indexed) {
      final List items = group['items'];
      for (final (i, item) in items.indexed) {
        final rules = item['restrictions'] ?? {};
        int n = rules['defaultQuantity'] ?? 0;
        if (n == 0) n = rules['minQuantity'] ?? 0;
        if (n > 0 && item['isHidden'] != true) result[(g, i)] = n;
      }
    }
    return result;
  }

  int? cost(Picks picks, {bool preview = false}) {
    final base = data['priceMinor'];
    if (base is! int || base < 0) return null;
    int sum = base, seen = 0;
    for (final (g, group) in groups.indexed) {
      final rules = group['restrictions'];
      if (rules == null ||
          rules['maxQuantity'] is! int ||
          rules['minQuantity'] is! int ||
          (rules['freeQuantity'] ?? 0) != 0) {
        return null;
      }
      int count = 0;
      final List items = group['items'];
      if (items.isEmpty) return null;
      for (final (i, item) in items.indexed) {
        final limits = item['restrictions'] ?? {};
        final n = picks[(g, i)] ?? 0;
        final max = limits['maxQuantity'] ?? 0;
        if (n < 0 ||
            (!preview && n < (limits['minQuantity'] ?? 0)) ||
            n > (max == 0 ? rules['maxQuantity'] : max)) {
          return null;
        }
        if (n == 0) continue;
        final extra = item['priceMinor'];
        if (item['isHidden'] == true || extra is! int || extra < 0) return null;
        seen++;
        count += n;
        final int paid = n - (limits['freeQuantity'] as int? ?? 0);
        if (paid > 0) sum += paid * extra;
      }
      if (count > rules['maxQuantity'] ||
          (!preview && count < rules['minQuantity'])) {
        return null;
      }
    }
    return seen == picks.length ? sum : null;
  }
}

class Section {
  Section(this.name, this.items);
  final String name;
  final List<Dish> items;
}

class Department {
  Department(this.name, this.sections);
  final String name;
  final List<Section> sections;
}

class Catalog {
  Catalog(Json raw) : revision = raw['revision'] {
    if (raw['source'] != 'iiko') throw const FormatException();
    for (final data in raw['products']) {
      final dish = Dish(data);
      dishes[dish.id] = dish;
    }
    String normal(String name) =>
        name.toLowerCase().replaceFirst(RegExp(r'^[-\s]+'), '').trim();
    final photos = <String, String>{};
    for (final d in dishes.values.where((d) => d.photo.isNotEmpty)) {
      if (d.data['productId'] != null) photos[d.data['productId']] = d.photo;
      photos.putIfAbsent(normal(d.name), () => d.photo);
    }
    for (final d in dishes.values) {
      for (final g in d.groups) {
        for (final m in g['items']) {
          if (m['image'] == null) {
            final photo = photos[m['id']] ?? photos[normal(m['name'] ?? '')];
            if (photo != null) m['image'] = photo;
          }
        }
      }
    }
    final sections = <String, Section>{};
    for (final c in raw['categories']) {
      final items = dishes.values
          .where((d) => d.data['category'] == c[0])
          .toList();
      if (items.isNotEmpty) sections[c[0]] = Section(c[1], items);
    }
    final used = <String>{};
    for (final parent in raw['parents'] ?? []) {
      final ids = List<String>.from(parent['categoryIds']);
      final children = sections.entries
          .where((e) => ids.contains(e.key))
          .map((e) => e.value)
          .toList();
      if (children.isNotEmpty) {
        departments.add(Department(parent['name'], children));
      }
      used.addAll(ids);
    }
    final rest = sections.entries
        .where((e) => !used.contains(e.key))
        .map((e) => e.value)
        .toList();
    if (departments.isEmpty && rest.isNotEmpty) {
      departments.add(Department('Меню', rest));
    }
    if (departments.isEmpty) throw const FormatException();
    covers.addAll(List<Json>.from(raw['coverVideos'] ?? []));
    if (covers.isEmpty && raw['coverVideo'] != null) {
      covers.add({'video': raw['coverVideo']});
    }
    if (covers.isEmpty && raw['coverConfigured'] != true) {
      for (final d in dishes.values.where((d) => d.video.isNotEmpty)) {
        covers.add({'title': d.name, 'video': d.video, 'productId': d.id});
      }
    }
  }
  final int revision;
  final dishes = <String, Dish>{};
  final departments = <Department>[];
  final covers = <Json>[];
}

class Line {
  Line(this.dish, this.count, this.options);
  final Dish dish;
  int count;
  final Picks options;
  int get total => dish.cost(options)! * count;
  List<dynamic> encode() => [
    dish.id,
    count,
    if (dish.groups.isNotEmpty)
      [
        for (final e in options.entries) [e.key.$1, e.key.$2, e.value],
      ],
  ];
}

class Basket {
  Basket(this.menu);
  final Catalog menu;
  final lines = <String, Line>{};
  int get total => lines.values.fold(0, (n, l) => n + l.total);
  void add(Dish dish, Picks picks) {
    final old = lines[dish.id];
    if (dish.cost(picks) == null || old == null && lines.length >= 50) {
      throw StateError('Недоступная позиция');
    }
    lines[dish.id] = Line(
      dish,
      old == null
          ? 1
          : dish.groups.isNotEmpty
          ? old.count
          : (old.count + 1).clamp(1, 30),
      Map.of(picks),
    );
  }

  String encode() => jsonEncode(lines.values.map((l) => l.encode()).toList());
  void restore(String text) {
    final restored = <String, Line>{};
    for (final row in jsonDecode(text)) {
      final d = menu.dishes[row[0]];
      if (d == null || row[1] < 1 || row[1] > 30) continue;
      final picks = <Pick, int>{
        if (row.length == 3)
          for (final p in row[2]) (p[0], p[1]): p[2],
      };
      if (d.cost(picks) != null) restored[d.id] = Line(d, row[1], picks);
    }
    lines.addAll(restored);
  }

  Future<Json> delivery(String address) => getApi('catalog-quote/unagi-1', {
    'revision': menu.revision.toString(),
    'items': encode(),
    'addressId': address,
  });
  Future<int> quote() async {
    final data = await getApi('catalog-quote/unagi-1', {
      'revision': menu.revision.toString(),
      'items': encode(),
    });
    return data['subtotalMinor'];
  }
}
