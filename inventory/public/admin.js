(() => {
  const $ = (id) => document.getElementById(id);
  const LS = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toast = (msg, ms = 2400) => {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
  };
  const copy = async (text, msg = 'تم النسخ ✔') => {
    try { await navigator.clipboard.writeText(text); toast(msg); }
    catch { prompt('انسخ:', text); }
  };

  // رابط الإدارة: admin.html#store=ID&key=KEY
  if (location.hash.length > 1) {
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('store') && h.get('key')) {
      LS.set('admin', { store: h.get('store'), key: h.get('key') });
      const cfg = LS.get('cfg', {}); if (cfg.store !== h.get('store')) { cfg.store = h.get('store'); localStorage.removeItem('products'); }
      LS.set('cfg', cfg);
    }
    history.replaceState(null, '', location.pathname);
  }
  const admin = LS.get('admin', null);
  if (!admin) { $('noAdmin').hidden = false; return; }
  $('panel').hidden = false;

  const origin = location.origin;
  const empLink = `${origin}/#store=${admin.store}`;
  const adminLink = `${origin}/admin.html#store=${admin.store}&key=${admin.key}`;
  $('empLink').textContent = empLink;
  $('copyEmp').onclick = () => copy(empLink);
  $('waEmp').onclick = () => { location.href = 'https://wa.me/?text=' + encodeURIComponent('رابط برنامج الجرد 📦\nافتحه واكتب اسمك وابدأ المسح:\n' + empLink); };
  $('copyAdmin').onclick = () => copy(adminLink, 'تم نسخ رابط الإدارة — احفظه بمكان آمن');

  async function load() {
    try {
      const j = await (await fetch(`/api/admin?store=${admin.store}&key=${admin.key}`, { cache: 'no-store' })).json();
      if (!j.ok) { toast(j.error); return; }
      $('storeName').textContent = j.name; $('rename').value = j.name;
      document.title = 'لوحة الإدارة — ' + j.name;
      $('stP').textContent = j.products; $('stI').textContent = j.counts.items; $('stQ').textContent = +j.counts.pieces;
      const ex = (type, extra = '') => `${origin}/api/export?store=${admin.store}&key=${j.export_key}&type=${type}${extra}`;
      $('fRows').textContent = `=IMPORTDATA("${ex('rows')}")`;
      $('fSum').textContent = `=IMPORTDATA("${ex('summary', '&all=1')}")`;
      $('dlRows').href = ex('rows', '&download=1');
      $('dlSum').href = ex('summary', '&all=1&download=1');
      $('emps').textContent = j.employees.length ? 'الموظفين: ' + j.employees.map((e) => `${e.employee || '؟'} (${e.n})`).join('، ') : '';
      $('recent').innerHTML = j.recent.map((r) => `<li><span>${esc(r.name || r.barcode)}<small>${esc(r.employee)} · ${new Date(r.time).toLocaleString('ar', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'numeric' })}</small></span><b>${r.qty}</b></li>`).join('')
        || '<li class="muted">لا يوجد إدخالات بعد</li>';
    } catch { toast('تعذر الاتصال'); }
  }
  $('refresh').onclick = load;
  document.querySelectorAll('.copyF').forEach((b) => { b.onclick = () => copy($(b.dataset.f).textContent, 'تم نسخ المعادلة ✔ الصقها بخانة A1'); });

  // ---- قراءة دليل المواد ----
  let parsed = [];
  function fromRows(rows) {
    rows = rows.map((r) => (r || []).map((c) => String(c ?? '').trim())).filter((r) => r.some(Boolean));
    if (!rows.length) return [];
    const cols = Math.max(...rows.map((r) => r.length));
    // عمود الباركود = أكثر عمود قيمه أرقام طويلة، عمود الاسم = أكثر عمود فيه أحرف
    let bc = 0, nm = 1, best = -1, bestN = -1;
    for (let c = 0; c < cols; c++) {
      const digits = rows.filter((r) => /^\d{4,}$/.test((r[c] || '').replace(/\s/g, ''))).length;
      if (digits > best) { best = digits; bc = c; }
    }
    for (let c = 0; c < cols; c++) {
      if (c === bc) continue;
      const txt = rows.filter((r) => /[^\d\s.,-]/.test(r[c] || '')).length;
      if (txt > bestN) { bestN = txt; nm = c; }
    }
    const seen = new Map();
    rows.forEach((r) => {
      const code = (r[bc] || '').replace(/\s/g, '').replace(/\.0+$/, '');
      if (code && /[0-9A-Za-z]/.test(code) && !/باركود|barcode|code/i.test(code)) seen.set(code, r[nm] || '');
    });
    return [...seen.entries()];
  }
  function showPreview(list) {
    parsed = list;
    $('preview').hidden = false;
    $('prevInfo').textContent = list.length ? `تم قراءة ${list.length} مادة. تأكد إنو الباركود والاسم صحيحين:` : 'ما لقيت مواد بالملف — تأكد إنو فيه عمود باركود';
    $('prevList').innerHTML = list.slice(0, 5).map(([c, n]) => `<li><span>${esc(n)}</span><small dir="ltr">${esc(c)}</small></li>`).join('');
    $('uploadBtn').hidden = !list.length;
  }
  $('fileBtn').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const f = $('file').files[0]; if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', raw: false });
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' })
        .map((r) => r.map((v) => (typeof v === 'number' && Number.isInteger(v) ? v.toLocaleString('en', { useGrouping: false }) : v)));
      showPreview(fromRows(rows));
    } catch (e) { toast('تعذر قراءة الملف'); }
    $('file').value = '';
  };
  $('pasteBtn').onclick = () => {
    const rows = $('paste').value.split(/\r?\n/).map((l) => l.split(/\t|,|،|;/));
    showPreview(fromRows(rows));
  };
  $('uploadBtn').onclick = async () => {
    if (!parsed.length) return;
    $('uploadBtn').disabled = true; $('uploadBtn').textContent = 'جاري الرفع…';
    try {
      let total = 0;
      for (let i = 0; i < parsed.length; i += 2000) {
        const j = await (await fetch('/api/products', { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ store: admin.store, key: admin.key, products: parsed.slice(i, i + 2000), replace: i === 0 && $('replace').checked }) })).json();
        if (!j.ok) throw new Error(j.error);
        total = j.total;
      }
      toast(`تم ✔ الدليل فيه ${total} مادة`);
      $('preview').hidden = true; $('paste').value = '';
      localStorage.removeItem('products');
      load();
    } catch (e) { toast('فشل الرفع: ' + e.message); }
    $('uploadBtn').disabled = false; $('uploadBtn').textContent = '⬆ رفع المواد';
  };

  $('renameBtn').onclick = async () => {
    const name = $('rename').value.trim(); if (!name) return;
    await fetch('/api/rename', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ store: admin.store, key: admin.key, name }) });
    LS.set('storeName', name); toast('تم ✔'); load();
  };
  $('clearBtn').onclick = async () => {
    if (!confirm('متأكد؟ رح تنمسح كل إدخالات الجرد (دليل المواد بيضل).')) return;
    if (prompt('اكتب كلمة: مسح') !== 'مسح') return;
    await fetch('/api/clear', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ store: admin.store, key: admin.key }) });
    toast('تم المسح'); load();
  };

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  load();
})();
