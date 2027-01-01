(function(root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UnagiCheckout = api;
})(globalThis, function() {
  'use strict';

  function payload({mode, quote, pickupId, revision, cart, selections, subtotal, cutlery, draft, addressId}) {
    const delivery = mode === 'delivery';
    return {
      branchId: delivery ? quote?.delivery?.branchId : pickupId,
      mode, revision,
      items: Object.entries(cart).map(([id,q]) => selections[id] ? [id,q,selections[id]] : [id,q]),
      totalMinor: delivery ? quote?.totalMinor : Math.round(subtotal * 100),
      cutlery, comment: draft.comment,
      ...(delivery ? {addressId, flat:draft.flat} : {}),
    };
  }

  function isCash(draft) {
    return draft.time === 'Как можно скорее' && draft.payment === 'Наличными при получении';
  }

  const labels={unconfirmed:'Заказ в iiko. Ожидайте звонка для подтверждения.',accepted:'Заказ подтверждён рестораном.',
      preparing:'Готовится',ready:'Готов',delivering:'Передан курьеру',delivered:'Доставлен',closed:'Закрыт',cancelled:'Отменён',rejected:'iiko не создала заказ. Корзина сохранена.'};

  // Keep the original key on every non-final response, even after a page reload.
  function outcome(result, pending, cart, selections) {
    const status = result?.status;
    if (status === 'review') {
      return {message:'Сумма требует сверки. Позвоните в ресторан.'};
    }
    const number = result?.number || result?.id?.slice?.(0,8);
    if (!number || !Object.hasOwn(labels, status)) {
      return {message:'Проверяем ответ iiko. Повторно оформлять заказ не нужно.'};
    }
    return {
      receipt: {text:labels[status], number},
      clearCart: !['rejected','cancelled'].includes(status)
        && pending?.cart === JSON.stringify([cart,selections]),
    };
  }

  return {payload, isCash, outcome};
});
