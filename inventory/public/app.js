(() => {
  const $ = (id) => document.getElementById(id);
  const LS = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  };

  // ---- إعدادات من الرابط: #store=ID&b=branch ----
  if (location.hash.length > 1) {
    const h = new URLSearchParams(location.hash.slice(1));
    const cfg = LS.get('cfg', {});
    if (h.get('store') && h.get('store') !== cfg.store) { cfg.store = h.get('store'); localStorage.removeItem('products'); }
    if (h.get('b')) cfg.branch = h.get('b');
    LS.set('cfg', cfg);
    history.replaceState(null, '', location.pathname);
  }

  let cfg = LS.get('cfg', { store: '', employee: '', branch: '' });
  let storeName = LS.get('storeName', '');
  let products = LS.get('products', {});           // barcode -> name
  let entries = LS.get('entries', []);             // {id,barcode,name,qty,time,synced}
  let current = null;
  let scanner = null;

  const toast = (msg, ms = 2200) => {
    const t = $('toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
  };
  const beep = () => { try { $('beep').currentTime = 0; $('beep').play(); } catch {} if (navigator.vibrate) navigator.vibrate(80); };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function header() {
    const n = Object.keys(products).length;
    $('hdrInfo').textContent = [storeName, cfg.employee, cfg.branch, n + ' مادة'].filter(Boolean).join(' · ');
  }

  // ---- الإعدادات ----
  const show = (v) => { ['scanView', 'settingsView', 'welcomeView'].forEach((x) => { $(x).hidden = x !== v; }); if (v !== 'scanView') stopCam(); };
  function openSettings(msg) {
    $('sEmployee').value = cfg.employee || '';
    $('sBranch').value = cfg.branch || '';
    $('sStatus').textContent = msg || '';
    $('adminLink').hidden = !LS.get('admin', null);
    show('settingsView');
  }
  function closeSettings() { if (cfg.store) show('scanView'); else show('welcomeView'); }
  $('settingsBtn').onclick = () => cfg.store ? openSettings() : show('welcomeView');
  $('sClose').onclick = closeSettings;
  $('sSave').onclick = async () => {
    cfg.employee = $('sEmployee').value.trim(); cfg.branch = $('sBranch').value.trim();
    if (!cfg.employee) { $('sStatus').textContent = 'اكتب اسم الموظف'; return; }
    LS.set('cfg', cfg);
    $('sStatus').textContent = 'جاري تحميل المواد…';
    const ok = await loadProducts();
    header();
    if (ok) { closeSettings(); toast('تم تحميل ' + Object.keys(products).length + ' مادة ✔'); sync(); }
    else { closeSettings(); toast('تم الحفظ — سيتم تحميل المواد عند توفر النت'); }
  };
  $('wCreate').onclick = async () => {
    const name = $('wName').value.trim();
    if (!name) { toast('اكتب اسم المحل'); return; }
    $('wCreate').disabled = true;
    try {
      const j = await (await fetch('/api/store', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json();
      if (!j.ok) throw new Error(j.error);
      LS.set('admin', { store: j.id, key: j.admin_key, name: j.name });
      cfg.store = j.id; LS.set('cfg', cfg); LS.set('storeName', j.name);
      location.href = 'admin.html';
    } catch (e) { toast('تعذر الإنشاء — تأكد من النت'); $('wCreate').disabled = false; }
  };

  async function loadProducts() {
    if (!cfg.store) return false;
    try {
      const j = await (await fetch('/api/products?store=' + encodeURIComponent(cfg.store), { cache: 'no-store' })).json();
      if (!j.ok) { toast(j.error || 'خطأ'); return false; }
      products = {};
      j.products.forEach(([c, n]) => { products[c] = n; });
      LS.set('products', products);
      storeName = j.name; LS.set('storeName', storeName);
      return true;
    } catch (e) { return false; }
  }

  // ---- البحث والمسح ----
  function pick(code) {
    code = String(code).trim();
    if (!code) return;
    const name = products[code];
    current = { barcode: code, name: name || '' };
    $('itemName').textContent = name || 'مادة غير موجودة في الدليل';
    $('itemName').classList.toggle('unknown', !name);
    $('itemCode').textContent = code;
    $('qty').value = '';
    $('itemCard').hidden = false;
    $('suggest').innerHTML = '';
    $('manualCode').value = '';
    setTimeout(() => { $('qty').focus(); $('itemCard').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50);
  }

  $('manualForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('manualCode').value.trim();
    if (!v) return;
    if (products[v] || /^\d{4,}$/.test(v)) return pick(v);
    const first = $('suggest').querySelector('.s');
    if (first) first.click(); else pick(v);
  };
  $('manualCode').oninput = () => {
    const q = $('manualCode').value.trim().toLowerCase();
    if (q.length < 2) { $('suggest').innerHTML = ''; return; }
    const res = [];
    for (const [c, n] of Object.entries(products)) {
      if (c.includes(q) || n.toLowerCase().includes(q)) { res.push([c, n]); if (res.length >= 8) break; }
    }
    $('suggest').innerHTML = res.map(([c, n]) => `<div class="s" data-c="${esc(c)}">${esc(n)}<small>${esc(c)}</small></div>`).join('');
  };
  $('suggest').onclick = (e) => { const s = e.target.closest('.s'); if (s) pick(s.dataset.c); };

  const newScanner = () => new Html5Qrcode('reader', {
    formatsToSupport: [0, 2, 3, 4, 5, 8, 9, 10, 14, 15],
    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    verbose: false,
  });
  // وضع الكاميرا: live = كاميرا مباشرة داخل الصفحة، photo = كاميرا الموبايل العادية (بدون إذن)
  const photoMode = () => LS.get('camMode', '') === 'photo';
  function setScanLabel() {
    $('camBtn').textContent = scanner ? '⏹ إيقاف الكاميرا' : (photoMode() ? '📸 مسح باركود' : '📷 مسح باركود');
    $('photoBtn').parentElement.hidden = photoMode();
    $('liveRetry').hidden = !photoMode();
  }
  function camFailed(err) {
    const name = (err && (err.name || err.message || String(err))) || 'unknown';
    LS.set('camMode', 'photo');
    setScanLabel();
    $('camErr').textContent = 'رمز المشكلة: ' + name;
    $('camAsk').hidden = false;
  }
  async function startCam() {
    if (scanner) return stopCam();
    let busy = false, lastErr;
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return camFailed({ name: 'NoMediaDevices' });
    $('camBtn').textContent = '⏹ إيقاف الكاميرا';
    const onScan = (text) => { if (busy) return; busy = true; beep(); stopCam(); pick(text); };
    const conf = { fps: 12, qrbox: (w, h) => ({ width: Math.max(50, Math.floor(w * 0.85)), height: Math.max(50, Math.floor(Math.min(h * 0.5, w * 0.45))) }) };
    try {
      const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      st.getTracks().forEach((t) => t.stop());
    } catch (e) { scanner = null; setScanLabel(); return camFailed(e); }
    const tries = [{ facingMode: 'environment' }, { facingMode: 'user' }];
    try { const cams = await Html5Qrcode.getCameras(); if (cams.length) tries.push(cams[cams.length - 1].id, cams[0].id); } catch {}
    for (const t of tries) {
      if (!$('camBtn').textContent.includes('إيقاف')) return;
      scanner = newScanner();
      try { await scanner.start(t, conf, onScan, () => {}); LS.set('camMode', 'live'); return; }
      catch (e) { lastErr = e; try { scanner.clear(); } catch {} scanner = null; }
    }
    setScanLabel();
    camFailed(lastErr);
  }

  // قراءة الباركود من صورة: أولاً قارئ الموبايل المدمج (سريع)، ثم ZXing على صورة مصغّرة
  async function decodeImage(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(bmp.width * scale); cv.height = Math.round(bmp.height * scale);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    if ('BarcodeDetector' in window) {
      try {
        const r = await new BarcodeDetector().detect(cv);
        if (r.length) return r[0].rawValue;
      } catch {}
    }
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.92));
    const sc = newScanner();
    try { return await sc.scanFile(new File([blob], 'b.jpg', { type: 'image/jpeg' }), false); }
    catch { return await sc.scanFile(file, false); }
    finally { try { sc.clear(); } catch {} }
  }
  const openPhoto = () => $('photoInput').click();
  $('photoBtn').onclick = openPhoto;
  $('photoInput').onchange = async () => {
    const f = $('photoInput').files[0]; if (!f) return;
    toast('جاري قراءة الباركود…', 8000);
    await stopCam();
    try { const text = await decodeImage(f); beep(); toast('✔'); pick(text); }
    catch { toast('ما قدرت أقرأ الباركود — قرّب الموبايل وخلي الباركود واضح بالنص', 3500); }
    $('photoInput').value = '';
  };
  async function stopCam() {
    const s = scanner; scanner = null;
    setScanLabel();
    if (s) { try { await s.stop(); s.clear(); } catch {} }
  }
  // زر المسح: بوضع الصورة يفتح كاميرا الموبايل مباشرة (لازم يكون فوراً داخل الضغطة)
  $('camBtn').onclick = () => { if (scanner) return stopCam(); if (photoMode()) return openPhoto(); startCam(); };
  $('camOpenPhoto').onclick = () => { $('camAsk').hidden = true; openPhoto(); };
  $('camNo').onclick = () => { $('camAsk').hidden = true; };
  $('liveRetry').onclick = () => { LS.set('camMode', ''); setScanLabel(); startCam(); };
  setScanLabel();

  // ---- الكمية والحفظ ----
  $('plus').onclick = () => { $('qty').value = (parseInt($('qty').value) || 0) + 1; };
  $('minus').onclick = () => { $('qty').value = Math.max(0, (parseInt($('qty').value) || 0) - 1); };
  $('cancelBtn').onclick = () => { current = null; $('itemCard').hidden = true; };
  $('qty').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('saveBtn').click(); } };
  $('saveBtn').onclick = () => {
    if (!current) return;
    const q = $('qty').value.trim();
    if (q === '' || isNaN(+q) || +q < 0) { toast('اكتب عدد القطع'); $('qty').focus(); return; }
    if (!cfg.employee) { openSettings('اكتب اسم الموظف أولاً'); return; }
    entries.unshift({ id: uid(), barcode: current.barcode, name: current.name, qty: +q, time: new Date().toISOString(), synced: false });
    entries = entries.slice(0, 500);
    LS.set('entries', entries);
    current = null; $('itemCard').hidden = true;
    render(); toast('تم الحفظ ✔'); sync();
    if (!photoMode()) setTimeout(startCam, 400); // جاهز للمادة التالية
  };

  // ---- القائمة والمزامنة ----
  function render() {
    const pend = entries.filter((e) => !e.synced).length;
    $('pending').textContent = pend ? `${pend} بانتظار الإرسال` : '';
    $('list').innerHTML = entries.slice(0, 60).map((e) => `
      <li><div class="n">${esc(e.name || 'غير معرفة')}<small>${esc(e.barcode)} · ${new Date(e.time).toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' })}</small></div>
      <div class="q">${e.qty}</div><span class="st">${e.synced ? '☁✔' : '⏳'}</span>
      ${e.synced ? '' : `<button class="del" data-id="${e.id}" aria-label="حذف">✕</button>`}</li>`).join('')
      || '<li class="muted">لا يوجد إدخالات بعد — امسح أول مادة</li>';
  }
  $('list').onclick = (e) => {
    const b = e.target.closest('.del'); if (!b) return;
    if (!confirm('حذف هذا الإدخال؟')) return;
    entries = entries.filter((x) => x.id !== b.dataset.id); LS.set('entries', entries); render();
  };

  let syncing = false;
  async function sync() {
    if (syncing || !cfg.store) return;
    const batch = entries.filter((e) => !e.synced).slice(0, 100);
    if (!batch.length) return;
    syncing = true;
    try {
      const r = await fetch('/api/counts', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ store: cfg.store, employee: cfg.employee, branch: cfg.branch, entries: batch }),
      });
      const j = await r.json();
      if (j.ok) {
        const ids = new Set(j.saved);
        entries.forEach((e) => { if (ids.has(e.id)) e.synced = true; });
        LS.set('entries', entries); setNet(true);
      } else toast('خطأ: ' + (j.error || ''));
    } catch (e) { setNet(false); }
    syncing = false; render();
    if (entries.some((e) => !e.synced) && navigator.onLine) setTimeout(sync, 15000);
  }
  $('syncBtn').onclick = async () => { await sync(); await loadProducts(); header(); toast('تمت المزامنة'); };

  function setNet(on) { $('net').className = 'dot ' + (on ? 'on' : 'off'); }
  addEventListener('online', () => { setNet(true); sync(); });
  addEventListener('offline', () => setNet(false));
  setInterval(sync, 30000);

  // ---- التثبيت كتطبيق ----
  let deferred;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; $('installBtn').hidden = false; });
  $('installBtn').onclick = async () => { if (!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $('installBtn').hidden = true; };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

  // ---- البدء ----
  header(); render(); setNet(navigator.onLine);
  if (!cfg.store) show('welcomeView');
  else if (!cfg.employee) openSettings('اكتب اسمك ثم اضغط حفظ');
  else { loadProducts().then(header); sync(); }
})();
