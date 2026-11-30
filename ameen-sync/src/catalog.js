'use strict';
// بيقرأ المواد والأسعار والكميات من الأمين وبيحوّلها لشكل موحّد سهل لأي متجر.

const { PRICE_TYPES, COST_TYPES, SPEC_FIELDS, resolveColumns } = require('./schema');

const NULL_GUID = '00000000-0000-0000-0000-000000000000';

const g = (v) => {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase();
  return !s || s === NULL_GUID ? null : s;
};
const str = (v) => (v == null ? '' : String(v).trim());
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round = (n, d = 6) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

async function readTable(db, kind, tableName, overrides, { optional = false } = {}) {
  const available = tableName ? await db.tableColumns(tableName) : [];
  if (!available.length) {
    if (optional) return { rows: [], map: null, missing: ['(table not found)'] };
    throw new Error(`الجدول ${tableName} مش موجود بقاعدة البيانات. تأكد من اسم القاعدة أو الجدول بـ config.json`);
  }
  const { map, missing } = resolveColumns(kind, available, overrides);
  if (missing.length) {
    if (optional) return { rows: [], map, missing };
    throw new Error(`الجدول ${tableName} ناقصو أعمدة أساسية: ${missing.join(', ')}. فيك تحدد اسمها يدوياً بـ ameen.columns.${kind}`);
  }
  const cols = [...new Set(Object.values(map).filter(Boolean))];
  const raw = await db.selectAll(tableName, cols);
  const rows = raw.map((r) => {
    const o = {};
    for (const [logical, col] of Object.entries(map)) o[logical] = col ? r[col] : undefined;
    return o;
  });
  return { rows, map, missing };
}

