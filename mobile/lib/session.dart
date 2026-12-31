import 'dart:convert';
import 'dart:io';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:uuid/uuid.dart';
import 'catalog.dart';

class Problem implements Exception {
  final String text;
  final int status;
  Problem(this.text, [this.status = 0]);
  @override
  String toString() => text;
}

String message(Object? e) => e is Problem
    ? e.text
    : 'Нет ответа. Проверьте соединение и повторите попытку.';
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

const states = {
  'sending': 'Отправляем',
  'review': 'Сумма уточняется',
  'unconfirmed': 'Ждёт подтверждения',
  'accepted': 'Принят',
  'preparing': 'Готовится',
  'ready': 'Готов',
  'delivering': 'Курьер в пути',
  'delivered': 'Доставлен',
  'closed': 'Закрыт',
  'cancelled': 'Отменён',
  'rejected': 'Отклонён',
  'transferred': 'Перенесён',
};
int stage(String s) => switch (s) {
  'accepted' || 'preparing' || 'ready' => 1,
  'delivering' => 2,
  'delivered' || 'closed' => 3,
  _ => 0,
};

class Checkout {
  Checkout(this.persistence, this.send);
  final Future<void> Function(String?) persistence;
  final Future<Json> Function(String, Json) send;
  String? pending;
  bool busy = false;
  Future<Json?> submit(
    Json body,
    Future<bool> Function() confirm, {
    Future<void> Function()? onCreated,
  }) async {
    if (busy) return null;
    busy = true;
    try {
      Json response;
      if (pending != null) {
        response = await send('orders/status', {'key': pending});
      } else {
        final payload = {...body, 'key': const Uuid().v4()};
        final checked = await send('orders/check', payload);
        if (checked['totalMinor'] != body['totalMinor']) {
          throw Problem('Цена изменилась. Обновите корзину.');
        }
        if (checked['enabled'] != true) {
          throw Problem(
            'Ресторан пока не принимает заказы для этой точки или профиля.',
          );
        }
        if (!await confirm()) return null;
        await persistence(payload['key']);
        pending = payload['key'];
        try {
          response = await send('orders', payload);
        } on Problem catch (e) {
          if ([400, 401, 403, 409, 429].contains(e.status)) {
            await persistence(null);
            pending = null;
          }
          rethrow;
        }
      }
      final status = response['status'];
      if (status == 'awaiting_payment') return response;
      if (!states.containsKey(status) ||
          status == 'sending' ||
          status == 'review') {
        throw Problem(
          status == 'review'
              ? 'Сумма требует сверки. Позвоните в ресторан.'
              : 'Ожидаем ответ iiko. Повторно оформлять заказ не нужно.',
        );
      }
      if (status != 'rejected' && status != 'cancelled') {
        await onCreated?.call();
      }
      await persistence(null);
      pending = null;
      return response;
    } finally {
      busy = false;
    }
  }
}
