import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'shared/problem.dart';
import 'catalog.dart';

export 'shared/problem.dart';
export 'features/orders/status.dart';
export 'features/checkout/checkout.dart';

const vault = FlutterSecureStorage();
String? bearer;
Future<Json> api(String path, [Json? body]) async {
  final client = HttpClient()..connectionTimeout = const Duration(seconds: 10);
  final key = bearer;
  try {
    final req = await client.openUrl(
      body == null ? 'GET' : 'POST',
      Uri.https(host, '/api/public/unagi/$path'),
    );
    req.followRedirects = false;
    // The current server calls its bearer-token transport "android".
    req.headers.set('X-Unagi-Client', 'android');
    if (key != null) req.headers.set('Authorization', 'Bearer $key');
    if (body != null) {
      req.headers.contentType = ContentType.json;
      req.add(utf8.encode(jsonEncode(body)));
    }
    final response = await req.close().timeout(const Duration(seconds: 65));
    final data =
        jsonDecode(
              await utf8.decoder
                  .bind(response)
                  .join()
                  .timeout(const Duration(seconds: 15)),
            )
            as Json;
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Problem(
        data['message'] ?? 'Сервис временно недоступен',
        response.statusCode,
      );
    }
    return data;
  } finally {
    client.close(force: true);
  }
}
