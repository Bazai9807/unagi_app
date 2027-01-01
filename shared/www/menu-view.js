'use strict';

globalThis.UnagiMenuView = function ({
  esc,
  soundIcon,
  UnagiArt,
  meta,
  money,
  icon,
  stepper,
  UnagiMenu,
  state,
  chooseParent,
}) {
  function firstFrame(p) {
    return p.video?.replace(/\.mp4$/i, '.jpg');
  }

  function productVideo(p) {
    const { videoSoundEnabled } = state();
    return `<div class="video-frame sheet-video"><img class="first-frame" alt="" src="${esc(firstFrame(p))}"><video class="menu-video" loop playsinline preload="auto" poster="${esc(firstFrame(p))}" src="${esc(p.video)}" aria-label="Видео: ${esc(p.name)}"></video><button class="video-sound" data-video-control="sound" aria-label="${videoSoundEnabled ? 'Выключить звук' : 'Включить звук'}" aria-pressed="${videoSoundEnabled}">${soundIcon(videoSoundEnabled)}</button><span class="video-error" role="status"></span></div>`;
  }

  function productCard(p) {
    const { cart } = state();
    return `<article class="product">${p.video ? `<img loading="lazy" class="frame-cache" alt="" src="${esc(firstFrame(p))}">` : ''}<button class="product-image" data-action="product" data-id="${p.id}" aria-label="Подробнее: ${esc(p.name)}">${p.image ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy" decoding="async" class="menu-photo">` : UnagiArt(p.art)}${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}</button><div class="product-info"><button class="product-title" data-action="product" data-id="${p.id}">${esc(p.name)}</button><div class="product-meta">${meta(p)}</div><div class="buy-row ${cart[p.id] ? 'has-count' : ''}"><span class="price">${money(p.price)}</span>${p.viewOnly && !p.canAddToCart ? `<button class="view-dish" data-action="product" data-id="${p.id}" aria-label="Подробнее: ${esc(p.name)}">${icon('right')}</button>` : cart[p.id] ? stepper(p.id) : `<button class="add-button" data-action="add" data-id="${p.id}" aria-label="Добавить ${esc(p.name)}">${icon('plus')}</button>`}</div></div></article>`;
  }

  function visibleProducts() {
    const { products, search } = state();
    return products.filter(
      (p) =>
        !search ||
        (p.name + ' ' + (p.ingredients || ''))
          .toLocaleLowerCase('ru')
          .includes(search.toLocaleLowerCase('ru'))
    );
  }

  function menuParents() {
    return UnagiMenu.parents || [];
  }

  function menuGroups() {
    const { products, parentId } = state();
    const groups = UnagiMenu.categories
      .filter(([id]) => id !== 'all')
      .map(([id, name]) => ({ id, name, items: products.filter((p) => p.category === id) }))
      .filter((g) => g.items.length);
    const known = new Set(groups.flatMap((g) => g.items.map((p) => p.id))),
      remaining = products.filter((p) => !known.has(p.id));
    if (remaining.length) groups.push({ id: 'other', name: 'Меню', items: remaining });
    const parents = menuParents(),
      selected = parents.find((p) => p.id === parentId) || parents[0];
    chooseParent(selected?.id || 'all');
    if (!selected?.categoryIds) return groups;
    const allowed = new Set(selected.categoryIds);
    return groups.filter((g) => allowed.has(g.id));
  }

  function productGrid() {
    const { page, search } = state();
    const list = visibleProducts();
    if (!list.length)
      return empty(
        'search',
        'Ничего не нашлось',
        'Попробуйте другое название или ингредиент.',
        'Сбросить поиск',
        'reset-search'
      );
    if (page !== 'menu' || search)
      return `<div class="grid storefront-grid">${list.map(productCard).join('')}</div>`;
    return menuGroups()
      .map((g) => {
        return `<section class="store-section" id="section-${esc(g.id)}" data-section="${esc(g.id)}" aria-label="${esc(g.name)}"><div class="store-section-head"><h2>${esc(g.name)}</h2></div><div class="grid storefront-grid">${g.items.map(productCard).join('')}</div></section>`;
      })
      .join('');
  }

  function empty(symbol, title, description, button, action = 'to-menu') {
    return `<div class="empty"><div class="empty-symbol">${icon(symbol)}</div><h2>${title}</h2><p>${description}</p><button class="primary" data-action="${action}">${button}</button></div>`;
  }

  return { firstFrame, productVideo, menuParents, menuGroups, productGrid, empty };
};
