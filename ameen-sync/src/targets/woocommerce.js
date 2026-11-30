'use strict';
// مزامنة السعر والكمية مع متجر WooCommerce.
// الربط بين المادة بالأمين والمنتج بالمتجر عن طريق SKU = رمز المادة (أو الباركود).
// ما منعمل إنشاء أو حذف منتجات بالمتجر، بس منحدّث السعر والكمية للمنتجات الموجودة.

const path = require('path');
const { request, chunk } = require('./http');
const { readJson, writeJson } = require('../store');
const { stockForStores } = require('../catalog');

function createWooTarget(t, { stateDir, fetchImpl = globalThis.fetch, log = console.log } = {}) {
  if (!t.url || !t.consumerKey || !t.consumerSecret) throw new Error(`الهدف ${t.name}: لازم url و consumerKey و consumerSecret`);
  const name = t.name || 'woocommerce';
  const base = `${t.url.replace(/\/+$/, '')}/wp-json/wc/v3`;
  const stateFile = stateDir ? path.join(stateDir, `target-${name.replace(/[^\w-]/g, '_')}.json`) : null;
  const state = { skuToId: {}, pushed: {}, missing: [], ...(stateFile ? readJson(stateFile, {}) : {}) };
  const decimals = t.decimals ?? 2;
  const auth = 'Basic ' + Buffer.from(`${t.consumerKey}:${t.consumerSecret}`).toString('base64');

  const call = (method, p, body, query = {}) => {
    const u = new URL(base + p);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const headers = { 'Content-Type': 'application/json', 'User-Agent': 'ameen-sync' };
    if (t.queryStringAuth) {
      u.searchParams.set('consumer_key', t.consumerKey);
      u.searchParams.set('consumer_secret', t.consumerSecret);
    } else headers.Authorization = auth;
    return request(fetchImpl, u.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined });
  };

  // شو لازم يكون بالمتجر لهالمادة
  function desired(p) {
    const sku = t.matchBy === 'barcode' ? p.barcodes[0] : p.code;
    if (!sku) return null;
    const unit = p.units.find((u) => u.index === (t.unit || 1)) || p.units[0];
    const priceOf = (type) => {
      const v = type ? unit.prices[type]?.[t.currency] : undefined;
      return v == null || (v <= 0 && t.skipZeroPrice !== false) ? undefined : v.toFixed(decimals);
    };
    const d = { sku };
    if (t.updatePrice !== false) {
      d.regular_price = priceOf(t.priceType || 'retail');
      if (t.salePriceType) d.sale_price = priceOf(t.salePriceType) ?? '';
    }
    if (t.updateStock !== false) {
      const q = stockForStores(p, t.stores) / unit.factor;
      d.stock_quantity = Math.max(0, Math.floor(q + 1e-9));
    }
    return d;
  }
  const keyOf = (d) => JSON.stringify([d.regular_price, d.sale_price, d.stock_quantity]);

  async function resolveIds(skus) {
    const unknown = skus.filter((s) => !state.skuToId[s]);
    for (const part of chunk(unknown, 50)) {
      const found = await call('GET', '/products', null, { sku: part.join(','), per_page: '100', _fields: 'id,sku' });
      for (const it of found || []) if (it.sku) state.skuToId[it.sku] = it.id;
    }
  }

  async function push(products, { dryRun = false } = {}) {
    const isDry = dryRun || !!t.dryRun;
    const todo = products.map(desired).filter(Boolean).filter((d) => state.pushed[d.sku] !== keyOf(d));
    if (!todo.length) return { target: name, updated: 0, missing: 0, failed: 0 };

    await resolveIds(todo.map((d) => d.sku));
    const missing = todo.filter((d) => !state.skuToId[d.sku]).map((d) => d.sku);
    const ready = todo.filter((d) => state.skuToId[d.sku]);
    state.missing = missing.slice(0, 500);

    let updated = 0;
    let failed = 0;
    for (const part of chunk(ready, 100)) {
      const update = part.map((d) => {
        const u = { id: state.skuToId[d.sku] };
        if (d.regular_price !== undefined) u.regular_price = d.regular_price;
        if (d.sale_price !== undefined) u.sale_price = d.sale_price;
        if (d.stock_quantity !== undefined) {
          u.manage_stock = true;
          u.stock_quantity = d.stock_quantity;
        }
        return u;
      });
      if (isDry) {
        for (const u of update) log(`[${name}] (تجربة) ${part.find((d) => state.skuToId[d.sku] === u.id).sku}: ${JSON.stringify(u)}`);
        continue;
      }
      const res = await call('POST', '/products/batch', { update });
      const results = res?.update || [];
      for (const d of part) {
        const r = results.find((x) => x.id === state.skuToId[d.sku]);
        if (r && !r.error) {
          state.pushed[d.sku] = keyOf(d);
          updated++;
        } else {
          failed++;
          if (r?.error?.code === 'woocommerce_rest_product_invalid_id') delete state.skuToId[d.sku];
          log(`[${name}] فشل تحديث ${d.sku}: ${r?.error?.message || 'ما رجع رد'}`);
        }
      }
    }
    if (stateFile) writeJson(stateFile, state);
    if (missing.length) log(`[${name}] ${missing.length} مادة ما إلها منتج بالمتجر بنفس الـ SKU (أول كم وحدة: ${missing.slice(0, 10).join(', ')})`);
    return { target: name, updated, missing: missing.length, failed, dryRun: isDry, planned: isDry ? ready.length : undefined };
  }

  return { name, type: 'woocommerce', push, desired, status: () => ({ name, type: 'woocommerce', linked: Object.keys(state.skuToId).length, missing: state.missing }) };
}

module.exports = { createWooTarget };
