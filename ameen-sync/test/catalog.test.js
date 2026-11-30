'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadCatalog } = require('../src/catalog');
const { fakeDb, makeTables, addBills } = require('./fixtures');

const cfg = (ameen = {}) => ({ ameen });

test('المواد: الوحدات والأسعار بكل العملات والكميات حسب المستودع', async () => {
  const c = await loadCatalog(fakeDb(), cfg());
  assert.equal(c.baseCurrency, 'SYP');
  assert.deepEqual(c.currencies.map((x) => x.isBase), [true, false]);
  assert.equal(c.products.length, 2, 'المادة المخفية لازم تنشال');
  const a = c.products.find((p) => p.code === 'A100');
  assert.deepEqual(a.barcodes, ['6291001', '6291002']);
  assert.deepEqual(a.group, { code: '101', name: 'مساحيق' });
  assert.equal(a.currency.code, 'USD');
  assert.equal(a.units.length, 2);
  const [u1, u2] = a.units;
  assert.deepEqual(u1.prices.retail, { SYP: 30000, USD: 3 });
  assert.deepEqual(u1.prices.whole, { SYP: 25000, USD: 2.5 });
  // سعر الكرتونة الجملة مسجّل، والمفرق مشتق من سعر القطعة × 12
  assert.deepEqual(u2.prices.whole, { SYP: 290000, USD: 29 });
  assert.deepEqual(u2.prices.retail, { SYP: 360000, USD: 36 });
  assert.equal(a.stock.total, 270);
  assert.deepEqual(a.stock.byStore.map((s) => [s.code, s.qty]), [['01', 240], ['02', 30]]);
  assert.equal(u2.stock.total, 22.5);
  assert.deepEqual(u2.stock.byStore, { '01': 20, '02': 2.5 });
  assert.equal(a.specs.origin, 'سوريا');
  assert.equal(a.cost, undefined, 'الكلفة مخفية افتراضياً');
});

test('أسعار مخزنة بعملة المادة + إظهار الكلفة + فلترة العملات والمستودعات', async () => {
  const t = makeTables();
  t.mt000.rows[0].Retail = 3; // 3 دولار
  const c = await loadCatalog(fakeDb(t), cfg({ pricesStoredIn: 'material', outputCurrencies: ['USD'], exposeCost: true, stores: ['02'] }));
  const a = c.products.find((p) => p.code === 'A100');
  assert.deepEqual(a.units[0].prices.retail, { USD: 3 });
  assert.ok(a.cost.avgPrice.USD > 0);
  assert.equal(a.stock.total, 30);
  assert.deepEqual(c.stores.map((s) => s.code), ['02']);
});

test('بيشتغل حتى لو ms000 و my000 والفواتير مش موجودين', async () => {
  const t = makeTables();
  delete t.ms000;
  delete t.my000;
  const c = await loadCatalog(fakeDb(t), cfg({ baseCurrencyCode: 'SYP' }));
  const a = c.products.find((p) => p.code === 'A100');
  assert.equal(a.stock.total, 270, 'بياخد Qty من mt000');
  assert.deepEqual(a.stock.byStore, []);
  assert.deepEqual(a.units[0].prices.retail, { SYP: 30000 });
  assert.equal(c.stockCheck.source, 'none');
  assert.equal(c.warnings.length, 2);
});

test('الكميات من الفواتير: إدخال وإخراج وهدايا، والمرحّل بس، ومقارنة مع بطاقة المادة', async () => {
  const t = addBills(makeTables());
  delete t.ms000; // auto -> bills
  const c = await loadCatalog(fakeDb(t), cfg());
  assert.equal(c.stockCheck.source, 'bills');
  const a = c.products.find((p) => p.code === 'A100');
  // 01: 290+10-60 = 240 ، 02: 30
  assert.deepEqual(a.stock.byStore.map((s) => [s.code, s.qty]), [['01', 240], ['02', 30]]);
  assert.equal(a.units[1].stock.byStore['01'], 20);
  assert.equal(c.stockCheck.matched, 2, 'الكميات مطابقة لـ mt000.Qty');
  // مع الفواتير غير المرحّلة: 240-999
  const c2 = await loadCatalog(fakeDb(t), cfg({ includeUnposted: true }));
  assert.equal(c2.products.find((p) => p.code === 'A100').stock.byStore[0].qty, -759);
  assert.equal(c2.stockCheck.matched, 1);
  assert.equal(c2.stockCheck.samples[0].code, 'A100');
  // فرض الفواتير حتى لو ms000 موجود
  const c3 = await loadCatalog(fakeDb(addBills(makeTables())), cfg({ stockSource: 'bills' }));
  assert.equal(c3.stockCheck.source, 'bills');
});

test('أسماء أعمدة مختلفة عبر columns override', async () => {
  const t = makeTables();
  t.mt000.cols = t.mt000.cols.map((x) => (x === 'Unity' ? 'UnitName1' : x));
  for (const r of t.mt000.rows) { r.UnitName1 = r.Unity; delete r.Unity; }
  const c = await loadCatalog(fakeDb(t), cfg({ columns: { materials: { unit1: 'UnitName1' } } }));
  assert.equal(c.products[0].units[0].name, 'قطعة');
});

test('خطأ واضح إذا جدول المواد ناقص', async () => {
  await assert.rejects(loadCatalog(fakeDb({}), cfg()), /mt000/);
});
