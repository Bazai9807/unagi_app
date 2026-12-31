part of 'main.dart';

class ForYou {
  ForYou(Catalog menu) {
    final groups = menu.departments.expand((p) => p.sections).toList();
    List<Dish> by(String pattern) => groups
        .where((s) => RegExp(pattern, caseSensitive: false).hasMatch(s.name))
        .expand((s) => s.items)
        .toSet()
        .toList();
    for (final s in groups) {
      final name = s.name.toLowerCase();
      if (RegExp('специи|платные наборы|доставки|соусы\$').hasMatch(name)) {
        continue;
      }
      for (final d in s.items) {
        if (RegExp(
          r'^(соус|масло|палочки|имбирь|васаби)| соус\s*$',
          caseSensitive: false,
        ).hasMatch(d.name)) {
          continue;
        }
        items[d.id] = d;
        types[d.id] = RegExp('напит|кофе|чай|лимонад').hasMatch(name)
            ? 1
            : name.contains('закуск')
            ? 2
            : 0;
      }
    }
    void banner(int i, String primary, String fallback) {
      for (final source in [by(primary), by(fallback)]) {
        if (source.isEmpty) continue;
        sections[i].items.add(
          source.where((d) => d.photo.isNotEmpty).firstOrNull ?? source.first,
        );
        break;
      }
    }

    banner(0, 'акци', 'комбо');
    banner(3, 'новин', 'tuberoll');
    final gifts = by('подар');
    sections[2].items.addAll(gifts.isEmpty ? by('exclusive|десерт') : gifts);
    sections[1].items.addAll(by('популяр'));
  }
  final items = <String, Dish>{};
  final types = <String, int>{};
  final department = Department('Для тебя', [
    for (final title in [
      'Акции',
      'Популярное',
      'На подарки',
      'Новинка',
      'Твое любимое',
    ])
      Section(title, []),
  ]);
  List<Section> get sections => department.sections;
  String? session;
  Json times = {};
  final failed = <bool>{};
  int? eta(String? point) =>
      times[point] ??
      (times.values.toSet().length == 1 ? times.values.first : null);
  void reset(String? value) {
    session = value;
    sections.last.items.clear();
    failed.remove(true);
  }

  void update(bool mine, Json? data) {
    if (data == null) {
      failed.add(mine);
      return;
    }
    failed.remove(mine);
    if (!mine) times = data['minutes'] ?? {};
    final slots = [2, 1, 1];
    final selected = <Dish>{};
    for (final id in data[mine ? 'favorites' : 'popular'] ?? []) {
      final dish = items[id];
      if (dish == null || selected.contains(dish)) continue;
      if (mine && slots[types[id]!]-- <= 0) continue;
      selected.add(dish);
      if (selected.length == (mine ? 4 : 12)) break;
    }
    final target = sections[mine ? 4 : 1].items;
    if (mine || selected.isNotEmpty) {
      target
        ..clear()
        ..addAll(selected);
    }
  }
}

extension _Discovery on _StoreState {
  double featureHeight(int i) => i == 0 || i == 3
      ? (MediaQuery.sizeOf(context).width * 1.04).clamp(280, 480).toDouble()
      : rowHeight;
  Widget feature(int i, Section s) {
    if (s.items.isEmpty) {
      if (i == 4 && bearer == null) {
        return Center(
          child: TextButton.icon(
            onPressed: showProfile,
            icon: const Icon(Icons.person_outline),
            label: const Text('Войти для личной подборки'),
          ),
        );
      }
      if ((i == 1 || i == 4) && feed.failed.contains(i == 4)) {
        return Center(
          child: TextButton(
            onPressed: refreshFeed,
            child: const Text('Повторить загрузку'),
          ),
        );
      }
      return Center(
        child: Text(
          i == 4
              ? 'Здесь появятся ваши частые заказы'
              : 'Скоро здесь появятся предложения',
          style: const TextStyle(color: muted),
        ),
      );
    }
    if (i == 0 || i == 3) {
      final d = s.items.first;
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: ClipRRect(
          borderRadius: appCorners,
          child: Stack(
            fit: StackFit.expand,
            children: [
              photo(d.photo, width: 1080),
              DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Colors.transparent,
                      Colors.transparent,
                      i == 0
                          ? const Color(0xf5341242)
                          : const Color(0xf5083540),
                    ],
                    stops: const [0, .28, 1],
                  ),
                ),
              ),
              Positioned(
                left: 22,
                right: 22,
                bottom: 22,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      d.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: white,
                        fontSize: 27,
                        height: 1.1,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 14),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: white,
                        borderRadius: appCorners,
                      ),
                      child: const Text(
                        'Подробнее  ›',
                        style: TextStyle(
                          color: Colors.black,
                          fontWeight: FontWeight.w600,
                          fontSize: 16,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              Material(
                color: Colors.transparent,
                child: InkWell(onTap: () => open(d)),
              ),
            ],
          ),
        ),
      );
    }
    return ListView.separated(
      key: PageStorageKey(s.name),
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      itemCount: s.items.length,
      separatorBuilder: (_, _) => const SizedBox(width: 10),
      itemBuilder: (_, n) =>
          SizedBox(width: rowHeight - 114, child: card(s.items[n])),
    );
  }
}
