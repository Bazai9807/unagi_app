'use strict';

globalThis.UnagiOrders = function ({ esc, money, header, empty, profileEmpty, historyState }) {
  const liveLabels = {
    sending: 'Проверяем отправку',
    unconfirmed: 'Ждёт подтверждения',
    accepted: 'Подтверждён',
    preparing: 'Готовится',
    ready: 'Готов',
    delivering: 'Курьер в пути',
    delivered: 'Доставлен',
    closed: 'Завершён',
    cancelled: 'Отменён',
    review: 'Проверяем сумму',
    rejected: 'Не принят',
  };
  const dialLink = (o) =>
    /^[+]7\d{10}$/.test(o.phone || '')
      ? `<a class="order-dial" href="tel:${o.phone}" aria-label="Позвонить в ресторан" title="Позвонить в ресторан"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 3h4l2 5-3 2c1 3 3 5 6 6l2-3 5 2v4q0 2-3 2C10 20 4 14 3 6q0-3 2-3Z"/></svg></a>`
      : '';
  function timeLeft(o) {
    if (['closed', 'delivered'].includes(o.status)) return '';
    if (o.stale) return 'Уточняем статус';
    if (!o.due) return o.mode === 'pickup' ? 'Самовывоз' : 'Доставка';
    const n = Math.ceil((o.due - Date.now()) / 1000);
    if (n <= 0) return 'Задерживается';
    return (o.estimate ? '≈ ' : '') + Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  }

  function orderClock(ms) {
    return new Date(ms).toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Moscow',
    });
  }

  // Same paths and six half-steps as Android OrderTracker.

  const stageIcons = {
    wait: 'M12,2.5a9.5,9.5 0,1 0,0,19a9.5,9.5 0,1 0,0,-19 M12,6.5V12L16,14.5',

    cook: 'M6,18V13C0,13 1,4 7.5,5.5C9,1 15,1 16.5,5.5C23,4 24,13 18,13V18Z M6,18V21H18V18 M10,15L9,11 M14,15L15,11',

    ride: 'M2,17a2.5,2.5 0,1 0,5,0a2.5,2.5 0,1 0,-5,0 M16.5,17a2.5,2.5 0,1 0,5,0a2.5,2.5 0,1 0,-5,0 M2,13Q4,10 9,11L11,15H13L17,10 M14,4H17L19,11Q21,11 22,13 M3,8H9V4H3Z M9,17H13',

    bag: 'M4,8H20L21,21H3Z M8,10V6A4,4 0,0 1,16,6V10',

    done: 'M12,2.5a9.5,9.5 0,1 0,0,19a9.5,9.5 0,1 0,0,-19 M7.5,12L10.5,15L16.5,9',
  };
  function orderStages(o) {
    const pickup = o.mode === 'pickup';
    const progress =
      {
        unconfirmed: 0,
        accepted: 1,
        preparing: 2,
        ready: pickup ? 4 : 3,
        delivering: 4,
        delivered: 6,
        closed: 6,
      }[o.status] ?? -1;
    const icons = ['wait', 'cook', pickup ? 'bag' : 'ride', 'done'];
    return `<div class="stage-strip" aria-hidden="true">

      ${icons.map((key, i) => `<svg class="${i === Math.floor(progress / 2) ? 'current' : i * 2 < progress ? 'past' : ''}" viewBox="0 0 24 24"><path d="${stageIcons[key]}"/></svg>`).join('')}

      <progress max="6" value="${Math.max(0, progress)}"></progress></div>`;
  }

  function trackingCard(o, count) {
    return `<div class="order-progress">

      <button data-action="nav" data-page="orders" aria-label="${esc(liveLabels[o.status] || 'Заказ')}. Открыть историю заказов">

        <small>№ ${esc(o.number)} · ${o.mode === 'pickup' ? 'Самовывоз' : 'Доставка'}${o.due ? ' к ' + orderClock(o.due) : ''}${o.total != null ? ' · ' + money(o.total / 100) : ''}${count > 1 ? ' · ещё ' + (count - 1) : ''}</small>

        <div class="order-destination">${esc(o.address || (o.mode === 'pickup' ? o.branch : 'Уточняем адрес'))}</div>

        <span><b>${esc(liveLabels[o.status] || 'Уточняем статус')}</b><strong data-time-left="${o.id}">${timeLeft(o)}</strong></span>

        ${orderStages(o)}

      </button>${dialLink(o)}</div>`;
  }

  function liveCard(o) {
    const date = new Date(o.created).toLocaleString('ru-RU', {
      day: 'numeric',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });
    return `<article class="order-card">

      <div class="order-head"><h3>№ ${esc(o.number || o.id.slice(0, 8))}</h3><span class="order-status">${esc(o.pending ? 'Проверяем отмену' : liveLabels[o.status] || 'Уточняем статус')}</span></div>

      <p class="muted small">${esc(date)} · ${esc(o.branch)} · ${o.mode === 'delivery' ? 'Доставка' : 'Самовывоз'}</p>

      ${o.address ? `<div class="order-details"><small>${o.mode === 'pickup' ? 'Адрес самовывоза' : 'Адрес доставки'}</small><div class="order-destination">${esc(o.address)}</div></div>` : ''}

      ${o.due && !['closed', 'cancelled', 'delivered', 'rejected'].includes(o.status) ? `<p>Ожидаемое время · ${orderClock(o.due)}</p>` : ''}

      ${Number.isInteger(o.cutlery) ? `<p class="muted small">${o.cutlery ? 'Приборы · ' + o.cutlery : 'Без приборов'}</p>` : ''}

      ${o.comment ? `<p class="order-note">Комментарий · ${esc(o.comment)}</p>` : ''}

      <div data-track-row="${esc(o.id)}"></div>

      ${o.lines.map((l) => `<div class="total-row"><span>${esc(l.name)} × ${l.quantity}</span><b>${money(l.sum / 100)}</b></div>`).join('')}

      ${o.mode === 'delivery' ? `<div class="total-row"><span>Доставка</span><span>${money(((o.fee || 0) + (o.discount || 0)) / 100)}</span></div>${o.discount ? `<div class="total-row"><span>Скидка на доставку</span><span>−${money(o.discount / 100)}</span></div>` : ''}` : ''}

      <div class="total-row total"><span>${esc(o.method || 'Итого')}</span><strong>${money(o.total / 100)}</strong></div>

      ${o.stale ? '<p class="muted small">Показан последний известный статус. Обновите историю.</p>' : ''}

      ${o.pending ? '<p class="muted small">Отмена ещё не подтверждена. Если статус не меняется, позвоните в ресторан.</p>' : ''}

      ${o.canCancel ? `<button class="secondary" data-action="ask-cancel" data-id="${esc(o.id)}">Отменить заказ</button>` : ''}

    </article>`;
  }

  function ordersPage() {
    return `${header()}<div class="checkout-header"><h1>История заказов</h1></div>

      ${historyBody()}`;
  }

  function historyBody(inProfile = false) {
    const { liveRows, historyNotice, historyBusy, historyNext } = historyState();
    if (inProfile && !liveRows.length && !historyNotice && !historyBusy) return profileEmpty();
    return `<section data-live-history>${inProfile && liveRows.length ? '<h2>История заказов</h2>' : ''}

        ${historyNotice ? `<p class="notice" role="status">${esc(historyNotice)}</p>` : ''}

        ${historyBusy && !liveRows.length ? '<p role="status">Загружаем заказы…</p>' : ''}

        ${liveRows.map(liveCard).join('')}

        ${!historyBusy && !historyNotice && !liveRows.length ? empty('receipt', 'Заказов пока нет', 'Здесь появятся ваши заказы ресторана.', 'В меню') : ''}

        ${!historyBusy ? `<button class="secondary" data-action="refresh-orders">Обновить</button>${historyNext ? '<button class="secondary" data-action="more-orders">Показать ещё</button>' : ''}` : ''}

      </section>`;
  }

  return { liveLabels, dialLink, timeLeft, orderClock, trackingCard, ordersPage, historyBody };
};
