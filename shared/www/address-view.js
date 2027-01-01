'use strict';

globalThis.UnagiAddress = function ({ $, esc, draft }) {
  let addressList, addressLoad;
  const addressKey = (value) =>
    value
      .toLocaleLowerCase('ru')
      .replace(/ё/g, 'е')
      .replace(/[^а-яa-z0-9/]+/gi, ' ')
      .trim();
  async function loadAddresses() {
    if (addressList) return addressList;
    if (!addressLoad) {
      const path =
        location.hostname === 'app.unagi.local'
          ? '/delivery-addresses'
          : '/api/public/unagi/addresses/unagi-1';
      addressLoad = fetch(path, { signal: AbortSignal.timeout(20000) })
        .then(async (response) => {
          if (!response.ok) throw new Error();
          const data = await response.json();
          addressList = data.streets.map(([name, houses]) => ({ name, houses, key: addressKey(name) }));
          return addressList;
        })
        .finally(() => {
          addressLoad = null;
        });
    }

    return addressLoad;
  }

  let activeAddress = null,
    addressSearch = 0;
  function hideAddress() {
    addressSearch++;
    if (!activeAddress) return;
    const field = activeAddress;
    activeAddress = null;
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-activedescendant');
    field.nextElementSibling.hidden = true;
    field.nextElementSibling.replaceChildren();
  }

  function fitAddress() {
    if (!activeAddress?.isConnected) return;
    const box = activeAddress.nextElementSibling;
    const bottom = Math.min(
      $('.basket-foot')?.getBoundingClientRect().top ?? innerHeight,

      (visualViewport?.height || innerHeight) + (visualViewport?.offsetTop || 0)
    );
    const top = activeAddress.getBoundingClientRect().top - (visualViewport?.offsetTop || 0);
    const overlap = box.getBoundingClientRect().bottom + 10 - bottom;
    if (overlap > 0 && top > 12) window.scrollBy(0, Math.min(overlap, top - 12));
  }

  window.visualViewport?.addEventListener('resize', fitAddress);
  async function suggestAddresses(field) {
    if (activeAddress !== field) hideAddress();
    activeAddress = field;
    const seq = ++addressSearch,
      box = field.nextElementSibling,
      value = field.value;
    const current = () => seq === addressSearch && field.isConnected && field === document.activeElement;
    function open(message) {
      box.hidden = false;
      field.setAttribute('aria-expanded', 'true');
      field.removeAttribute('aria-activedescendant');
      if (message) box.textContent = message;
      box.scrollTop = 0;
      requestAnimationFrame(fitAddress);
    }

    if (!addressList) open('Загружаем адреса…');
    try {
      const data = await loadAddresses();
      if (!current()) return;
      let choices;
      if (field.dataset.draft === 'street') {
        const words = addressKey(value)
          .split(' ')
          .filter((x) => x && !['ул', 'г', 'улица', 'дом', 'д'].includes(x));
        if (!words.length) return open('Введите название улицы или города');
        const local = (row) => Number(row.name.startsWith('Владикавказ,') || row.name.startsWith('Беслан,'));
        choices = data
          .filter((row) => words.every((w) => row.key.includes(w)))

          .sort((a, b) => local(b) - local(a) || b.houses.length - a.houses.length)
          .slice(0, 50)
          .map((row) => [row.name, '']);
      } else {
        const street = data.find((row) => row.name === draft.street);
        if (!street) return open('Сначала выберите улицу');
        const prefix = addressKey(value).replace(/ /g, '');
        choices = street.houses
          .filter(([house]) => addressKey(house).replace(/ /g, '').startsWith(prefix))

          .sort(([a], [b]) => a.localeCompare(b, 'ru', { numeric: true }));
      }

      if (!choices.length) return open('Ничего не найдено. Проверьте написание.');
      box.innerHTML = choices
        .map(
          ([name, id], i) =>
            `<button type="button" tabindex="-1" role="option" aria-selected="false" id="addr-opt-${i}" data-action="choose-address" data-name="${esc(name)}" data-id="${esc(id)}">${esc(name)}</button>`
        )
        .join('');
      open();
    } catch {
      if (current()) open('Не удалось загрузить адреса. Нажмите на поле ещё раз.');
    }
  }

  document.addEventListener('pointerdown', (e) => {
    if (activeAddress && e.target !== activeAddress && !activeAddress.nextElementSibling.contains(e.target))
      hideAddress();
  });
  document.addEventListener('mousedown', (e) => {
    if (e.target.closest('.address-options')) e.preventDefault();
  });
  document.addEventListener('focusin', (e) => {
    if (activeAddress && e.target !== activeAddress && !e.target.closest('.address-options')) hideAddress();
  });
  document.addEventListener('keydown', (e) => {
    if (!activeAddress || e.target !== activeAddress) return;
    if (e.key === 'Escape' || e.key === 'Tab') {
      hideAddress();
      return;
    }

    const options = activeAddress.nextElementSibling.querySelectorAll('button');
    if (!options.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    let i = Array.from(options).findIndex((b) => b.getAttribute('aria-selected') === 'true');
    if (e.key === 'Enter') {
      options[Math.max(i, 0)].click();
      return;
    }

    if (i >= 0) options[i].setAttribute('aria-selected', 'false');
    const next =
      options[e.key === 'ArrowDown' ? (i + 1) % options.length : i <= 0 ? options.length - 1 : i - 1];
    next.setAttribute('aria-selected', 'true');
    activeAddress.setAttribute('aria-activedescendant', next.id);
    next.scrollIntoView({ block: 'nearest' });
  });

  return { hideAddress, suggestAddresses, hasStreet: (name) => addressList?.some((x) => x.name === name) };
};
