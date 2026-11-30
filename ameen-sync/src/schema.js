'use strict';
// تعريف أعمدة جداول الأمين بشكل "منطقي" مع أسماء محتملة لكل عمود.
// نسخ الأمين بتختلف شوي بأسماء الأعمدة، فالبرنامج بيكتشف الأعمدة الموجودة فعلياً
// وبياخد أول اسم موجود. وفيك تفرض اسم عمود معين من config.json (ameen.columns).

const PRICE_TYPES = {
  whole: { col: 'Whole', label: 'جملة' },
  half: { col: 'Half', label: 'نصف جملة' },
  retail: { col: 'Retail', label: 'مفرق' },
  endUser: { col: 'EndUser', label: 'مستهلك' },
  export: { col: 'Export', label: 'تصدير' },
  vendor: { col: 'Vendor', label: 'موزع' },
};

// أسعار الكلفة: ما بتطلع بالـ API إلا إذا فعّلت ameen.exposeCost
const COST_TYPES = {
  avgPrice: ['AvgPrice'],
  lastPrice: ['LastPrice'],
  maxPrice: ['MaxPrice'],
};

const SPEC_FIELDS = {
  spec: ['Spec'],
  dim: ['Dim'],
  origin: ['Origin'],
  company: ['Company'],
  color: ['Color'],
  provenance: ['Provenance'],
  quality: ['Quality'],
  model: ['Model'],
  pos: ['Pos'],
};

function materialFields() {
  const f = {
    guid: ['GUID'],
    number: ['Number'],
    code: ['Code'],
    name: ['Name'],
    latinName: ['LatinName'],
    barcode1: ['BarCode', 'BarCode1'],
    barcode2: ['BarCode2'],
    barcode3: ['BarCode3'],
    unit1: ['Unity', 'Unit1', 'Unit'],
    unit2: ['Unit2'],
    unit3: ['Unit3'],
    unit2Fact: ['Unit2Fact'],
    unit3Fact: ['Unit3Fact'],
    defUnit: ['DefUnit'],
    groupGuid: ['GroupGUID'],
    currencyGuid: ['CurrencyGUID'],
    currencyVal: ['CurrencyVal'],
    qty: ['Qty'],
    hidden: ['bHide', 'IsHidden', 'Hide'],
  };
  for (const [key, { col }] of Object.entries(PRICE_TYPES)) {
    f[`${key}1`] = [col, `${col}1`];
    f[`${key}2`] = [`${col}2`];
    f[`${key}3`] = [`${col}3`];
  }
  Object.assign(f, COST_TYPES, SPEC_FIELDS);
  return f;
}

const FIELDS = {
  materials: materialFields(),
  stock: { matGuid: ['MatGUID'], storeGuid: ['StoreGUID'], qty: ['Qty'] },
  stores: { guid: ['GUID'], code: ['Code'], name: ['Name'], latinName: ['LatinName'] },
  groups: { guid: ['GUID'], code: ['Code'], name: ['Name'], latinName: ['LatinName'], parentGuid: ['ParentGUID'] },
  currencies: { guid: ['GUID'], number: ['Number'], code: ['Code'], name: ['Name'], latinName: ['LatinName'], rate: ['CurrencyVal'] },
};

const REQUIRED = {
  materials: ['guid', 'code', 'name'],
  stock: ['matGuid', 'storeGuid', 'qty'],
  stores: ['guid'],
  groups: ['guid'],
  currencies: ['guid', 'rate'],
};

// available: أسماء الأعمدة الموجودة فعلياً بالجدول
// يرجّع { logical: actualColumnName | null }
function resolveColumns(kind, available, overrides = {}) {
  const byLower = new Map(available.map((c) => [c.toLowerCase(), c]));
  const out = {};
  for (const [logical, candidates] of Object.entries(FIELDS[kind])) {
    const list = overrides[logical] ? [overrides[logical]] : candidates;
    out[logical] = null;
    for (const cand of list) {
      const hit = byLower.get(String(cand).toLowerCase());
      if (hit) { out[logical] = hit; break; }
    }
  }
  const missing = REQUIRED[kind].filter((k) => !out[k]);
  return { map: out, missing };
}

module.exports = { PRICE_TYPES, COST_TYPES, SPEC_FIELDS, FIELDS, REQUIRED, resolveColumns };
