part of 'main.dart';

class Details extends StatefulWidget {
  const Details(this.dish, this.previous, {super.key});
  final Dish dish;
  final Picks? previous;
  @override
  State<Details> createState() => _DetailsState();
}

class _DetailsState extends State<Details> {
  Dish get dish => widget.dish;
  late Picks picks = widget.previous == null
      ? dish.defaults()
      : Map.of(widget.previous!);
  bool expanded = false;
  final panel = DraggableScrollableController();
  @override
  void dispose() {
    panel.dispose();
    super.dispose();
  }

  void adjust(int g, int i, int delta) {
    final next = Picks.of(picks);
    final key = (g, i);
    final quantity = (next[key] ?? 0) + delta;
    if (delta > 0 && dish.groups[g]['restrictions']?['maxQuantity'] == 1) {
      next.removeWhere((k, v) => k.$1 == g);
    }
    if (quantity == 0) {
      next.remove(key);
    } else {
      next[key] = quantity;
    }
    if (dish.cost(next, preview: true) != null) setState(() => picks = next);
  }

  void composition() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (ctx) => ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: math.max(240, MediaQuery.sizeOf(ctx).height - 250),
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 52),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(dish.name, style: Theme.of(ctx).textTheme.headlineSmall),
              if (dish.data['weight'] != null)
                Text(
                  '${dish.data['weight'].round()} г',
                  style: const TextStyle(color: muted),
                ),
              const SizedBox(height: 16),
              Text(
                dish.description.isEmpty
                    ? 'Уточняйте состав в ресторане'
                    : dish.description,
                style: const TextStyle(fontSize: 17, height: 1.45),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget option(int g, int i, Json item) {
    final n = picks[(g, i)] ?? 0;
    final limits = item['restrictions'] ?? {};
    final int min = limits['minQuantity'] ?? 0;
    final canRemove = n > min;
    return AnimatedScale(
      duration: const Duration(milliseconds: 190),
      scale: n > 0 ? 1 : .94,
      child: Material(
        color: n > 0 ? const Color(0x88757575) : const Color(0x40eeeeee),
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => adjust(g, i, 1),
          child: Column(
            children: [
              const SizedBox(height: 10),
              SizedBox(
                height: 56,
                width: 56,
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: item['image'] == null
                      ? const Icon(Icons.restaurant_outlined)
                      : photo(item['image'], width: 170),
                ),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(5),
                  child: Text(
                    item['name'],
                    textAlign: TextAlign.center,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontWeight: FontWeight.w500,
                      height: 1.1,
                    ),
                  ),
                ),
              ),
              Text(
                price(item['priceMinor']),
                style: const TextStyle(fontWeight: FontWeight.bold),
              ),
              SizedBox(
                height: 42,
                child: n == 0
                    ? null
                    : ColoredBox(
                        color: const Color(0x66888888),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                          children: [
                            Expanded(
                              child: IconButton(
                                padding: EdgeInsets.zero,
                                onPressed: canRemove
                                    ? () => adjust(g, i, -1)
                                    : null,
                                icon: const Icon(Icons.remove, size: 18),
                              ),
                            ),
                            Text('$n'),
                            Expanded(
                              child: IconButton(
                                padding: EdgeInsets.zero,
                                onPressed: () => adjust(g, i, 1),
                                icon: const Icon(Icons.add, size: 18),
                              ),
                            ),
                          ],
                        ),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget modifiers(double top) {
    return NotificationListener<DraggableScrollableNotification>(
      onNotification: (note) {
        final next = note.extent > .38;
        if (next != expanded) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) setState(() => expanded = next);
          });
        }
        return false;
      },
      child: DraggableScrollableSheet(
        controller: panel,
        initialChildSize: .22,
        minChildSize: .22,
        maxChildSize: 1,
        snap: true,
        shouldCloseOnMinExtent: false,
        builder: (ctx, controller) => ClipRect(
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
            child: Container(
              decoration: const BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    Colors.transparent,
                    Color(0x99000000),
                    Color(0xaa121212),
                  ],
                  stops: [0, .18, 1],
                ),
              ),
              child: ListView(
                controller: controller,
                padding: EdgeInsets.fromLTRB(
                  10,
                  expanded ? top + 48 : 0,
                  10,
                  130,
                ),
                children: [
                  GestureDetector(
                    onTap: () => panel.animateTo(
                      expanded ? .22 : 1,
                      duration: const Duration(milliseconds: 300),
                      curve: Curves.easeOut,
                    ),
                    child: Icon(
                      expanded ? Icons.expand_more : Icons.expand_less,
                    ),
                  ),
                  for (final (g, group) in dish.groups.indexed) ...[
                    Padding(
                      padding: const EdgeInsets.fromLTRB(6, 6, 6, 4),
                      child: Text(
                        group['name'] ?? '',
                        style: const TextStyle(
                          fontSize: 21,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(6, 0, 6, 8),
                      child: Text(
                        'Выбрано ${picks.entries.where((e) => e.key.$1 == g).fold<int>(0, (n, e) => n + e.value)} · От ${group['restrictions']?['minQuantity'] ?? 0} до ${group['restrictions']?['maxQuantity'] ?? 0}',
                      ),
                    ),
                    GridView.count(
                      shrinkWrap: true,
                      padding: EdgeInsets.zero,
                      physics: const NeverScrollableScrollPhysics(),
                      crossAxisCount: 3,
                      mainAxisSpacing: 2,
                      crossAxisSpacing: 2,
                      childAspectRatio: .59,
                      children: [
                        for (final (i, item)
                            in (group['items'] as List).indexed)
                          if (item['isHidden'] != true &&
                              item['priceMinor'] != null)
                            option(g, i, item),
                      ],
                    ),
                    const SizedBox(height: 16),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final valid = dish.cost(picks);
    final amount =
        valid ?? dish.cost(picks, preview: true) ?? dish.data['priceMinor'];
    final safe = MediaQuery.paddingOf(context);
    final nutrition = dish.data['nutritions'];
    String per(String k) =>
        nutrition?[k] is num ? (nutrition[k] * 100).toStringAsFixed(1) : '—';
    return Theme(
      data: ThemeData.dark().copyWith(
        colorScheme: ColorScheme.dark(
          primary: Theme.of(context).colorScheme.primary,
          onPrimary: Theme.of(context).colorScheme.onPrimary,
        ),
      ),
      child: Scaffold(
        body: GestureDetector(
          onHorizontalDragEnd: (d) {
            if ((d.primaryVelocity ?? 0) > 260) Navigator.maybePop(context);
          },
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (dish.video.isEmpty)
                photo(dish.photo, width: 1080)
              else
                Film(dish.video, silent: false, poster: frame(dish.video)),
              const IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment.topCenter,
                      end: Alignment.bottomCenter,
                      colors: [
                        Colors.black87,
                        Colors.transparent,
                        Colors.black45,
                      ],
                      stops: [0, .38, 1],
                    ),
                  ),
                ),
              ),
              if (dish.groups.isNotEmpty) modifiers(safe.top),
              Positioned(
                top: safe.top + 4,
                left: 42,
                right: 42,
                child: Column(
                  children: [
                    Text(
                      dish.name,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 24,
                        height: 1.12,
                        color: white,
                      ),
                    ),
                    if (!expanded) ...[
                      const SizedBox(height: 8),
                      Text(
                        nutrition == null
                            ? 'КБЖУ не указаны'
                            : 'На 100 г · ${per('energy')} ккал\nБ ${per('proteins')}   Ж ${per('fats')}   У ${per('carbs')}',
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 8),
                      TextButton.icon(
                        style: TextButton.styleFrom(
                          backgroundColor: const Color(0xccdddddd),
                          foregroundColor: Colors.black,
                        ),
                        onPressed: composition,
                        icon: const Icon(Icons.expand_more),
                        label: const Text('Состав'),
                      ),
                    ],
                  ],
                ),
              ),
              Positioned(
                right: 16,
                left: 16,
                bottom: safe.bottom + 12,
                child: Align(
                  alignment: Alignment.centerRight,
                  child: FilledButton.icon(
                    onPressed: valid != null
                        ? () => Navigator.pop(context, picks)
                        : () {
                            if (panel.isAttached) {
                              panel.animateTo(
                                1,
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeOut,
                              );
                            }
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Проверьте обязательные добавки'),
                              ),
                            );
                          },
                    icon: Icon(
                      widget.previous != null && dish.groups.isNotEmpty
                          ? Icons.check
                          : Icons.add,
                    ),
                    label: Text(
                      price(amount),
                      style: const TextStyle(
                        fontSize: 21,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class CartSheet extends StatefulWidget {
  const CartSheet(this.cart, this.save, {super.key});
  final Basket cart;
  final VoidCallback save;
  @override
  State<CartSheet> createState() => _CartSheetState();
}

class _CartSheetState extends State<CartSheet> {
  Basket get cart => widget.cart;
  late Future<int> check = cart.quote();
  void edit(Line line, int delta) {
    line.count += delta;
    if (line.count <= 0) cart.lines.remove(line.dish.id);
    widget.save();
    if (cart.lines.isEmpty) {
      Navigator.pop(context);
      return;
    }
    setState(() => check = cart.quote());
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Корзина',
                  style: Theme.of(context).textTheme.headlineMedium,
                ),
              ),
              TextButton(
                onPressed: () async {
                  if (await confirmAction(
                        context,
                        'Очистить корзину?',
                        'Очистить',
                      ) &&
                      context.mounted) {
                    cart.lines.clear();
                    widget.save();
                    Navigator.pop(context);
                  }
                },
                child: const Text('Очистить'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Flexible(
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final line in cart.lines.values)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(16),
                          child: SizedBox.square(
                            dimension: 72,
                            child: photo(line.dish.photo, width: 200),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                line.dish.name,
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              for (final e in line.options.entries)
                                Text(
                                  '${line.dish.groups[e.key.$1]['items'][e.key.$2]['name']} × ${e.value}',
                                  style: const TextStyle(
                                    color: muted,
                                    fontSize: 12,
                                  ),
                                ),
                              Text(price(line.total)),
                            ],
                          ),
                        ),
                        IconButton(
                          tooltip: 'Уменьшить',
                          onPressed: () => edit(line, -1),
                          icon: Icon(
                            line.count == 1
                                ? Icons.delete_outline
                                : Icons.remove,
                          ),
                        ),
                        Text('${line.count}'),
                        IconButton(
                          tooltip: 'Увеличить',
                          onPressed: line.count == 30
                              ? null
                              : () => edit(line, 1),
                          icon: const Icon(Icons.add),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
          const Divider(),
          Text(
            'Итого   ${price(cart.total)}',
            style: const TextStyle(fontSize: 23, fontWeight: FontWeight.w600),
          ),
          FutureBuilder(
            future: check,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const Text('Проверяем цены…');
              }
              if (snapshot.hasError) {
                return TextButton(
                  onPressed: () => setState(() => check = cart.quote()),
                  child: const Text('Не удалось сверить цены. Повторить'),
                );
              }
              return Text(
                snapshot.data == cart.total
                    ? 'Сумма подтверждена по меню, без доставки.'
                    : 'Меню изменилось. Обновите цены.',
                style: const TextStyle(color: muted),
              );
            },
          ),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: () async {
              final sent = await showModalBottomSheet<bool>(
                context: context,
                isScrollControlled: true,
                useSafeArea: true,
                builder: (_) => Receive(cart),
              );
              if (sent == true) {
                cart.lines.clear();
                widget.save();
                if (context.mounted) Navigator.pop(context);
              }
            },
            child: const Text('Выбрать способ получения'),
          ),
        ],
      ),
    ),
  );
}
