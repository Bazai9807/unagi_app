(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.UnagiDomain = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const RULES = Object.freeze({ maxQuantity: 30 });
  function normalizeCart(cart, products) {
    const valid = {};
    for (const product of products) {
      const amount = Number(cart && cart[product.id]);
      if ((product.available || product.canAddToCart) && Number.isInteger(amount) && amount > 0) valid[product.id] = Math.min(amount, RULES.maxQuantity);
    }
    return valid;
  }
  function totals(cart, products, fulfillment) {
    const normalized = normalizeCart(cart, products);
    const lines = products.filter(p => normalized[p.id]).map(p => ({ ...p, quantity: normalized[p.id], sum: normalized[p.id] * p.price }));
    const subtotal = lines.reduce((sum, item) => sum + Math.round(item.sum*100), 0)/100;
    const catalogPreview=lines.some(p=>p.catalogPreview);
    const count = lines.reduce((sum, item) => sum + item.quantity, 0);
    // Delivery and permission to submit are supplied only by the server.
    return { lines, subtotal, count, delivery:0, total:subtotal, catalogPreview, canOrder:false };
  }
  function normalizePhone(value) {
    let digits = String(value || '').replace(/\D/g, '');
    if (digits.length === 11 && digits[0] === '8') digits = '7' + digits.slice(1);
    return /^7\d{10}$/.test(digits) ? '+' + digits : null;
  }
  // Approximate solar elevation from Julian days since J2000, east-positive longitude.
  function daylightTheme(time, latitude, longitude) {
    const rad = Math.PI / 180;
    const days = time / 86400000 - 10957.5;
    const anomaly = (357.529 + 0.98560028 * days) * rad;
    const ecliptic = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly)
      + 0.020 * Math.sin(2 * anomaly)) * rad;
    const tilt = (23.439 - 0.00000036 * days) * rad;
    const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
    const ascension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
    const angle = (280.46061837 + 360.98564736629 * days + longitude) * rad - ascension;
    const lat = latitude * rad;
    const altitudeSin = Math.sin(lat) * Math.sin(declination)
      + Math.cos(lat) * Math.cos(declination) * Math.cos(angle);
    // Upper limb at the horizon, including standard atmospheric refraction.
    return altitudeSin >= Math.sin(-0.833 * rad) ? 'light' : 'dark';
  }
  return { RULES, daylightTheme, normalizeCart, totals, normalizePhone };
});
