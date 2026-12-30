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
  String? branch;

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
  Widget build(BuildContext context) => SafeArea(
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
                if (!snapshot.hasData) return const LinearProgressIndicator();
                return Column(
                  children: [
                    for (final b in snapshot.requireData['branches'])
                      if (b['modes']?['pickup'] == true)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(b['name']),
                          subtitle: Text(b['address']),
                          trailing: Icon(
                            branch == b['id']
                                ? Icons.check_circle
                                : Icons.circle_outlined,
                          ),
                          onTap: () => setState(() => branch = b['id']),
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
                if (!snapshot.hasData) return const LinearProgressIndicator();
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
          const Text(
            'Предварительный расчёт. Заказ не отправляется.',
            style: TextStyle(color: muted),
          ),
        ],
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
