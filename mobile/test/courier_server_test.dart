import 'dart:convert';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import '../tool/courier_pilot.dart';

void main() {
  test('desk assignment wins over stale claim', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final done = serve(server);
    final client = HttpClient();
    try {
      Future<int> post(String path, String op, int rev) async {
        final req = await client.post('127.0.0.1', server.port, '/$path');
        req.headers.contentType = ContentType.json;
        req.write(jsonEncode({'id': 1842, 'op': op, 'rev': rev}));
        final r = await req.close();
        await r.drain<void>();
        return r.statusCode;
      }

      expect(await post('pilot', 'Открыть смену', 0), 200);
      expect(await post('desk', 'Назначить', 1), 200);
      expect(await post('pilot', 'Взять заказ', 1), 409);
      expect(await post('pilot', 'Назначить', 2), 409);
    } finally {
      client.close(force: true);
      await server.close(force: true);
      await done;
    }
  });
}
