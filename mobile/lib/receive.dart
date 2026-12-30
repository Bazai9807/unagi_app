part of 'main.dart';

class Receive extends StatefulWidget {
  const Receive(this.cart, {super.key, this.load = getApi});
  final Future<Json> Function(String) load;
  final Basket cart;
  @override
  State<Receive> createState() => _ReceiveState();
}

class _ReceiveState extends State<Receive> {
  bool? pickup;
  List? street, house;
  Future<Json>? addresses;
  Future<Json>? delivery;
  late final Future<Json> config = widget.load('config');
  String? branch = restaurant.pickup;
  String flat = '', comment = '', notice = '';
  int cutlery = 1;
  bool working = false, pending = false;
  Future<void> checkout() async {
    if (working) return;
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
          return api(path, body);
        },
      )..pending = saved?['key'];
      Json payload = {};
      String summary = '';
      if (!pending) {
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
            : quote!['totalMinor'];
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
        payload = {
          'mode': pickup == true ? 'pickup' : 'delivery',
          'branchId': target,
          'revision': widget.cart.menu.revision,
          'items': jsonDecode(snapshot),
          'totalMinor': amount,
          'comment': comment.trim(),
          'cutlery': cutlery,
          if (pickup == false) ...{'addressId': house![1], 'flat': flat.trim()},
        };
      }
      Json? result;
      try {
        result = await flow.submit(payload, () async {
          if (!mounted ||
              snapshot != widget.cart.encode() ||
              ModalRoute.of(context)?.isCurrent != true) {
            return false;
          }
          return confirmAction(
            context,
            '$summary\nНаличными · ${price(payload['totalMinor'])}\nОтправить реальный заказ в ресторан?',
            'Отправить заказ',
          );
        });
      } finally {
        pending = flow.pending != null;
      }
      if (result == null) return;
      unawaited(tracker.refresh());
      final status = result['status'];
      notice = 'Заказ № ${result['number'] ?? '—'} · ${states[status]}';
      if (!mounted || ['cancelled', 'rejected'].contains(status)) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(notice)));
      Navigator.pop(
        context,
        (saved?['cart'] ?? snapshot) == widget.cart.encode(),
      );
    } catch (e) {
      notice = message(e);
    } finally {
      if (mounted) setState(() => working = false);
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
      choices: choices,
      onChange: onChange,
    );
  }

  void quote() {
    delivery = house == null ? null : widget.cart.delivery(house![1]);
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !working,
    child: SafeArea(
      child: AbsorbPointer(
        absorbing: working,
        child: SingleChildScrollView(
          padding: EdgeInsets.fromLTRB(
            20,
            0,
            20,
            20 + MediaQuery.viewInsetsOf(context).bottom,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (!pending) ...[
                Text(
                  'Способ получения',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 18),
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
                    if (pickup == false) {
                      addresses ??= widget.load('addresses/unagi-1');
                      street = null;
                      house = null;
                      quote();
                    }
                  }),
                ),
                if (pickup == true)
                  FutureBuilder(
                    key: const ValueKey('config'),
                    future: config,
                    builder: (_, snapshot) {
                      if (snapshot.hasError) {
                        return const Text('Не удалось получить список точек');
                      }
                      if (!snapshot.hasData) {
                        return const LinearProgressIndicator();
                      }
                      return Column(
                        children: [
                          for (final b in snapshot.requireData['branches'])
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
                                  setState(() => branch = b['id']);
                                  restaurant.select(b['id']);
                                },
                              ),
                        ],
                      );
                    },
                  ),
                if (pickup == false)
                  FutureBuilder(
                    key: const ValueKey('addresses'),
                    future: addresses,
                    builder: (_, snapshot) {
                      if (snapshot.hasError) {
                        return TextButton(
                          onPressed: () => setState(
                            () => addresses = widget.load('addresses/unagi-1'),
                          ),
                          child: const Text('Повторить загрузку улиц'),
                        );
                      }
                      if (!snapshot.hasData) {
                        return const LinearProgressIndicator();
                      }
                      return Column(
                        children: [
                          autocomplete(
                            'Город и улица',
                            snapshot.requireData['streets'],
                            (s) => setState(() {
                              street = s;
                              house = null;
                              quote();
                            }),
                          ),
                          if (street != null)
                            autocomplete(
                              'Дом',
                              street![1],
                              (h) => setState(() {
                                house = h;
                                quote();
                              }),
                            ),
                        ],
                      );
                    },
                  ),
                const SizedBox(height: 18),
                if (pickup == false && delivery != null)
                  FutureBuilder(
                    key: const ValueKey('delivery'),
                    future: delivery,
                    builder: (_, snapshot) {
                      if (snapshot.connectionState != ConnectionState.done) {
                        return const LinearProgressIndicator();
                      }
                      if (!snapshot.hasData) {
                        return const Text(
                          'Нет расчёта для этого адреса. Проверьте зону и минимальную сумму.',
                        );
                      }
                      final data = snapshot.requireData;
                      return Text(
                        '${data['delivery']['branchName']} · ${data['delivery']['minutes']} мин\nДоставка  ${price(data['deliveryFeeMinor'])}\nИтого  ${price(data['totalMinor'])}',
                        style: const TextStyle(fontSize: 18),
                      );
                    },
                  )
                else
                  Text('Блюда   ${price(widget.cart.total)}'),
                const SizedBox(height: 18),
                if (pickup == false)
                  TextFormField(
                    initialValue: flat,
                    maxLength: 20,
                    decoration: const InputDecoration(
                      labelText: 'Квартира / офис',
                    ),
                    onChanged: (v) => flat = v,
                  ),
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Приборы'),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      IconButton(
                        onPressed: cutlery > 0
                            ? () => setState(() => cutlery--)
                            : null,
                        icon: const Icon(Icons.remove),
                      ),
                      Text('$cutlery'),
                      IconButton(
                        onPressed: cutlery < 10
                            ? () => setState(() => cutlery++)
                            : null,
                        icon: const Icon(Icons.add),
                      ),
                    ],
                  ),
                ),
                const ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text('Оплата'),
                  subtitle: Text('Наличными при получении'),
                ),
                TextFormField(
                  initialValue: comment,
                  maxLength: 250,
                  decoration: const InputDecoration(
                    labelText: 'Комментарий к заказу',
                  ),
                  onChanged: (v) => comment = v,
                ),
              ],
              if (notice.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(notice),
                ),
              if (working)
                const LinearProgressIndicator()
              else
                FilledButton(
                  onPressed: checkout,
                  child: Text(
                    pending
                        ? 'Проверить отправленный заказ'
                        : 'Проверить заказ',
                  ),
                ),
            ],
          ),
        ),
      ),
    ),
  );
}

