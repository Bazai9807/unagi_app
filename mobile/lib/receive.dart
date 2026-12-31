part of 'main.dart';

class Receive extends StatefulWidget {
  const Receive(
    this.cart, {
    super.key,
    this.load = getApi,
    this.sbp = false,
    this.save,
    this.onCreated,
  });
  final Future<void> Function(String)? onCreated;
  final Future<Json> Function(String) load;
  final Basket cart;
  final bool sbp;
  final VoidCallback? save;
  @override
  State<Receive> createState() => _ReceiveState();
}

class _ReceiveState extends State<Receive> {
  @override
  void initState() {
    super.initState();
    if (bearer != null) unawaited(restorePayment());
    if (widget.sbp) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        showModalBottomSheet<void>(
          context: context,
          useSafeArea: true,
          showDragHandle: true,
          builder: (ctx) => SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Оплата через СБП',
                    style: Theme.of(ctx).textTheme.headlineSmall,
                  ),
                  const SizedBox(height: 12),
                  Text('В корзине на ${price(widget.cart.total)}'),
                  const SizedBox(height: 12),
                  FutureBuilder<Json>(
                    future: config,
                    builder: (_, snap) {
                      if (snap.hasError) {
                        return const Text(
                          'Не удалось проверить доступность СБП',
                        );
                      }
                      if (!snap.hasData) return const LinearProgressIndicator();
                      final point = restaurant.current?['id'];
                      final options = [
                        for (final b in snap.requireData['branches'])
                          if (point == null || point == b['id'])
                            for (final p in b['appPayments'] ?? [])
                              if (p['type'] == 'sbp') p,
                      ];
                      if (options.any((p) => p['available'] == true)) {
                        return const Text(
                          'Выберите способ получения, затем подтвердите сумму и способ оплаты.',
                        );
                      }
                      return Text(
                        options.firstOrNull?['reason'] ??
                            'СБП пока недоступна. Выберите другой способ оплаты при оформлении.',
                      );
                    },
                  ),
                  const SizedBox(height: 20),
                  FilledButton(
                    onPressed: () {
                      Navigator.pop(ctx);
                      show('Способ получения');
                    },
                    child: const Text('Перейти к оформлению'),
                  ),
                ],
              ),
            ),
          ),
        );
      });
    }
  }

  bool? pickup, lift;
  int? liftPrice;
  int get liftFee => pickup == false && lift == true ? liftPrice ?? 0 : 0;
  String get liftLabel => lift == null
      ? 'Не выбрано'
      : lift!
      ? 'Нужен подъём'
      : 'Без подъёма';

  Widget liftChoice() => panel(
    Row(
      key: anchors.putIfAbsent('Подъём', () => GlobalKey()),
      children: [
        CustomPaint(
          key: const ValueKey('lift-icon'),
          size: const Size.square(30),
          painter: _LiftIcon(Theme.of(context).colorScheme.onSurface),
        ),
        const SizedBox(width: 9),
        Expanded(
          child: DropdownButtonHideUnderline(
            child: DropdownButton<int>(
              isExpanded: true,
              hint: const Text('Подъём'),
              value: lift == null
                  ? null
                  : lift!
                  ? 1
                  : 2,
              items: [
                const DropdownMenuItem(value: 0, child: Text('Не выбрано')),
                DropdownMenuItem(
                  value: 1,
                  enabled: liftPrice != null,
                  child: Text(
                    liftPrice == null
                        ? 'Нужен подъём · нет цены'
                        : 'Нужен подъём · ${price(liftPrice!)}',
                  ),
                ),
                const DropdownMenuItem(value: 2, child: Text('Без подъёма')),
              ],
              onChanged: (v) => setState(() {
                lift = v == null || v == 0 ? null : v == 1;
                notice = '';
                section = '';
              }),
            ),
          ),
        ),
      ],
    ),
  );
  List? street, house;
  Future<Json>? addresses;
  Future<Json>? delivery;
  late final Future<Json> config = widget.load('config').then((cfg) {
    if (mounted && cfg['liftPriceMinor'] is int) {
      setState(() => liftPrice = cfg['liftPriceMinor']);
    }
    if (mounted && branch != null) {
      final matches = (cfg['branches'] as List).where(
        (b) => b['id'] == branch && available(b, 'pickup'),
      );
      setState(() {
        if (matches.isEmpty) {
          branch = null;
        } else {
          location = matches.first['address'];
        }
      });
    }
    return cfg;
  });
  String? branch = restaurant.pickup;
  String flat = '', comment = '', notice = '';
  int cutlery = 1;
  bool working = false, pending = false;
  Timer? retry;
  @override
  void dispose() {
    retry?.cancel();
    super.dispose();
  }

  Json? bank;
  Future<void> restorePayment() async {
    final owner = bearer;
    try {
      final me = await api('auth/me');
      final saved = await vault.read(key: "pending.${me['phone']}");
      if (mounted && owner == bearer && saved != null && !working) {
        pending = true;
        await checkout();
      }
    } catch (_) {
      // Checkout also checks the stored key before sending any order.
    }
  }

  Future<void> openBank() async {
    final link = bank?['paymentUrl'];
    if (link == null) return;
    try {
      if (await launchUrl(
        Uri.parse(link),
        mode: LaunchMode.externalApplication,
      )) {
        return;
      }
    } catch (_) {}
    if (mounted) {
      setState(() => notice = 'Не удалось открыть ссылку. Повторите попытку.');
    }
  }

  Future<void> checkout({bool cancel = false}) async {
    if (working) return;
    retry?.cancel();
    final rechecking = pending;
    FocusScope.of(context).unfocus();
    setState(() {
      working = true;
      notice = '';
    });
    try {
      await tracker.ready;
      if (!mounted) return;
      if (bearer == null) {
        await profile(context);
        if (bearer == null || !mounted) return;
      }
      final me = await api('auth/me');
      final key = 'pending.${me['phone']}';
      final old = await vault.read(key: key);
      final snapshot = widget.cart.encode();
      final saved = old == null ? null : jsonDecode(old);
      pending = saved != null;
      if (rechecking && !pending) return;
      final owner = bearer;
      final flow = Checkout(
        (id) async {
          if (id == null) {
            await vault.delete(key: key);
          } else {
            await vault.write(
              key: key,
              value: jsonEncode({'key': id, 'cart': snapshot}),
            );
          }
        },
        (path, body) {
          if (owner != bearer) throw Problem('Войдите снова.');
          if (cancel && path == 'orders/status') body['cancel'] = true;
          return api(path, body);
        },
      )..pending = saved?['key'];
      Json payload = {};
      String summary = '';
      if (!pending) {
        if (pickup == false && lift == null) {
          throw Problem('Выберите, нужен ли подъём.');
        }
        if (pickup == null ||
            (pickup == true ? branch == null : house == null)) {
          throw Problem('Выберите точку или адрес из списка.');
        }
        final quote = pickup == true ? null : await delivery;
        final target = pickup == true
            ? branch
            : quote?['delivery']?['branchId'];
        if (target == null) {
          throw Problem('Не удалось определить точку доставки.');
        }
        final amount = pickup == true
            ? widget.cart.total
            : quote!['totalMinor'] + liftFee;
        final cfg = await config;
        final place = (cfg['branches'] as List).firstWhere(
          (b) => b['id'] == target,
        );
        if (pickup == true && !available(place, 'pickup')) {
          throw Problem('Выберите доступную точку самовывоза.');
        }
        summary = pickup == true
            ? 'Самовывоз · ${place['address']}'
            : '${street![0]}, ${house![0]} ${flat.isEmpty ? '' : 'кв. $flat'}';
        if (pickup == false && lift != null) {
          summary += lift! ? '\nПодъём · ${price(liftFee)}' : '\nБез подъёма';
        }
        if (planned != null) summary += '\nК $time (МСК)';
        payload = {
          if (planned != null) 'scheduledAt': planned!.toIso8601String(),
          'mode': pickup == true ? 'pickup' : 'delivery',
          'methodId': methodId,
          'branchId': target,
          'revision': widget.cart.menu.revision,
          'items': jsonDecode(snapshot),
          'totalMinor': amount,
          'comment': comment.trim(),
          'cutlery': cutlery,
          if (pickup == false && lift != null) 'lift': lift,
          if (pickup == false) ...{'addressId': house![1], 'flat': flat.trim()},
        };
      }
      Json? result;
      try {
        result = await flow.submit(
          payload,
          () async {
            if (!mounted ||
                snapshot != widget.cart.encode() ||
                ModalRoute.of(context)?.isCurrent != true) {
              return false;
            }
            if (methodId != 'unagi-1-cash') {
              return confirmAction(
                context,
                '$summary\n$payment · ${price(payload['totalMinor'])}\nПосле оплаты заказ уйдёт в ресторан.',
                'Перейти к оплате',
              );
            }
            return confirmAction(
              context,
              '$summary\n$payment · ${price(payload['totalMinor'])}\nОтправить реальный заказ в ресторан?',
              'Отправить заказ',
            );
          },
          onCreated: () async {
            await widget.onCreated?.call(saved?['cart'] ?? snapshot);
          },
        );
      } finally {
        pending = flow.pending != null;
      }
      if (result == null) return;
      if (result['status'] == 'awaiting_payment') {
        bank = result;
        if (!rechecking && mounted && owner == bearer) await openBank();
        return;
      }
      bank = null;
      unawaited(tracker.refresh());
      final status = result['status'];
      notice = 'Заказ № ${result['number'] ?? '—'} · ${states[status]}';
      if (!mounted || ['cancelled', 'rejected'].contains(status)) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(notice)));
      Navigator.pop(context);
    } catch (e) {
      notice = message(e);
    } finally {
      if (mounted) setState(() => working = false);
      if (mounted && pending && bearer != null) {
        retry = Timer(const Duration(seconds: 10), () {
          if (mounted &&
              ModalRoute.of(context)?.isCurrent == true &&
              bearer != null) {
            unawaited(checkout());
          }
        });
      }
    }
  }

  Widget autocomplete(
    String title,
    List choices,
    ValueChanged<List?> onChange,
  ) {
    return Suggestions(
      key: ValueKey((title, title == 'Дом' ? (street?[0]) : null)),
      title: title,
      initial: title == 'Дом' ? (house?[0]) : (street?[0]),
      enabled: title != 'Дом' || street != null,
      choices: choices,
      onChange: onChange,
    );
  }

  void quote() {
    delivery = pickup != false || house == null
        ? null
        : widget.cart.delivery(house![1]);
  }

  int flatRevision = 0;
  void clearPreviousFlat() {
    if (house == null) return;
    flat = '';
    flatRevision++;
  }

  Widget deliveryCard(Json data) {
    final offer = data['delivery'];
    final theme = Theme.of(context);
    final heading = theme.textTheme.titleLarge?.copyWith(
      fontWeight: FontWeight.w700,
    );
    return panel(
      inset: const EdgeInsets.all(16),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 4,
            children: [
              Text('Доставка', style: heading),
              Text(price(data['deliveryFeeMinor']), style: heading),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.schedule, size: 20, color: orange),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  "${offer['minutes']} мин",
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            offer['branchName'],
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }

  Basket get cart => widget.cart;
  late Future<int>? prices = cart.lines.isEmpty ? null : cart.quote();
  late final extras = cart.menu.dishes.values
      .where(
        (d) => RegExp(
          r'(^|\s)(соус|имбирь|васаби)(\s|$)|^набор соусов',
          caseSensitive: false,
        ).hasMatch(d.name),
      )
      .toList();
  String section = '', time = '', payment = '', location = '';
  DateTime? planned;
  String? methodId;
  void resetTime() {
    payment = '';
    methodId = null;
    if (planned != null) {
      planned = null;
      time = '';
    }
  }

  int leadMinutes(Json point, Json? quote) => pickup == true
      ? point['pickupMinutes'] ?? 30
      : quote!['delivery']['minutes'];

  Widget receiveClock(Json? quote) => FutureBuilder<Json>(
    future: config,
    builder: (_, snapshot) {
      final target = pickup == true ? branch : quote?['delivery']?['branchId'];
      final point = (snapshot.data?['branches'] as List?)
          ?.where((b) => b['id'] == target)
          .firstOrNull;
      return _ReceiveClock(
        planned: planned,
        minutes: point == null ? null : leadMinutes(point, quote),
        opening: point?['opening'] ?? '00:00',
        closing: point?['closing'] ?? '00:00',
      );
    },
  );

  bool choosingTime = false;
  Future<void> chooseTime(Json? deliveryQuote) async {
    if (choosingTime) return;
    FocusScope.of(context).unfocus();
    final target = pickup == true
        ? branch
        : deliveryQuote?['delivery']?['branchId'];
    if (target == null) {
      show(pickup == true ? 'Точка самовывоза' : 'Адрес');
      setState(
        () => notice = pickup == true
            ? 'Сначала выберите точку самовывоза'
            : 'Сначала выберите адрес и дождитесь расчёта доставки',
      );
      return;
    }
    try {
      choosingTime = true;
      final currentDelivery = delivery;
      final currentMode = pickup;
      final cfg = await config;
      if (!mounted ||
          currentMode != pickup ||
          currentDelivery != delivery ||
          (pickup == true && branch != target)) {
        return;
      }
      final point = (cfg['branches'] as List).firstWhere(
        (b) => b['id'] == target,
      );
      final scheduled = point['modes']?['scheduled'] == true;
      final minutes = leadMinutes(point, deliveryQuote);
      final choice = await showModalBottomSheet<Object>(
        context: context,
        useSafeArea: true,
        isScrollControlled: true,
        showDragHandle: true,
        builder: (_) => _OrderTime(
          scheduled: scheduled,
          minutes: minutes,
          opening: point['opening'] ?? '00:00',
          closing: point['closing'] ?? '00:00',
          initial: planned,
        ),
      );
      if (mounted && choice != null) {
        setState(() {
          planned = choice is DateTime ? choice : null;
          time = choice is DateTime ? _slotLabel(choice) : asap;
          section = '';
          if (widget.sbp && methodId == null) {
            final sbp = (point['appPayments'] as List? ?? [])
                .where(
                  (p) =>
                      p['type'] == 'sbp' &&
                      p['available'] == true &&
                      p['modes'].contains(
                        pickup == true ? 'pickup' : 'delivery',
                      ),
                )
                .firstOrNull;
            if (sbp != null) {
              methodId = sbp['id'];
              payment = sbp['name'];
              section = 'review';
            }
          }
          notice = '';
        });
      }
    } catch (e) {
      if (mounted) setState(() => notice = message(e));
    } finally {
      choosingTime = false;
    }
  }

  final anchors = <String, GlobalKey>{};
  static const asap = 'Как можно скорее';
  void show(String name) {
    FocusScope.of(context).unfocus();
    setState(() {
      section = name;
      notice = '';
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final target = anchors[name]?.currentContext;
      if (mounted && target != null) {
        Scrollable.ensureVisible(
          target,
          duration: const Duration(milliseconds: 250),
        );
      }
    });
  }

  void change(Dish d, int delta, [Picks? picks]) {
    final line = cart.lines[d.id];
    if (line == null && cart.lines.length >= 50) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('В корзине уже 50 разных блюд')),
      );
      return;
    }
    if (line == null || picks != null) {
      cart.add(d, picks ?? d.defaults());
    } else {
      line.count += delta;
      if (line.count <= 0) cart.lines.remove(d.id);
    }
    widget.save?.call();
    if (cart.lines.isEmpty) {
      Navigator.pop(context);
      return;
    }
    setState(() {
      if (section == 'review') section = '';
      notice = '';
      prices = cart.quote();
      quote();
    });
  }

  Future<void> edit(Dish d) async {
    final picks = await Navigator.push<Picks>(
      context,
      CupertinoPageRoute(builder: (_) => Details(d, cart.lines[d.id]?.options)),
    );
    if (mounted && picks != null) change(d, 1, picks);
  }

  Widget stepper(int n, int max, ValueChanged<int> update) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      for (final delta in [-1, 1]) ...[
        if (delta == 1)
          Text('$n', style: const TextStyle(fontWeight: FontWeight.bold)),
        IconButton(
          constraints: const BoxConstraints.tightFor(width: 36, height: 44),
          padding: EdgeInsets.zero,
          onPressed: (delta < 0 ? n > 0 : n < max) ? () => update(delta) : null,
          icon: Icon(delta < 0 ? Icons.remove : Icons.add, size: 20),
        ),
      ],
    ],
  );

  Widget panel(
    Widget child, {
    Key? key,
    EdgeInsets inset = const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
  }) => Padding(
    key: key,
    padding: const EdgeInsets.only(bottom: 10),
    child: Material(
      color: Theme.of(context).colorScheme.surfaceContainerLow,
      borderRadius: appCorners,
      clipBehavior: Clip.antiAlias,
      child: Padding(padding: inset, child: child),
    ),
  );

  Widget extraStrip() {
    final scale = MediaQuery.textScalerOf(context).scale(14);
    return Column(
      key: const ValueKey('extras-section'),
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Padding(
          padding: EdgeInsets.fromLTRB(4, 10, 0, 12),
          child: Text(
            'Соусы и дополнения',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
          ),
        ),
        SizedBox(
          height: 164 + scale * 2.6,
          child: ListView.separated(
            key: const PageStorageKey('cart-extras'),
            scrollDirection: Axis.horizontal,
            itemCount: extras.length,
            separatorBuilder: (_, index) => const SizedBox(width: 8),
            itemBuilder: (_, index) {
              final d = extras[index];
              final line = cart.lines[d.id];
              final cost = d.cost(line?.options ?? d.defaults(), preview: true);
              return SizedBox(
                width: 148,
                child: panel(
                  inset: EdgeInsets.zero,
                  InkWell(
                    onTap: () => edit(d),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Expanded(child: photo(d.photo, width: 320)),
                        Padding(
                          padding: const EdgeInsets.fromLTRB(10, 6, 10, 0),
                          child: SizedBox(
                            height: scale * 2.6,
                            child: Text(
                              d.name,
                              style: const TextStyle(fontSize: 14, height: 1.2),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                        SizedBox(
                          height: 46,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              if (line == null) ...[
                                const SizedBox(width: 10),
                                Expanded(
                                  child: FittedBox(
                                    fit: BoxFit.scaleDown,
                                    alignment: Alignment.centerLeft,
                                    child: Text(
                                      cost == null ? '—' : price(cost),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                  ),
                                ),
                                IconButton(
                                  onPressed: () =>
                                      d.groups.isNotEmpty || d.cost({}) == null
                                      ? edit(d)
                                      : change(d, 1),
                                  icon: const Icon(Icons.add, color: orange),
                                ),
                              ] else
                                stepper(
                                  line.count,
                                  30,
                                  (delta) => change(d, delta),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  Widget row(Line item) {
    final dish = item.dish;
    final info = [
      if (dish.data['weight'] != null) '${dish.data['weight'].round()} г',

      for (final e in item.options.entries)
        if (e.value > 0)
          "${dish.groups[e.key.$1]['items'][e.key.$2]['name']} × ${e.value}",
    ].join(' · ');
    final amount = item.total;
    final controls = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        stepper(item.count, 30, (delta) => change(dish, delta)),
        Flexible(
          child: SizedBox(
            width: 92,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerRight,
              child: Text(
                price(amount),
                style: const TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ),
          ),
        ),
      ],
    );
    final compact =
        MediaQuery.sizeOf(context).width < 360 ||
        MediaQuery.textScalerOf(context).scale(14) > 18;
    return panel(
      inset: const EdgeInsets.all(10),
      Column(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          InkWell(
            onTap: () => edit(dish),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: appCorners,
                  child: SizedBox.square(
                    dimension: compact ? 84 : 96,
                    child: photo(dish.photo, width: 320),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        dish.name,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      if (info.isNotEmpty)
                        Text(
                          info,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (!compact)
                        Align(
                          alignment: Alignment.centerRight,
                          child: controls,
                        ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (compact) controls,
        ],
      ),
    );
  }

  Widget block(
    String label,
    String value,
    Widget content, {
    Widget? trailing,
    VoidCallback? onTap,
  }) => panel(
    Column(
      key: anchors.putIfAbsent(label, () => GlobalKey()),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        InkWell(
          onTap: onTap ?? () => show(section == label ? '' : label),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Row(
              children: [
                Expanded(
                  flex: 3,
                  child: Text(
                    label,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 18,
                    ),
                  ),
                ),
                if (trailing != null)
                  trailing
                else ...[
                  if (value.isNotEmpty)
                    Expanded(
                      flex: 2,
                      child: Text(
                        value,
                        textAlign: TextAlign.end,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  Icon(
                    section == label ? Icons.expand_less : Icons.expand_more,
                    key: ValueKey('arrow-$label'),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (section == label) content,
      ],
    ),
  );

  Widget paymentOptions(Json? quote) {
    final target = pickup == true ? branch : quote?['delivery']?['branchId'];
    if (target == null) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Text(
          pickup == true
              ? 'Сначала выберите точку'
              : 'Сначала выберите адрес доставки',
        ),
      );
    }
    final mode = pickup == true ? 'pickup' : 'delivery';
    return FutureBuilder<Json>(
      future: config,
      builder: (_, snapshot) {
        if (snapshot.hasError) {
          return const Text(
            'Не удалось загрузить способы оплаты. Откройте корзину заново.',
          );
        }
        if (!snapshot.hasData) return const LinearProgressIndicator();
        final points = (snapshot.requireData['branches'] as List).where(
          (p) => p['id'] == target,
        );
        final options = points.isEmpty
            ? const []
            : (points.first['appPayments'] as List? ?? const [])
                  .where((o) => o['modes'].contains(mode))
                  .toList();
        if (options.isEmpty) {
          return const Padding(
            padding: EdgeInsets.only(bottom: 16),
            child: Text('Для этой точки нет способов оплаты в приложении'),
          );
        }
        return Column(
          children: [
            for (final option in options)
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(option['name']),
                subtitle: option['reason'] == null
                    ? null
                    : Text(option['reason']),
                enabled: option['available'] == true,
                trailing: Icon(
                  option['available'] != true
                      ? Icons.lock_outline
                      : methodId == option['id']
                      ? Icons.check_circle
                      : Icons.circle_outlined,
                ),
                onTap: option['available'] != true
                    ? null
                    : () => setState(() {
                        methodId = option['id'];
                        payment = option['name'];
                        section = '';
                        notice = '';
                      }),
              ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !working,
    child: AbsorbPointer(
      absorbing: working,
      child: FutureBuilder<int>(
        future: prices,
        builder: (_, check) => FutureBuilder<Json>(
          future: delivery,
          builder: (_, result) {
            final data = result.connectionState == ConnectionState.done
                ? result.data
                : null;
            final address = [
              if (street != null) street![0],
              if (house != null) house![0],
              if (flat.isNotEmpty) 'кв. $flat',
            ].join(', ');
            final place = pickup == true ? 'Точка самовывоза' : 'Адрес';
            final next = pickup == null
                ? 'Способ получения'
                : (pickup == true
                      ? branch == null || location.isEmpty
                      : data == null)
                ? place
                : pickup == false && lift == null
                ? 'Подъём'
                : time.isEmpty
                ? 'Когда получить'
                : payment.isEmpty
                ? 'Оплата'
                : 'review';
            final review = section == 'review' && next == 'review';
            final title = pending
                ? bank != null
                      ? 'Проверить оплату'
                      : 'Проверить отправленный заказ'
                : review
                ? 'Проверить наличие и сумму'
                : switch (next) {
                    'Способ получения' => 'Выберите способ получения',
                    'Адрес' => 'Укажите адрес',
                    'Подъём' => 'Выберите, нужен ли подъём',
                    'Точка самовывоза' => 'Выберите точку',
                    'Когда получить' => 'Выберите время',
                    'Оплата' => 'Выберите способ оплаты',
                    _ => 'Проверить заказ',
                  };
            return Scaffold(
              body: SafeArea(
                bottom: false,
                child: _BasketBody(
                  padding: const EdgeInsets.fromLTRB(12, 10, 12, 24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const SizedBox(width: 56),
                          const Flexible(
                            child: FittedBox(
                              fit: BoxFit.scaleDown,
                              child: Text(
                                'Корзина ',
                                style: TextStyle(
                                  fontSize: 32,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ),
                          Text(
                            cart.lines.values
                                .fold<int>(0, (n, l) => n + l.count)
                                .toString(),
                            style: const TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      if (!pending) ...[
                        for (final line in cart.lines.values) row(line),
                        if (extras.isNotEmpty) extraStrip(),
                        panel(
                          ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: const Text('Приборы'),
                            trailing: stepper(
                              cutlery,
                              10,
                              (delta) => setState(() => cutlery += delta),
                            ),
                          ),
                        ),
                        panel(
                          Column(
                            key: anchors.putIfAbsent(
                              'Способ получения',
                              () => GlobalKey(),
                            ),
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const Padding(
                                padding: EdgeInsets.symmetric(vertical: 14),
                                child: Text(
                                  'Способ получения',
                                  style: TextStyle(
                                    fontSize: 21,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                              SegmentedButton<bool>(
                                segments: const [
                                  ButtonSegment(
                                    value: false,
                                    label: Text('Доставка'),
                                    icon: Icon(Icons.delivery_dining),
                                  ),
                                  ButtonSegment(
                                    value: true,
                                    label: Text('Самовывоз'),
                                    icon: Icon(Icons.storefront),
                                  ),
                                ],
                                selected: pickup == null ? {} : {pickup!},
                                emptySelectionAllowed: true,
                                onSelectionChanged: (v) => setState(() {
                                  if (v.isEmpty) return;
                                  pickup = v.first;
                                  lift = null;
                                  resetTime();
                                  section = pickup!
                                      ? 'Точка самовывоза'
                                      : 'Адрес';
                                  notice = '';
                                  if (!pickup!) {
                                    addresses ??= widget.load(
                                      'addresses/unagi-1',
                                    );
                                  }
                                  quote();
                                }),
                              ),
                            ],
                          ),
                        ),
                        if (pickup == true)
                          block(
                            place,
                            location,
                            FutureBuilder(
                              key: const ValueKey('config'),
                              future: config,
                              builder: (_, snapshot) {
                                if (snapshot.hasError) {
                                  return const Text(
                                    'Не удалось получить список точек',
                                  );
                                }
                                if (!snapshot.hasData) {
                                  return const LinearProgressIndicator();
                                }
                                return Column(
                                  children: [
                                    for (final b
                                        in snapshot.requireData['branches'])
                                      if (available(b, 'pickup'))
                                        ListTile(
                                          contentPadding: EdgeInsets.zero,
                                          title: Text(b['name']),
                                          subtitle: Text(b['address']),
                                          trailing: Icon(
                                            branch == b['id']
                                                ? Icons.check_circle
                                                : Icons.circle_outlined,
                                          ),
                                          onTap: () {
                                            setState(() {
                                              branch = b['id'];
                                              resetTime();
                                              location = b['address'];
                                              section = '';
                                            });
                                            restaurant.select(b['id']);
                                          },
                                        ),
                                  ],
                                );
                              },
                            ),
                          )
                        else if (pickup == false) ...[
                          Column(
                            key: anchors.putIfAbsent(place, () => GlobalKey()),
                            crossAxisAlignment: CrossAxisAlignment.stretch,

                            children: [
                              FutureBuilder(
                                key: const ValueKey('addresses'),
                                future: addresses,
                                builder: (_, snapshot) {
                                  if (snapshot.hasError) {
                                    return TextButton(
                                      onPressed: () => setState(
                                        () => addresses = widget.load(
                                          'addresses/unagi-1',
                                        ),
                                      ),
                                      child: const Text(
                                        'Повторить загрузку улиц',
                                      ),
                                    );
                                  }
                                  return Column(
                                    children: [
                                      if (!snapshot.hasData)
                                        const LinearProgressIndicator(),
                                      panel(
                                        autocomplete(
                                          'Город и улица',
                                          snapshot.data?['streets'] ?? const [],
                                          (s) => setState(() {
                                            clearPreviousFlat();
                                            street = s;
                                            resetTime();
                                            house = null;
                                            section = 'Адрес';
                                            quote();
                                          }),
                                        ),
                                      ),
                                      panel(
                                        autocomplete(
                                          'Дом',
                                          street?[1] ?? const [],
                                          (h) => setState(() {
                                            clearPreviousFlat();
                                            house = h;
                                            resetTime();
                                            section = 'Адрес';
                                            quote();
                                          }),
                                        ),
                                      ),
                                    ],
                                  );
                                },
                              ),

                              panel(
                                TextFormField(
                                  key: ValueKey(flatRevision),
                                  initialValue: flat,
                                  maxLength: 20,
                                  decoration: const InputDecoration(
                                    counterText: '',
                                    prefixIcon: Icon(Icons.apartment_outlined),
                                    border: InputBorder.none,
                                    labelText: 'Квартира / офис',
                                  ),
                                  onChanged: (v) => flat = v,
                                ),
                              ),
                            ],
                          ),
                          FutureBuilder<Json>(
                            future: config,
                            builder: (_, snap) => liftChoice(),
                          ),
                          if (delivery != null)
                            if (data != null)
                              deliveryCard(data)
                            else if (result.hasError)
                              TextButton(
                                onPressed: () => setState(quote),
                                child: const Text(
                                  'Проверьте зону и минимальную сумму. Повторить расчёт',
                                ),
                              )
                            else
                              const LinearProgressIndicator(),
                        ],
                        if (pickup != null) ...[
                          block(
                            'Когда получить',
                            time,
                            const SizedBox.shrink(),
                            onTap: () => chooseTime(data),
                            trailing: receiveClock(data),
                          ),
                          block('Оплата', payment, paymentOptions(data)),

                          panel(
                            TextFormField(
                              key: const ValueKey('comment'),
                              initialValue: comment,
                              maxLength: 250,
                              minLines: 3,
                              maxLines: 5,
                              textAlignVertical: TextAlignVertical.top,
                              textAlign: TextAlign.start,
                              decoration: const InputDecoration(
                                border: InputBorder.none,
                                contentPadding: EdgeInsets.only(
                                  top: 10,
                                  bottom: 4,
                                ),
                                hintText: 'Комментарий к заказу',
                              ),
                              onChanged: (v) => comment = v,
                            ),
                          ),
                        ],
                        if (review)
                          panel(
                            ListTile(
                              key: anchors.putIfAbsent(
                                'review',
                                () => GlobalKey(),
                              ),
                              contentPadding: EdgeInsets.zero,
                              title: Text(
                                pickup == true ? 'Самовывоз' : 'Доставка',
                              ),
                              subtitle: Text(
                                "${pickup == true ? location : address}${pickup == false && lift != null ? "\n$liftLabel" : ""}\n$time · $payment",
                              ),
                            ),
                          ),
                      ],
                    ],
                  ),
                ),
              ),
              bottomNavigationBar: SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(18, 0, 18, 10),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Divider(),
                      if (!pending && pickup == false && lift == true)
                        Row(
                          children: [
                            const Expanded(child: Text('Подъём × 1')),
                            Text(price(liftFee)),
                          ],
                        ),
                      if (!pending)
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                data == null
                                    ? (lift == true
                                          ? 'Без доставки'
                                          : 'Стоимость блюд')
                                    : 'С доставкой',
                              ),
                            ),
                            Text(
                              price(
                                (data?['totalMinor'] ?? cart.total) + liftFee,
                              ),
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                fontSize: 21,
                              ),
                            ),
                          ],
                        ),
                      if (!pending && check.hasError)
                        TextButton(
                          onPressed: () =>
                              setState(() => prices = cart.quote()),
                          child: const Text(
                            'Не удалось сверить цены. Повторить',
                          ),
                        )
                      else if (check.hasData && check.data != cart.total)
                        const Text('Меню изменилось. Обновите цены.'),
                      if (bank != null) ...[
                        Text(
                          'Ожидаем оплату · ${price(bank!['totalMinor'])}',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        if (bank!['paymentUrl'] != null) ...[
                          FilledButton(
                            onPressed: working ? null : openBank,
                            child: const Text('Вернуться к оплате'),
                          ),
                          TextButton(
                            onPressed: working
                                ? null
                                : () => checkout(cancel: true),
                            child: const Text('Отменить оплату'),
                          ),
                        ],
                      ],
                      if (notice.isNotEmpty) Text(notice),
                      const SizedBox(height: 8),
                      if (working)
                        const LinearProgressIndicator()
                      else
                        FilledButton.icon(
                          onPressed: pending
                              ? checkout
                              : review
                              ? (check.connectionState ==
                                            ConnectionState.done &&
                                        check.data == cart.total
                                    ? checkout
                                    : null)
                              : next == 'Когда получить'
                              ? () => chooseTime(data)
                              : () => show(next),
                          label: Text(title),
                          icon: const Icon(Icons.arrow_forward),
                          iconAlignment: IconAlignment.end,
                        ),
                      if (!pending)
                        Text(
                          methodId != null && methodId != 'unagi-1-cash'
                              ? 'Заказ отправим в ресторан после оплаты'
                              : 'До нажатия «Отправить заказ» заказ не оформлен',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 11),
                        ),
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    ),
  );
}

class _LiftIcon extends CustomPainter {
  const _LiftIcon(this.color);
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
  bool shouldRepaint(_LiftIcon old) => color != old.color;
}

class _BasketBody extends StatelessWidget {
  const _BasketBody({required this.child, required this.padding});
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

const _moscow = Duration(hours: 3);
String _two(int n) => n.toString().padLeft(2, '0');
String _clock(DateTime t) => '${_two(t.hour)}:${_two(t.minute)}';
String _slotLabel(DateTime instant) {
  final t = instant.toUtc().add(_moscow);
  return '${_two(t.day)}.${_two(t.month)} · ${_clock(t)}';
}

bool _isOpen(DateTime t, String a, String b) {
  final h = _clock(t);
  return a.compareTo(b) < 0
      ? h.compareTo(a) >= 0 && h.compareTo(b) < 0
      : h.compareTo(a) >= 0 || h.compareTo(b) < 0;
}

DateTime _firstSlot(DateTime now, int minutes, String opening, String closing) {
  final step = const Duration(minutes: 10).inMicroseconds;
  DateTime roundUp(DateTime t) => DateTime.fromMicrosecondsSinceEpoch(
    ((t.microsecondsSinceEpoch + step - 1) ~/ step) * step,
    isUtc: true,
  );
  final lead = Duration(minutes: minutes);
  final earliest = roundUp(now.add(lead));
  if (!_isOpen(now, opening, closing) || !_isOpen(earliest, opening, closing)) {
    final parts = opening.split(':');
    var start = DateTime.utc(
      now.year,
      now.month,
      now.day,
      int.parse(parts.first),
      int.parse(parts.last),
    );
    if (start.isBefore(now)) start = start.add(const Duration(days: 1));
    return roundUp(start.add(lead));
  }
  return earliest;
}

class _ReceiveClock extends StatefulWidget {
  const _ReceiveClock({
    required this.planned,
    required this.minutes,
    required this.opening,
    required this.closing,
  });
  final DateTime? planned;
  final int? minutes;
  final String opening, closing;
  @override
  State<_ReceiveClock> createState() => _ReceiveClockState();
}

class _ReceiveClockState extends State<_ReceiveClock> {
  Timer? refresh;
  @override
  void initState() {
    super.initState();
    schedule();
  }

  void schedule() {
    final now = DateTime.now();
    refresh = Timer(Duration(seconds: 60 - now.second), () {
      setState(() {});
      schedule();
    });
  }

  @override
  void dispose() {
    refresh?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now().toUtc().add(_moscow);
    final t =
        widget.planned?.toUtc().add(_moscow) ??
        (widget.minutes == null
            ? null
            : _firstSlot(now, widget.minutes!, widget.opening, widget.closing));
    final theme = Theme.of(context);
    Widget cell(String key, int? n) => Container(
      key: ValueKey(key),
      width: 40,
      height: 40,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: theme.colorScheme.outlineVariant),
      ),
      padding: const EdgeInsets.all(4),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(
          n == null ? '––' : _two(n),
          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 21),
        ),
      ),
    );
    return Semantics(
      button: true,
      hint: 'Изменить время получения',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (t != null &&
              (widget.planned != null || !DateUtils.isSameDay(now, t)))
            Text(
              '${_two(t.day)}.${_two(t.month)}',
              style: theme.textTheme.bodySmall,
            ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              cell('receive-hour', t?.hour),
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 4),
                child: Text(
                  ':',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600),
                ),
              ),
              cell('receive-minute', t?.minute),
            ],
          ),
        ],
      ),
    );
  }
}

class _OrderTime extends StatefulWidget {
  final bool scheduled;
  const _OrderTime({
    required this.scheduled,
    required this.minutes,
    required this.opening,
    required this.closing,
    this.initial,
  });
  final int minutes;
  final String opening, closing;
  final DateTime? initial;
  @override
  State<_OrderTime> createState() => _OrderTimeState();
}

class _OrderTimeState extends State<_OrderTime> {
  // Keep Moscow calendar fields independent of the handset's time zone.
  DateTime get now => DateTime.now().toUtc().add(_moscow);
  DateTime get earliest => now.add(Duration(minutes: widget.minutes));
  bool open(DateTime t) => _isOpen(t, widget.opening, widget.closing);
  DateTime firstSlot() =>
      _firstSlot(now, widget.minutes, widget.opening, widget.closing);

  late final first = firstSlot();
  late DateTime value = widget.initial?.add(_moscow) ?? first;
  late final initial = value;

  Future<void> calendar() async {
    final today = now;
    final date = await showDatePicker(
      context: context,
      firstDate: DateTime(today.year, today.month, today.day),
      lastDate: DateTime(today.year + 1, today.month, today.day),
      initialDate: value.isBefore(today) ? today : value,
      helpText: 'Дата получения',
    );
    if (mounted && date != null) {
      setState(
        () => value = DateTime.utc(
          date.year,
          date.month,
          date.day,
          value.hour,
          value.minute,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final error = value.isBefore(earliest)
        ? 'Ближайшее время — ${_slotLabel(firstSlot().subtract(_moscow))}'
        : !open(value)
        ? 'Выберите время работы точки'
        : null;
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Когда получить заказ',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.bolt_outlined),
              title: const Text(_ReceiveState.asap),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.pop(context, _ReceiveState.asap),
            ),
            if (!widget.scheduled)
              const Text('Эта точка не принимает предзаказы.')
            else ...[
              const Divider(),
              const Text('Ко времени'),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.calendar_today_outlined),
                title: Text(
                  MaterialLocalizations.of(context).formatFullDate(value),
                ),
                trailing: const Icon(Icons.expand_more),
                onTap: calendar,
              ),
              SizedBox(
                height: 190,
                child: CupertinoDatePicker(
                  mode: CupertinoDatePickerMode.time,
                  use24hFormat: true,
                  minuteInterval: 10,
                  initialDateTime: initial,
                  onDateTimeChanged: (t) => setState(
                    () => value = DateTime.utc(
                      value.year,
                      value.month,
                      value.day,
                      t.hour,
                      t.minute,
                    ),
                  ),
                ),
              ),
              Text(
                'Время московское · ${widget.opening}–${widget.closing}',
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 10),
              if (error != null)
                Text(
                  error,
                  textAlign: TextAlign.center,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              FilledButton(
                onPressed: error != null
                    ? null
                    : () {
                        if (value.isBefore(earliest)) {
                          setState(() {});
                          return;
                        }
                        Navigator.pop(context, value.subtract(_moscow));
                      },
                child: Text('Выбрать · ${_clock(value)}'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class Suggestions extends StatefulWidget {
  const Suggestions({
    super.key,
    required this.enabled,
    this.initial,
    required this.title,
    required this.choices,
    required this.onChange,
  });
  final String? initial;
  final bool enabled;
  final String title;
  final List choices;
  final ValueChanged<List?> onChange;
  @override
  State<Suggestions> createState() => _SuggestionsState();
}

class _SuggestionsState extends State<Suggestions> {
  late final controller = TextEditingController(text: widget.initial);
  bool typing = false;
  final focus = FocusNode();
  @override
  void initState() {
    super.initState();
    focus.addListener(() {
      if (!focus.hasFocus && typing) setState(() => typing = false);
    });
  }

  @override
  void dispose() {
    focus.dispose();
    controller.dispose();
    super.dispose();
  }

  String normalize(String s) => s.toLowerCase().replaceAll('ё', 'е').trim();

  Widget suggestion(List row, String query, ColorScheme colors) {
    final label = (row[0] as String).trim();
    final start = query.isEmpty ? -1 : normalize(label).indexOf(query);
    final end = start + query.length;
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 14),
      horizontalTitleGap: 14,
      minLeadingWidth: 20,
      minTileHeight: 54,
      leading: Icon(
        widget.title == 'Дом'
            ? Icons.home_outlined
            : Icons.location_on_outlined,
        size: 20,
        color: colors.primary,
      ),
      title: Text.rich(
        TextSpan(
          children: [
            if (start < 0)
              TextSpan(text: label)
            else ...[
              TextSpan(text: label.substring(0, start)),
              TextSpan(
                text: label.substring(start, end),
                style: TextStyle(
                  color: colors.primary,
                  fontWeight: FontWeight.w700,
                ),
              ),
              TextSpan(text: label.substring(end)),
            ],
          ],
        ),
        style: TextStyle(fontSize: 15, height: 1.3, color: colors.onSurface),
      ),
      trailing: Icon(
        Icons.north_west,
        size: 16,
        color: colors.onSurfaceVariant,
      ),
      onTap: () {
        controller.text = row[0];
        focus.unfocus();
        widget.onChange(row);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final query = normalize(controller.text);
    final open = typing && (query.isNotEmpty || widget.title == 'Дом');
    final options = open
        ? widget.choices
              .where((row) => normalize(row[0]).contains(query))
              .toList()
        : const [];

    return Column(
      children: [
        TextField(
          enabled: widget.enabled,
          controller: controller,
          focusNode: focus,
          scrollPadding: const EdgeInsets.only(bottom: 200),
          decoration: InputDecoration(
            labelText: widget.title,
            border: InputBorder.none,
            prefixIcon: widget.title == 'Дом'
                ? const Icon(Icons.home_outlined)
                : const Icon(Icons.search),
            suffixIcon: widget.title == 'Город и улица'
                ? IconButton(
                    tooltip: 'Источник адресов',
                    icon: const Icon(Icons.info_outline, size: 19),
                    onPressed: () {
                      focus.unfocus();
                      showDialog<void>(
                        context: context,
                        builder: (dialog) => AlertDialog(
                          title: const Text('Источник адресов'),
                          content: const Text(
                            '© Участники OpenStreetMap · ODbL 1.0',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => launchUrl(
                                Uri.parse(
                                  'https://www.openstreetmap.org/copyright',
                                ),
                              ),
                              child: const Text('Условия использования'),
                            ),
                            TextButton(
                              onPressed: () => Navigator.pop(dialog),
                              child: const Text('Закрыть'),
                            ),
                          ],
                        ),
                      );
                    },
                  )
                : null,
          ),
          onTap: () => setState(() => typing = true),
          onChanged: (_) {
            setState(() => typing = true);
            widget.onChange(null);
          },
        ),
        AnimatedSize(
          duration: const Duration(milliseconds: 150),
          curve: Curves.easeOutCubic,
          alignment: Alignment.topCenter,
          child: !open
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.only(top: 4, bottom: 8),
                  child: Material(
                    color: colors.surfaceContainerHigh,
                    shape: RoundedRectangleBorder(
                      borderRadius: appCorners,
                      side: BorderSide(color: colors.outlineVariant),
                    ),
                    clipBehavior: Clip.antiAlias,
                    child: options.isEmpty
                        ? const SizedBox(
                            width: double.infinity,
                            child: Padding(
                              padding: EdgeInsets.all(16),
                              child: Text(
                                'Совпадений нет',
                                textAlign: TextAlign.center,
                              ),
                            ),
                          )
                        : ConstrainedBox(
                            constraints: const BoxConstraints(maxHeight: 168),
                            child: ListView.separated(
                              key: ValueKey(query),
                              shrinkWrap: true,
                              primary: false,
                              padding: EdgeInsets.zero,
                              itemCount: options.length,
                              separatorBuilder: (_, index) => Divider(
                                height: 1,
                                thickness: 1,
                                indent: 48,
                                endIndent: 14,
                                color: colors.outlineVariant,
                              ),
                              itemBuilder: (_, i) =>
                                  suggestion(options[i], query, colors),
                            ),
                          ),
                  ),
                ),
        ),
      ],
    );
  }
}
