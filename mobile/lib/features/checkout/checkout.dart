import 'package:uuid/uuid.dart';
import '../../catalog.dart';
import '../../shared/problem.dart';
import '../orders/status.dart';

class Checkout {
  Checkout(this.persistence, this.send, {this.sameSession});
  final bool Function()? sameSession;

  void checkSession() {
    if (sameSession?.call() == false) throw Problem('Войдите снова.');
  }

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
      checkSession();
      Json response;
      if (pending != null) {
        response = await send('orders/status', {'key': pending});
      } else {
        final payload = {...body, 'key': const Uuid().v4()};
        final checked = await send('orders/check', payload);
        checkSession();
        if (checked['totalMinor'] != body['totalMinor']) {
          throw Problem('Цена изменилась. Обновите корзину.');
        }
        if (checked['enabled'] != true) {
          throw Problem(
            'Ресторан пока не принимает заказы для этой точки или профиля.',
          );
        }
        if (!await confirm()) return null;
        checkSession();
        await persistence(payload['key']);
        pending = payload['key'];
        checkSession();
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
      checkSession();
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
