'use strict';
// واجهة API للقراءة. المتجر بيقرأ من النسخة المخزنة بالذاكرة، مش مباشرة من قاعدة الأمين،
// فما في أي ضغط على السيرفر تبع الأمين مهما كتر عدد الطلبات.

const http = require('http');
const crypto = require('crypto');
const { stockForStores } = require('./catalog');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function viewProduct(p, q) {
  const stores = q.get('stores') ? q.get('stores').split(',').map((s) => s.trim()).filter(Boolean) : null;
  const currency = q.get('currency');
  let out = p;
  if (stores) {
    const set = new Set(stores);
    const total = stockForStores(p, stores);
    out = {
      ...out,
      stock: { ...p.stock, total, byStore: p.stock.byStore.filter((s) => set.has(s.code)) },
      units: p.units.map((u) => ({
        ...u,
        stock: {
          total: Math.round((total / u.factor) * 1e6) / 1e6,
          byStore: Object.fromEntries(Object.entries(u.stock.byStore).filter(([k]) => set.has(k))),
        },
      })),
    };
  }
  if (currency) {
    out = {
      ...out,
      units: out.units.map((u) => ({
        ...u,
        prices: Object.fromEntries(Object.entries(u.prices).map(([k, v]) => [k, { [currency]: v[currency] }])),
      })),
    };
  }
  return out;
}

function createServer(engine, apiCfg = {}) {
  const keys = (apiCfg.apiKeys || []).filter(Boolean);
  if (!keys.length) throw new Error('لازم تحط مفتاح واحد على الأقل بـ api.apiKeys');
  const { store } = engine;

  const send = (res, code, body, headers = {}) => {
    const data = JSON.stringify(body);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(apiCfg.cors ? { 'Access-Control-Allow-Origin': apiCfg.cors === true ? '*' : apiCfg.cors, 'Access-Control-Allow-Headers': 'X-API-Key, Authorization' } : {}),
      ...headers,
    });
    res.end(data);
  };

  const authed = (req, q) => {
    const h = req.headers['x-api-key'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || q.get('key');
    return h && keys.some((k) => safeEqual(k, h));
  };

  return http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://local');
      const q = u.searchParams;
      const p = u.pathname.replace(/\/+$/, '') || '/';

      if (req.method === 'OPTIONS') return send(res, 204, {});
      if (p === '/health') {
        const s = engine.status();
        return send(res, s.lastRefresh ? 200 : 503, { ok: !!s.lastRefresh && !s.lastError, lastRefresh: s.lastRefresh, lastError: s.lastError, products: s.products });
      }
      if (!p.startsWith('/api')) return send(res, 404, { error: 'not_found' });
      if (!authed(req, q)) return send(res, 401, { error: 'unauthorized', message: 'حط المفتاح بالهيدر X-API-Key' });

      if (req.method === 'POST' && p === '/api/refresh') {
        const diff = await engine.refresh();
        return send(res, 200, { ok: true, ...diff, changed: diff.changed.length, deleted: diff.deleted.length });
      }
      if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' });
      if (p === '/api/status') return send(res, 200, engine.status());

      const cat = store.catalog;
      if (!cat) return send(res, 503, { error: 'not_ready', message: 'لسا ما خلصت أول قراءة من الأمين', lastError: store.lastError });

      if (p === '/api/stores') return send(res, 200, { stores: cat.stores });
      if (p === '/api/groups') return send(res, 200, { groups: cat.groups });
      if (p === '/api/currencies') return send(res, 200, { base: cat.baseCurrency, currencies: cat.currencies });

      if (p === '/api/changes') {
        const ch = store.changesSince(q.get('since'));
        const limit = Math.min(Number(q.get('limit')) || 500, 2000);
        const page = ch.entries.slice(0, limit);
        const hasMore = ch.entries.length > limit;
        // إذا hasMore، كمّل بطلب تاني since=next
        const next = hasMore ? page[page.length - 1].version : ch.seq;
        return send(res, 200, {
          since: ch.since,
          next,
          hasMore,
          products: page.filter((e) => !e.deleted).map((e) => ({ ...viewProduct(e.product, q), version: e.version })),
          deleted: page.filter((e) => e.deleted).map((e) => e.guid),
        });
      }

      if (p === '/api/products') {
        let list = cat.products;
        const search = (q.get('q') || '').trim().toLowerCase();
        if (search) {
          list = list.filter((x) => x.code.toLowerCase().includes(search) || x.name.toLowerCase().includes(search) || x.latinName.toLowerCase().includes(search) || x.barcodes.some((b) => b.toLowerCase() === search));
        }
        if (q.get('group')) list = list.filter((x) => x.group && x.group.code === q.get('group'));
        let view = list.map((x) => viewProduct(x, q));
        if (q.get('inStock') === '1') view = view.filter((x) => x.stock.total > 0);
        const limit = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 1000);
        const page = Math.max(Number(q.get('page')) || 1, 1);
        return send(res, 200, {
          seq: store.seq,
          total: view.length,
          page,
          pages: Math.ceil(view.length / limit),
          products: view.slice((page - 1) * limit, page * limit),
        });
      }

      const m = p.match(/^\/api\/products\/(.+)$/);
      if (m) {
        const prod = store.find(decodeURIComponent(m[1]));
        if (!prod) return send(res, 404, { error: 'not_found' });
        return send(res, 200, { ...viewProduct(prod, q), version: store.versionOf(prod.guid) });
      }

      return send(res, 404, { error: 'not_found' });
    } catch (e) {
      send(res, 500, { error: 'server_error', message: e.message });
    }
  });
}

module.exports = { createServer, viewProduct };