class Suggestions extends StatefulWidget {
  const Suggestions({
    super.key,
    required this.title,
    required this.choices,
    required this.onChange,
  });
  final String title;
  final List choices;
  final ValueChanged<List?> onChange;
  @override
  State<Suggestions> createState() => _SuggestionsState();
}

class _SuggestionsState extends State<Suggestions> {
  final controller = TextEditingController();
  bool typing = false;
  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  String normalize(String s) => s.toLowerCase().replaceAll('ё', 'е').trim();
  @override
  Widget build(BuildContext context) {
    final query = normalize(controller.text);
    final options = widget.choices
        .where((row) => normalize(row[0]).contains(query))
        .take(15)
        .toList();
    return Column(
      children: [
        TextField(
          controller: controller,
          decoration: InputDecoration(labelText: widget.title),
          onTap: () => setState(() => typing = true),
          onChanged: (_) {
            setState(() => typing = true);
            widget.onChange(null);
          },
        ),
        if (typing && (query.isNotEmpty || widget.title == 'Дом'))
          ConstrainedBox(
            constraints: const BoxConstraints(maxHeight: 168),
            child: ListView.builder(
              shrinkWrap: true,
              primary: false,
              padding: EdgeInsets.zero,
              itemCount: options.length,
              itemBuilder: (_, i) => ListTile(
                title: Text(options[i][0]),
                onTap: () {
                  controller.text = options[i][0];
                  FocusScope.of(context).unfocus();
                  setState(() => typing = false);
                  widget.onChange(options[i]);
                },
              ),
            ),
          ),
      ],
    );
  }
}
