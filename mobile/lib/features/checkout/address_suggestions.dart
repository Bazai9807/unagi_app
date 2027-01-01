import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../shared/app_style.dart';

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
