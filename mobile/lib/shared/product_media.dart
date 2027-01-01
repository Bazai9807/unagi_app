import 'package:material_ui/material_ui.dart';
import 'app_style.dart';
import 'package:video_player/video_player.dart';

class Film extends StatefulWidget {
  const Film(
    this.url, {
    super.key,
    this.end,
    this.silent = true,
    this.poster = '',
    this.placeholder,
    this.asset = false,
  });
  final String url, poster;
  final Widget? placeholder;
  final VoidCallback? end;
  final bool silent;
  final bool asset;
  @override
  State<Film> createState() => _FilmState();
}

class _FilmState extends State<Film> {
  late final VideoPlayerController video;
  late bool silent = widget.silent;
  bool ready = false;
  void check() {
    if (widget.asset && video.value.hasError && mounted && ready) {
      setState(() => ready = false);
    }
    if (video.value.isCompleted || video.value.hasError) widget.end?.call();
  }

  @override
  void initState() {
    super.initState();
    video = widget.asset || widget.end != null
        ? VideoPlayerController.asset(widget.url)
        : VideoPlayerController.networkUrl(Uri.parse(widget.url));
    play();
  }

  Future<void> play() async {
    try {
      await video.initialize();
      if (!mounted) return;
      video.addListener(check);
      await video.setLooping(widget.end == null && !widget.asset);
      await video.setVolume(silent ? 0 : 1);
      if (!mounted) return;
      await video.play();
      if (mounted && !video.value.hasError) setState(() => ready = true);
    } catch (_) {
      if (mounted) widget.end?.call();
    }
  }

  @override
  void dispose() {
    video.removeListener(check);
    video.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!ready) {
      if (widget.placeholder != null) return widget.placeholder!;
      return widget.poster.isEmpty
          ? const SizedBox.expand()
          : photo(widget.poster, width: 1080);
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        ClipRect(
          child: FittedBox(
            fit: widget.end == null ? BoxFit.cover : BoxFit.contain,
            child: SizedBox.fromSize(
              size: video.value.size,
              child: VideoPlayer(video),
            ),
          ),
        ),
        if (!widget.silent)
          Positioned(
            right: 12,
            top: MediaQuery.paddingOf(context).top + 4,
            child: IconButton(
              tooltip: silent ? 'Включить звук' : 'Выключить звук',
              icon: Icon(
                silent ? Icons.volume_off_outlined : Icons.volume_up_outlined,
                size: 20,
              ),
              onPressed: () {
                setState(() => silent = !silent);
                video.setVolume(silent ? 0 : 1);
              },
            ),
          ),
      ],
    );
  }
}

String frame(String url) => url.replaceFirst(RegExp(r'\.mp4$'), '.jpg');
Widget photo(String url, {int width = 650}) {
  const empty = ColoredBox(
    color: tile,
    child: Center(child: Icon(Icons.restaurant_outlined, color: muted)),
  );
  if (url.isEmpty) return empty;
  return Image.network(
    url,
    fit: BoxFit.cover,
    cacheWidth: width,
    errorBuilder: (_, _, _) => empty,
  );
}
