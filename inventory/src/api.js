// واجهة API لبرنامج الجرد (Cloudflare Worker + D1)
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const rnd = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const csvCell = (v) => { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const csv = (rows, bom) => (bom ? '\ufeff' : '') + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

async function store(env, id) {
  if (!id) return null;
  return env.DB.prepare('SELECT * FROM stores WHERE id = ?').bind(id).first();
}
async function adminStore(env, id, key) {
  const s = await store(env, id);
  return s && key && s.admin_key === key ? s : null;
}

export async function api(req, env, path) {
  const url = new URL(req.url);
  const q = url.searchParams;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  // إنشاء جرد/محل جديد
  if (path === '/api/store' && req.method === 'POST') {
    const id = rnd(8), admin_key = rnd(20), export_key = rnd(16);
    const name = String(body.name || 'محلي').slice(0, 80);
    await env.DB.prepare('INSERT INTO stores (id, name, admin_key, export_key, created) VALUES (?,?,?,?,?)')
      .bind(id, name, admin_key, export_key, new Date().toISOString()).run();
    return J({ ok: true, id, name, admin_key, export_key });
  }

  // دليل المواد (للموظف)
  if (path === '/api/products' && req.method === 'GET') {
    const s = await store(env, q.get('store'));
    if (!s) return J({ ok: false, error: 'رابط الجرد غير صحيح' }, 404);
    const r = await env.DB.prepare('SELECT barcode, name FROM products WHERE store_id = ?').bind(s.id).raw();
    return J({ ok: true, name: s.name, products: r });
  }

  // رفع دليل المواد (للمدير)
  if (path === '/api/products' && req.method === 'POST') {
    const s = await adminStore(env, body.store, body.key);
    if (!s) return J({ ok: false, error: 'غير مصرح' }, 403);
    const list = (body.products || []).map(([c, n]) => [String(c ?? '').trim(), String(n ?? '').trim().slice(0, 200)]).filter(([c]) => c && c.length <= 64);
    const stmts = [];
    if (body.replace) stmts.push(env.DB.prepare('DELETE FROM products WHERE store_id = ?').bind(s.id));
    const ins = env.DB.prepare('INSERT INTO products (store_id, barcode, name) VALUES (?,?,?) ON CONFLICT(store_id, barcode) DO UPDATE SET name = excluded.name');
    for (const [c, n] of list) stmts.push(ins.bind(s.id, c, n));
    for (let i = 0; i < stmts.length; i += 500) await env.DB.batch(stmts.slice(i, i + 500));
    const total = await env.DB.prepare('SELECT COUNT(*) n FROM products WHERE store_id = ?').bind(s.id).first('n');
    return J({ ok: true, added: list.length, total });
  }

  // استقبال الجرد من الموظفين
  if (path === '/api/counts' && req.method === 'POST') {
    const s = await store(env, body.store);
    if (!s) return J({ ok: false, error: 'رابط الجرد غير صحيح' }, 404);
    const entries = (body.entries || []).slice(0, 200);
    const ins = env.DB.prepare('INSERT OR IGNORE INTO counts (id, store_id, barcode, name, qty, employee, branch, time) VALUES (?,?,?,?,?,?,?,?)');
    const emp = String(body.employee || '').slice(0, 60), br = String(body.branch || '').slice(0, 60);
    const stmts = entries.map((e) => ins.bind(String(e.id).slice(0, 40), s.id, String(e.barcode).slice(0, 64), String(e.name || '').slice(0, 200), Number(e.qty) || 0, emp, br, String(e.time).slice(0, 40)));
    if (stmts.length) await env.DB.batch(stmts);
    return J({ ok: true, saved: entries.map((e) => e.id) });
  }

  // لوحة المدير
  if (path === '/api/admin' && req.method === 'GET') {
    const s = await adminStore(env, q.get('store'), q.get('key'));
    if (!s) return J({ ok: false, error: 'غير مصرح' }, 403);
    const [p, c, recent, emps] = await env.DB.batch([
      env.DB.prepare('SELECT COUNT(*) n FROM products WHERE store_id = ?').bind(s.id),
      env.DB.prepare('SELECT COUNT(*) n, COUNT(DISTINCT barcode) items, COALESCE(SUM(qty),0) pieces FROM counts WHERE store_id = ?').bind(s.id),
      env.DB.prepare('SELECT barcode, name, qty, employee, branch, time FROM counts WHERE store_id = ? ORDER BY time DESC LIMIT 50').bind(s.id),
      env.DB.prepare('SELECT employee, COUNT(*) n FROM counts WHERE store_id = ? GROUP BY employee ORDER BY n DESC').bind(s.id),
    ]);
    return J({ ok: true, name: s.name, export_key: s.export_key, products: p.results[0].n, counts: c.results[0], recent: recent.results, employees: emps.results });
  }

  if (path === '/api/clear' && req.method === 'POST') {
    const s = await adminStore(env, body.store, body.key);
    if (!s) return J({ ok: false, error: 'غير مصرح' }, 403);
    await env.DB.prepare('DELETE FROM counts WHERE store_id = ?').bind(s.id).run();
    return J({ ok: true });
  }

  if (path === '/api/rename' && req.method === 'POST') {
    const s = await adminStore(env, body.store, body.key);
    if (!s) return J({ ok: false, error: 'غير مصرح' }, 403);
    await env.DB.prepare('UPDATE stores SET name = ? WHERE id = ?').bind(String(body.name || '').slice(0, 80), s.id).run();
    return J({ ok: true });
  }

  // تصدير CSV — لغوغل شيت عبر IMPORTDATA أو للتنزيل
  if (path === '/api/export') {
    const s = await store(env, q.get('store'));
    const k = q.get('key');
    if (!s || !k || (k !== s.export_key && k !== s.admin_key)) return new Response('unauthorized', { status: 403 });
    const type = q.get('type') || 'rows';
    let rows;
    if (type === 'summary') {
      const r = await env.DB.prepare(`SELECT c.barcode, COALESCE(p.name, c.name) name, c.total
        FROM (SELECT barcode, MAX(name) name, SUM(qty) total FROM counts WHERE store_id = ?1 GROUP BY barcode) c
        LEFT JOIN products p ON p.store_id = ?1 AND p.barcode = c.barcode ORDER BY name`).bind(s.id).raw();
      rows = [['الباركود', 'اسم المادة', 'المجموع'], ...r];
      if (q.get('all') === '1') { // إضافة المواد غير المعدودة بقيمة صفر
        const seen = new Set(r.map((x) => x[0]));
        const rest = await env.DB.prepare('SELECT barcode, name FROM products WHERE store_id = ? ORDER BY name').bind(s.id).raw();
        rest.forEach(([bc, n]) => { if (!seen.has(bc)) rows.push([bc, n, 0]); });
      }
    } else {
      const r = await env.DB.prepare('SELECT time, barcode, name, qty, employee, branch FROM counts WHERE store_id = ? ORDER BY time').bind(s.id).raw();
      rows = [['التاريخ والوقت', 'الباركود', 'اسم المادة', 'العدد', 'الموظف', 'الفرع'],
        ...r.map(([t, b, n, qt, e, br]) => [String(t).replace('T', ' ').slice(0, 16), b, n, qt, e, br])];
    }
    const dl = q.get('download');
    return new Response(csv(rows, !!dl), { headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
      ...(dl ? { 'content-disposition': `attachment; filename="jard-${type}.csv"` } : {}) } });
  }

  return J({ ok: false, error: 'not found' }, 404);
}
