'use strict';

globalThis.UnagiBasket = function ({
  esc,
  UnagiArt,
  meta,
  stepper,
  icon,
  money,
  selectedBranch,
  modeSwitch,
  isSite,
  deliverySummary,
  availableBranches,
  nextStep,
  cashLabel,
  draft,
}) {
  function details(s, { cart, products, basketSection, cutlery, fulfillment }) {
    function basketRow(p) {
      return `<div class="basket-row">

        <button class="basket-item" data-action="product" data-id="${esc(p.id)}">

          ${p.image ? `<img src="${esc(p.image)}" alt="">` : UnagiArt(p.art)}

          <span>${esc(p.name)}<small>${meta(p)} ${esc(p.modifierNames || '')}</small></span>

        </button>

        ${cart[p.id] ? stepper(p.id) : `<button class="extra-add" data-action="add" data-id="${esc(p.id)}" aria-label="Добавить ${esc(p.name)}">${icon('plus')}</button>`}

        <b>${money(p.sum ?? p.price)}</b></div>`;
    }

    function basketBlock(key, title, value, body) {
      const open = key === basketSection;
      return `<section class="basket-block" data-block="${key}">

        <button class="basket-label" data-action="block" data-id="${key}" aria-expanded="${open}">${title}<span>${esc(value || '')}</span>${icon('down')}</button>

        ${open ? `<div class="basket-fields">${body}</div>` : ''}</section>`;
    }

    function basketChoices(key, values, current) {
      return values
        .map(
          (value) =>
            `<button class="basket-choice" data-action="${key}" data-id="${esc(value)}" aria-pressed="${value === current}">${esc(value)}<i></i></button>`
        )
        .join('');
    }

    const extras = products.filter(
      (p) => p.canAddToCart && /(^|\s)(соус|имбирь|васаби)(\s|$)|^набор соусов/i.test(p.name)
    );
    const input = (key, label) =>
      `<div class="address-field"><label for="addr-${key}">${label}</label><input id="addr-${key}" type="text" data-draft="${key}" value="${esc(draft[key])}" maxlength="${key === 'street' ? 120 : 20}" autocomplete="off" ${key === 'flat' ? '' : `role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="choices-${key}"`}>${key === 'flat' ? '' : `<div class="address-options" id="choices-${key}" role="listbox" aria-label="${label}" hidden></div>`}</div>`;

    const branch = selectedBranch();
    return (
      s.lines.map(basketRow).join('') +
      (extras.length
        ? basketBlock(
            'extras',
            'Соусы и дополнения',
            '',
            basketSection === 'extras' ? extras.map(basketRow).join('') : ''
          )
        : '') +
      `<div class="basket-people">Приборы<div class="stepper"><button data-action="cutlery-minus" aria-label="Меньше приборов" ${cutlery ? '' : 'disabled'}>${icon('minus')}</button><output>${cutlery}</output><button data-action="cutlery-plus" aria-label="Больше приборов" ${cutlery === 10 ? 'disabled' : ''}>${icon('plus')}</button></div></div>` +
      `<section class="basket-block" data-block="mode"><h2>Способ получения</h2>${modeSwitch()}</section>` +
      (fulfillment === 'delivery'
        ? basketBlock(
            'address',
            'Адрес',
            [draft.street, draft.house].filter(Boolean).join(', '),

            `<div class="basket-address">${input('street', 'Город и улица')}${input('house', 'Дом')}${input('flat', 'Квартира')}</div>



        <small class="address-source">© Участники OpenStreetMap · ODbL 1.0 ${isSite ? '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Условия</a> · <a href="/shop/osm-addresses.json" download>Данные</a>' : '· openstreetmap.org/copyright'}</small>`
          ) + deliverySummary()
        : fulfillment === 'pickup'
          ? basketBlock(
              'branch',
              'Точка самовывоза',
              branch?.address || branch?.name,
              availableBranches()
                .map(
                  (b) =>
                    `<button class="basket-choice" data-action="pickup-branch" data-id="${esc(b.id)}" aria-pressed="${branch?.id === b.id}">${esc(b.address || b.name)}<i></i></button>`
                )
                .join('') || 'Нет доступных точек'
            )
          : '') +
      (fulfillment
        ? basketBlock(
            'time',
            'Когда получить',
            draft.time,
            basketChoices('time', ['Как можно скорее', 'Через час', 'Через два часа'], draft.time)
          ) +
          basketBlock(
            'payment',
            'Оплата',
            draft.payment,
            basketChoices(
              'payment',
              [
                'Картой онлайн',
                'СБП',
                'Наличными при получении',
                ...(fulfillment === 'delivery' ? ['QR-код курьеру'] : []),
              ],
              draft.payment
            )
          ) +
          `<section class="basket-block basket-comment" data-block="comment">

        <label for="order-comment">Комментарий к заказу</label>

        <textarea id="order-comment" data-draft="comment" rows="2" maxlength="250" placeholder="Например, не звонить в дверь">${esc(draft.comment)}</textarea>

      </section>`
        : '')
    );
  }

  function cta({ basketSection, addressId, quoteBusy }) {
    const [key, title] = nextStep();
    const label =
      basketSection === 'extras'
        ? 'Готово'
        : key === 'address' && basketSection === 'address' && !addressId
          ? draft.street.trim()
            ? 'Выберите улицу и дом'
            : 'Укажите улицу'
          : title;
    return quoteBusy
      ? 'Проверяем цены…'
      : key === 'review' && basketSection === 'review'
        ? cashLabel()
        : label;
  }

  return { details, cta };
};
