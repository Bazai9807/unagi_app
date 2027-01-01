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