async function loadCatalog(db, cfg) {
  const a = cfg.ameen || {};
  const t = {
    materials: 'mt000', stock: 'ms000', stores: 'st000', groups: 'gr000', currencies: 'my000',
    billItems: 'bi000', bills: 'bu000', billTypes: 'bt000', ...(a.tables || {}),
  };
  const ov = a.columns || {};

  const [mat, stock, stores, groups, curr] = [
    await readTable(db, 'materials', t.materials, ov.materials),
    await loadStock(db, a, t, ov),
    await readTable(db, 'stores', t.stores, ov.stores, { optional: true }),
    await readTable(db, 'groups', t.groups, ov.groups, { optional: true }),
    await readTable(db, 'currencies', t.currencies, ov.currencies, { optional: true }),
  ];

  // ---- العملات ----
  let currencies = curr.rows
    .map((c) => ({
      guid: g(c.guid),
      number: num(c.number),
      code: (a.currencyAliases || {})[str(c.code)] || str(c.code) || str(c.name),
      name: str(c.name),
      latinName: str(c.latinName),
      rate: num(c.rate) || 1,
    }))
    .sort((x, y) => x.number - y.number);
  if (!currencies.length) currencies = [{ guid: null, number: 1, code: a.baseCurrencyCode || 'BASE', name: '', latinName: '', rate: 1 }];
  const base =
    currencies.find((c) => a.baseCurrencyCode && c.code === a.baseCurrencyCode) ||
    currencies.find((c) => c.rate === 1) ||
    currencies[0];
  // نسب التحويل نسبةً للعملة الأساسية (إذا العملة الأساسية مش 1)
  const baseRate = base.rate || 1;
  for (const c of currencies) c.rateToBase = c.rate / baseRate;
  const currByGuid = new Map(currencies.map((c) => [c.guid, c]));
  const outCurrencies = a.outputCurrencies && a.outputCurrencies.length
    ? currencies.filter((c) => a.outputCurrencies.includes(c.code))
    : currencies;

  // amountBase: قيمة بالعملة الأساسية -> { SYP: x, USD: y, ... }
  const convert = (amountBase) => {
    const o = {};
    for (const c of outCurrencies) o[c.code] = round(amountBase / c.rateToBase, a.priceDecimals ?? 4);
    return o;
  };

  // ---- المستودعات والمجموعات ----
  const storeList = stores.rows.map((s) => ({ guid: g(s.guid), code: str(s.code), name: str(s.name), latinName: str(s.latinName) }));
  const storeByGuid = new Map(storeList.map((s) => [s.guid, s]));
  const allowedStores = a.stores && a.stores.length ? new Set(a.stores.map(String)) : null;

  const groupList = groups.rows.map((x) => ({ guid: g(x.guid), code: str(x.code), name: str(x.name), latinName: str(x.latinName), parentGuid: g(x.parentGuid) }));
  const groupByGuid = new Map(groupList.map((x) => [x.guid, x]));

  // ---- الكميات حسب المستودع (بالوحدة الأولى) ----
  const stockByMat = new Map();
  for (const s of stock.rows) {
    const mg = g(s.matGuid);
    const st = storeByGuid.get(g(s.storeGuid)) || { guid: g(s.storeGuid), code: str(s.storeGuid), name: '' };
    if (allowedStores && !allowedStores.has(st.code)) continue;
    if (!stockByMat.has(mg)) stockByMat.set(mg, new Map());
    const m = stockByMat.get(mg);
    m.set(st.code, { code: st.code, name: st.name, qty: (m.get(st.code)?.qty || 0) + num(s.qty) });
  }
  const hasStoreStock = stock.source !== 'none';

  // ---- المواد ----
  const pricesInBase = (a.pricesStoredIn || 'base') === 'base';
  // مقارنة الكمية المحسوبة بالمستودعات مع الكمية ببطاقة المادة (mt000.Qty)
  const stockCheck = { source: stock.source, total: 0, matched: 0, samples: [] };
  const products = [];
  for (const m of mat.rows) {
    if (a.excludeHidden !== false && m.hidden != null && num(m.hidden) !== 0 && m.hidden !== false) continue;
    const guid = g(m.guid);
    if (!guid) continue;

    const mc = currByGuid.get(g(m.currencyGuid)) || base;
    // سعر صرف المادة: إما المسجّل بالمادة نفسها أو سعر العملة الحالي
    const matRateToBase = a.useMaterialRate && num(m.currencyVal) > 0 ? num(m.currencyVal) / baseRate : mc.rateToBase;
    const toBase = (raw) => (pricesInBase ? raw : raw * matRateToBase);

    const unitDefs = [
      { index: 1, name: str(m.unit1), factor: 1, barcode: str(m.barcode1) },
      { index: 2, name: str(m.unit2), factor: num(m.unit2Fact), barcode: str(m.barcode2) },
      { index: 3, name: str(m.unit3), factor: num(m.unit3Fact), barcode: str(m.barcode3) },
    ].filter((u) => u.index === 1 || (u.name && u.factor > 0));

    const stores = stockByMat.get(guid);
    const byStore = stores ? [...stores.values()].map((s) => ({ ...s, qty: round(s.qty) })) : [];
    const totalQty = hasStoreStock ? byStore.reduce((s, x) => s + x.qty, 0) : num(m.qty);
    stockCheck.total++;
    if (hasStoreStock && m.qty != null && Math.abs(totalQty - num(m.qty)) < 0.001) stockCheck.matched++;
    else if (hasStoreStock && m.qty != null && stockCheck.samples.length < 10) stockCheck.samples.push({ code: str(m.code), cardQty: round(num(m.qty)), computed: round(totalQty) });

    const units = unitDefs.map((u) => {
      const prices = {};
      for (const type of Object.keys(PRICE_TYPES)) {
        let raw = num(m[`${type}${u.index}`]);
        if (!raw && u.index > 1 && a.deriveMissingUnitPrices !== false) raw = num(m[`${type}1`]) * u.factor;
        if (!raw && a.includeZeroPrices === false) continue;
        prices[type] = convert(toBase(raw));
      }
      return {
        index: u.index,
        name: u.name,
        factor: u.factor,
        barcode: u.barcode || null,
        prices,
        stock: {
          total: round(totalQty / u.factor),
          byStore: Object.fromEntries(byStore.map((s) => [s.code, round(s.qty / u.factor)])),
        },
      };
    });

    const grp = groupByGuid.get(g(m.groupGuid));
    const specs = {};
    for (const k of Object.keys(SPEC_FIELDS)) if (str(m[k])) specs[k] = str(m[k]);

    const p = {
      guid,
      number: num(m.number),
      code: str(m.code),
      name: str(m.name),
      latinName: str(m.latinName),
      barcodes: [...new Set([m.barcode1, m.barcode2, m.barcode3].map(str).filter(Boolean))],
      group: grp ? { code: grp.code, name: grp.name } : null,
      currency: { code: mc.code, name: mc.name, rate: mc.rate },
      defaultUnit: num(m.defUnit) || 1,
      units,
      stock: { total: round(totalQty), unit: units[0].name, byStore },
      specs,
    };
    if (a.exposeCost) {
      p.cost = {};
      for (const k of Object.keys(COST_TYPES)) if (m[k] != null) p.cost[k] = convert(toBase(num(m[k])));
    }
    products.push(p);
  }

  return {
    products,
    stores: storeList.filter((s) => !allowedStores || allowedStores.has(s.code)),
    groups: groupList.map(({ guid, ...x }) => ({ ...x, parentCode: groupByGuid.get(x.parentGuid)?.code || null })).map(({ parentGuid, ...x }) => x),
    currencies: currencies.map(({ guid, rateToBase, ...c }) => ({ ...c, isBase: guid === base.guid && c.code === base.code })),
    baseCurrency: base.code,
    columnMaps: { materials: mat.map, stock: stock.map, stores: stores.map, groups: groups.map, currencies: curr.map },
    stockCheck,
    warnings: [
      ...stock.warnings,
      ...(curr.missing.length ? [`جدول العملات (${t.currencies}) مش متاح: ${curr.missing.join(', ')}`] : []),
    ],
  };
}

