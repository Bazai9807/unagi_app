import 'package:flutter_test/flutter_test.dart';
import 'package:unagi_pilot/session.dart';
import 'package:unagi_pilot/catalog.dart';

void main() {
  test(
    'A session switch during confirmation cannot submit the order',
    () async {
      var current = true;
      final flow = Checkout((_) async => fail('persisted for wrong owner'), (
        path,
        body,
      ) async {
        expect(path, 'orders/check');
        return {'enabled': true, 'totalMinor': 100};
      }, sameSession: () => current);
      await expectLater(
        flow.submit({'totalMinor': 100}, () async {
          current = false;
          return true;
        }),
        throwsA(isA<Problem>()),
      );
      expect(flow.pending, isNull);
    },
  );
  test(
    'Late status keeps the original pending key after a session change',
    () async {
      var current = true;
      final flow = Checkout((_) async => fail('lost key'), (path, body) async {
        expect(path, 'orders/status');
        current = false;
        return {'status': 'accepted'};
      }, sameSession: () => current)..pending = 'previous';
      await expectLater(
        flow.submit(
          {},
          () async => fail('duplicate'),
          onCreated: () async => fail('cleared another cart'),
        ),
        throwsA(isA<Problem>()),
      );
      expect(flow.pending, 'previous');
    },
  );
  test('Pending payment keeps the cart and checkout key', () async {
    final flow = Checkout((_) async => fail('key cleared'), (path, body) async {
      expect(path, 'orders/status');
      return {'status': 'awaiting_payment'};
    })..pending = 'saved';
    final response = await flow.submit(
      {},
      () async => false,
      onCreated: () async => fail('cart cleared'),
    );
    expect(response?['status'], 'awaiting_payment');
    expect(flow.pending, 'saved');
  });
  test(
    'Clear only after successful creation, including delayed iiko status',
    () async {
      for (final status in [
        'sending',
        'review',
        'cancelled',
        'rejected',
        'unconfirmed',
        'accepted',
      ]) {
        var cleared = false;
        final flow = Checkout((_) async {}, (path, body) async {
          expect(path, 'orders/status');
          return {'status': status};
        })..pending = 'saved';
        final future = flow.submit(
          {},
          () async => fail('duplicate'),
          onCreated: () async {
            cleared = true;
          },
        );
        if (['sending', 'review'].contains(status)) {
          await expectLater(future, throwsA(isA<Problem>()));
        } else {
          await future;
        }
        expect(cleared, ['unconfirmed', 'accepted'].contains(status));
      }
    },
  );
  const cart = {'totalMinor': 20000};
  test(
    'Requires server eligibility and an exact total before confirmation',
    () async {
      for (final data in [
        {'enabled': false, ...cart},
        {'enabled': true, 'totalMinor': 25000},
      ]) {
        final flow = Checkout((_) async => fail('pending'), (path, body) async {
          expect(path, 'orders/check');
          return data;
        });
        await expectLater(
          flow.submit(cart, () async => fail('confirmation')),
          throwsA(isA<Problem>()),
        );
      }
    },
  );
  test('Declined confirmation has no side effects', () async {
    final flow = Checkout((_) async => fail('pending'), (path, body) async {
      expect(path, 'orders/check');
      return {...cart, 'enabled': true};
    });
    expect(await flow.submit(cart, () async => false), isNull);
  });
  test('After a timeout and restart only status can be requested', () async {
    String? stored;
    final calls = <String>[];
    String? checked;
    Future<Json> send(String path, Json body) async {
      calls.add(path);
      if (path == 'orders/check') {
        checked = body['key'];
        return {...cart, 'enabled': true};
      }
      expect(body['key'], checked);
      expect(stored, checked);
      if (path == 'orders') throw Problem('timeout');
      return {'status': 'accepted'};
    }

    Future<void> persist(String? id) async {
      stored = id;
    }

    final flow = Checkout(persist, send);
    final first = flow.submit(cart, () async => true);
    expect(await flow.submit(cart, () async => true), isNull);
    await expectLater(first, throwsA(isA<Problem>()));
    final restored = Checkout(persist, send)..pending = stored;
    expect(
      (await restored.submit({}, () async => fail('repeat')))?['status'],
      'accepted',
    );
    expect(stored, isNull);
    expect(calls, ['orders/check', 'orders', 'orders/status']);
  });
  test('Review is unresolved and courier is not the final step', () async {
    final flow = Checkout(
      (_) async => fail('must keep key'),
      (path, body) async => {'status': 'review'},
    )..pending = 'key';
    await expectLater(
      flow.submit({}, () async => true),
      throwsA(isA<Problem>()),
    );
    expect(flow.pending, 'key');
    expect(stage('delivering'), 2);
    expect(stage('delivered'), 3);
  });
}
