'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { loadCatalog } = require('../src/catalog');
const { createWooTarget } = require('../src/targets/woocommerce');
const { createWebhookTarget } = require('../src/targets/webhook');
const { fakeDb, makeTables } = require('./fixtures');

const json = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

function fakeWoo(products) {
  const calls = [];
  const impl = async (url, opts) => {
    const u = new URL(url);
    calls.push({ method: opts.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: opts.body && JSON.parse(opts.body), auth: opts.headers.Authorization });
    if (opts.method === 'GET' && u.pathname.endsWith('/products')) {
      const skus = u.searchParams.get('sku').split(',');
      return json(200, products.filter((p) => skus.includes(p.sku)).map(({ id, sku }) => ({ id, sku })));
    }
    if (u.pathname.endsWith('/products/batch')) {
      const body = JSON.parse(opts.body);
      return json(200, { update: body.update.map((x) => { const p = products.find((y) => y.id === x.id); Object.assign(p, x); return p; }) });
    }
    return json(404, { message: 'no' });
  };
  return { impl, calls, products };
}

test('WooCommerce: بيحدّث السعر والكمية حسب الوحدة والعملة والمستودع، ومرة وحدة بس', async () => {
  const tables = makeTables();
  const woo = fakeWoo([{ id: 7, sku: 'A100' }, { id: 8, sku: 'B200' }]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ameen-'));
  const t = createWooTarget({ name: 'shop', url: 'https://shop.test/', consumerKey: 'ck', consumerSecret: 'cs', currency: 'USD', unit: 2, stores: ['01'] }, { stateDir: dir, fetchImpl: woo.impl, log: () => {} });

  let c = await loadCatalog(fakeDb(tables), {});
  const r1 = await t.push(c.products);
  assert.equal(r1.updated, 2);
  const a = woo.products.find((p) => p.sku === 'A100');
  assert.equal(a.regular_price, '36.00');
  assert.equal(a.stock_quantity, 20); // 240 قطعة / 12 بالمستودع 01
  assert.equal(a.manage_stock, true);
  const b = woo.products.find((p) => p.sku === 'B200');
  assert.equal(b.regular_price, '0.50'); // B200 ما إلها وحدة تانية -> الوحدة الأولى
  assert.match(woo.calls[0].auth, /^Basic /);

  const before = woo.calls.length;
  await t.push(c.products);
  assert.equal(woo.calls.length, before, 'ما في تغيير = ما في طلبات');

  tables.ms000.rows[0].Qty = 120;
  c = await loadCatalog(fakeDb(tables), {});
  const r3 = await t.push(c.products);
  assert.equal(r3.updated, 1);
  assert.equal(a.stock_quantity, 10);
  assert.equal(woo.calls.filter((x) => x.method === 'GET').length, 1, 'الـ IDs محفوظة، ما بيرجع يدوّر');
});

test('WooCommerce: المواد يلي مش بالمتجر بتنعرض، ووضع التجربة ما بيعدّل شي', async () => {
  const woo = fakeWoo([{ id: 7, sku: 'A100' }]);
  const t = createWooTarget({ name: 's', url: 'https://x', consumerKey: 'a', consumerSecret: 'b', currency: 'SYP', dryRun: true }, { fetchImpl: woo.impl, log: () => {} });
  const c = await loadCatalog(fakeDb(), {});
  const r = await t.push(c.products);
  assert.equal(r.missing, 1);
  assert.equal(r.planned, 1);
  assert.equal(woo.calls.filter((x) => x.method === 'POST').length, 0);
});

test('Webhook: بيبعت المتغير بس مع توقيع HMAC', async () => {
  const sent = [];
  const impl = async (url, opts) => { sent.push(opts); return json(200, { ok: true }); };
  const tables = makeTables();
  const t = createWebhookTarget({ name: 'wh', url: 'https://hook.test', secret: 's3' }, { fetchImpl: impl, log: () => {} });
  let c = await loadCatalog(fakeDb(tables), {});
  assert.equal((await t.push(c.products)).sent, 2);
  const sig = crypto.createHmac('sha256', 's3').update(sent[0].body).digest('hex');
  assert.equal(sent[0].headers['X-Ameen-Signature'], `sha256=${sig}`);
  assert.equal((await t.push(c.products)).sent, 0);
  tables.mt000.rows[1].Retail = 6000;
  c = await loadCatalog(fakeDb(tables), {});
  const r = await t.push(c.products);
  assert.equal(r.sent, 1);
  assert.equal(JSON.parse(sent[1].body).products[0].code, 'B200');
});