// مصدر الكميات حسب المستودع (ameen.stockSource):
//   "auto"  — ms000 إذا موجود وفيه بيانات، وإلا من الفواتير
//   "ms000" — جدول كميات المواد بالمستودعات
//   "bills" — مجموع الفواتير المرحّلة: إدخال (+) وإخراج (-) لكل مادة بكل مستودع
//   "none"  — بس الكمية الإجمالية من بطاقة المادة (mt000.Qty) بدون تفصيل مستودعات
async function loadStock(db, a, t, ov) {
  const mode = a.stockSource || 'auto';
  const warnings = [];
  if (mode === 'none') return { rows: [], map: null, missing: [], source: 'none', warnings };
  if (mode === 'auto' || mode === 'ms000') {
    const r = await readTable(db, 'stock', t.stock, ov.stock, { optional: true });
    if (!r.missing.length && (r.rows.length || mode === 'ms000')) return { ...r, source: 'ms000', warnings };
    if (mode === 'ms000') {
      warnings.push(`جدول الكميات ${t.stock} مش متاح: ${r.missing.join(', ')} — الكمية من بطاقة المادة بس`);
      return { rows: [], map: r.map, missing: r.missing, source: 'none', warnings };
    }
  }
  if (!db.stockFromBills) {
    warnings.push('حساب الكميات من الفواتير مش مدعوم بهالاتصال — الكمية من بطاقة المادة بس');
    return { rows: [], map: null, missing: [], source: 'none', warnings };
  }
  try {
    const rows = await db.stockFromBills({ items: t.billItems, bills: t.bills, types: t.billTypes, includeUnposted: !!a.includeUnposted });
    return { rows, map: null, missing: [], source: 'bills', warnings };
  } catch (e) {
    warnings.push(`ما قدرت أحسب الكميات من الفواتير (${e.message}) — الكمية من بطاقة المادة بس`);
    return { rows: [], map: null, missing: [], source: 'none', warnings };
  }
}

// يحسب الكميات لمجموعة مستودعات محددة (مثلاً متجر بيبيع من مستودع واحد)
function stockForStores(product, storeCodes) {
  if (!storeCodes || !storeCodes.length) return product.stock.total;
  const set = new Set(storeCodes.map(String));
  return round(product.stock.byStore.filter((s) => set.has(s.code)).reduce((a, s) => a + s.qty, 0));
}

module.exports = { loadCatalog, stockForStores, round };
