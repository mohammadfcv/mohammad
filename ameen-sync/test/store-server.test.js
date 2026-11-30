'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEngine } = require('../src/engine');
const { createServer } = require('../src/server');
const { fakeDb, makeTables } = require('./fixtures');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ameen-'));

test('الإصدارات: بس المواد المتغيرة بتاخد إصدار جديد، والحذف بينسجل', async () => {
  const dir = tmp();
  const tables = makeTables();
  const eng = createEngine({ stateDir: dir, ameen: {} }, { db: fakeDb(tables), log: () => {} });
  const d1 = await eng.refresh();
  assert.equal(d1.changed.length, 2);
  const d2 = await eng.refresh();
  assert.equal(d2.changed.length, 0);
  tables.ms000.rows[2].Qty = 7;
  const d3 = await eng.refresh();
  assert.equal(d3.changed.length, 1);
  const ch = eng.store.changesSince(d2.seq);
  assert.equal(ch.entries.length, 1);
  assert.equal(ch.entries[0].product.code, 'B200');
  tables.mt000.rows.splice(1, 1);
  const d4 = await eng.refresh();
  assert.equal(d4.deleted.length, 1);
  // الحالة بتنحفظ وبترجع بعد إعادة التشغيل
  const eng2 = createEngine({ stateDir: dir, ameen: {} }, { db: fakeDb(tables), log: () => {} });
  assert.equal(eng2.store.seq, d4.seq);
});

test('الـ API: مفتاح، بحث، مستودعات، عملة، تغييرات', async (t) => {
  const tables = makeTables();
  const eng = createEngine({ stateDir: tmp(), ameen: {} }, { db: fakeDb(tables), log: () => {} });
  await eng.refresh();
  const srv = createServer(eng, { apiKeys: ['k1'] });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;
  const get = (p, key = 'k1') => fetch(base + p, { headers: key ? { 'X-API-Key': key } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));

  assert.equal((await get('/health', null)).status, 200);
  assert.equal((await get('/api/products', null)).status, 401);
  assert.equal((await get('/api/products', 'wrong')).status, 401);

  const all = await get('/api/products');
  assert.equal(all.body.total, 2);
  assert.equal((await get('/api/products?q=6291002')).body.products[0].code, 'A100');
  assert.equal((await get('/api/products?group=101')).body.total, 1);

  const one = await get('/api/products/A100?stores=02&currency=USD');
  assert.equal(one.body.stock.total, 30);
  assert.deepEqual(one.body.units[1].prices.retail, { USD: 36 });
  assert.equal(one.body.units[1].stock.total, 2.5);
  assert.equal((await get('/api/products/6291001')).body.code, 'A100');

  assert.equal((await get('/api/currencies')).body.base, 'SYP');
  assert.equal((await get('/api/stores')).body.stores.length, 2);

  const c1 = await get('/api/changes?since=0&limit=1');
  assert.equal(c1.body.products.length, 1);
  assert.equal(c1.body.hasMore, true);
  const c2 = await get(`/api/changes?since=${c1.body.next}`);
  assert.equal(c2.body.products.length, 1);
  assert.equal(c2.body.hasMore, false);
  tables.mt000.rows.splice(1, 1);
  await eng.refresh();
  const c3 = await get(`/api/changes?since=${c2.body.next}`);
  assert.equal(c3.body.deleted.length, 1);
});
