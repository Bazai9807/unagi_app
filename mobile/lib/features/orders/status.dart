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
