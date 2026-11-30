'use strict';
// قاعدة بيانات وهمية بنفس شكل جداول الأمين، للتجربة بدون SQL Server
const G = (n) => `0000000${n}-AAAA-BBBB-CCCC-000000000000`.slice(-36);

function makeTables() {
  return {
    my000: {
      cols: ['GUID', 'Number', 'Code', 'Name', 'LatinName', 'CurrencyVal'],
      rows: [
        { GUID: G(1), Number: 1, Code: 'SYP', Name: 'ليرة سورية', LatinName: 'Syrian Pound', CurrencyVal: 1 },
        { GUID: G(2), Number: 2, Code: 'USD', Name: 'دولار', LatinName: 'Dollar', CurrencyVal: 10000 },
      ],
    },
    st000: {
      cols: ['GUID', 'Code', 'Name', 'LatinName'],
      rows: [
        { GUID: G(11), Code: '01', Name: 'المستودع الرئيسي', LatinName: '' },
        { GUID: G(12), Code: '02', Name: 'صالة العرض', LatinName: '' },
      ],
    },
    gr000: {
      cols: ['GUID', 'Code', 'Name', 'LatinName', 'ParentGUID'],
      rows: [
        { GUID: G(21), Code: '1', Name: 'منظفات', LatinName: '', ParentGUID: '00000000-0000-0000-0000-000000000000' },
        { GUID: G(22), Code: '101', Name: 'مساحيق', LatinName: '', ParentGUID: G(21) },
      ],
    },
    ms000: {
      cols: ['GUID', 'MatGUID', 'StoreGUID', 'Qty'],
      rows: [
        { GUID: G(31), MatGUID: G(41), StoreGUID: G(11), Qty: 240 },
        { GUID: G(32), MatGUID: G(41), StoreGUID: G(12), Qty: 30 },
        { GUID: G(33), MatGUID: G(42), StoreGUID: G(11), Qty: 5 },
      ],
    },
    mt000: {
      cols: ['GUID', 'Number', 'Code', 'Name', 'LatinName', 'BarCode', 'BarCode2', 'BarCode3', 'Unity', 'Unit2', 'Unit3',
        'Unit2Fact', 'Unit3Fact', 'DefUnit', 'GroupGUID', 'CurrencyGUID', 'CurrencyVal', 'Qty',
        'Whole', 'Half', 'Retail', 'EndUser', 'Export', 'Vendor',
        'Whole2', 'Retail2', 'EndUser2', 'Retail3', 'AvgPrice', 'LastPrice', 'Origin', 'Company', 'bHide', 'SomethingElse'],
      rows: [
        {
          GUID: G(41), Number: 1, Code: 'A100', Name: 'مسحوق غسيل 1كغ', LatinName: 'Detergent 1kg', BarCode: '6291001', BarCode2: '6291002', BarCode3: '',
          Unity: 'قطعة', Unit2: 'كرتونة', Unit3: '', Unit2Fact: 12, Unit3Fact: 0, DefUnit: 1, GroupGUID: G(22), CurrencyGUID: G(2), CurrencyVal: 10000, Qty: 270,
          Whole: 25000, Half: 0, Retail: 30000, EndUser: 32000, Export: 0, Vendor: 0,
          Whole2: 290000, Retail2: 0, EndUser2: 0, Retail3: 0, AvgPrice: 20000, LastPrice: 21000, Origin: 'سوريا', Company: 'شركة X', bHide: 0, SomethingElse: 1,
        },
        {
          GUID: G(42), Number: 2, Code: 'B200', Name: 'صابون', LatinName: '', BarCode: '', BarCode2: '', BarCode3: '',
          Unity: 'قطعة', Unit2: '', Unit3: '', Unit2Fact: 0, Unit3Fact: 0, DefUnit: 1, GroupGUID: null, CurrencyGUID: G(1), CurrencyVal: 1, Qty: 5,
          Whole: 4000, Half: 0, Retail: 5000, EndUser: 0, Export: 0, Vendor: 0,
          Whole2: 0, Retail2: 0, EndUser2: 0, Retail3: 0, AvgPrice: 3000, LastPrice: 3000, Origin: '', Company: '', bHide: 0, SomethingElse: 0,
        },
        {
          GUID: G(43), Number: 3, Code: 'C300', Name: 'مادة مخفية', LatinName: '', BarCode: '', BarCode2: '', BarCode3: '',
          Unity: 'قطعة', Unit2: '', Unit3: '', Unit2Fact: 0, Unit3Fact: 0, DefUnit: 1, GroupGUID: null, CurrencyGUID: G(1), CurrencyVal: 1, Qty: 0,
          Whole: 1, Half: 0, Retail: 1, EndUser: 0, Export: 0, Vendor: 0,
          Whole2: 0, Retail2: 0, EndUser2: 0, Retail3: 0, AvgPrice: 0, LastPrice: 0, Origin: '', Company: '', bHide: 1, SomethingElse: 0,
        },
      ],
    },
  };
}

function fakeDb(tables = makeTables()) {
  return {
    tables,
    async tableColumns(t) { return tables[t] ? tables[t].cols : []; },
    async selectAll(t, cols) {
      for (const c of cols) if (!tables[t].cols.includes(c)) throw new Error(`Invalid column ${c}`);
      return tables[t].rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
    },
    async close() {},
  };
}

module.exports = { makeTables, fakeDb, G };
