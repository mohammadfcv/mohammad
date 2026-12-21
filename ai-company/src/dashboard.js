export const DASHBOARD = /* html */ `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0f172a">
<meta name="robots" content="noindex">
<title>غرفة القرار — شركة الوكلاء</title>
<style>
  :root{--bg:#0f172a;--panel:#111c33;--card:#16223d;--line:#24324f;--text:#e7ecf5;--muted:#93a1bb;--accent:#5b8cff;--ok:#22c55e;--bad:#ef4444;--warn:#f59e0b}
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:var(--bg);color:var(--text);line-height:1.6}
  header{position:sticky;top:0;z-index:5;background:rgba(15,23,42,.95);backdrop-filter:blur(8px);border-bottom:1px solid var(--line);padding:12px 16px}
  header h1{margin:0;font-size:18px}
  header .sub{color:var(--muted);font-size:13px}
  nav{display:flex;gap:6px;margin-top:10px;overflow-x:auto}
  nav button{flex:1;min-width:max-content;background:transparent;border:1px solid var(--line);color:var(--muted);padding:7px 9px;border-radius:10px;font:inherit;font-size:13px;cursor:pointer}
  nav button.on{background:var(--accent);border-color:var(--accent);color:#fff}
  main{max-width:860px;margin:0 auto;padding:16px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px}
  .card h3{margin:0 0 6px;font-size:16px}
  .muted{color:var(--muted);font-size:13px}
  .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
  .pill{display:inline-block;padding:2px 9px;border-radius:99px;font-size:12px;background:#22304f;color:var(--muted)}
  .pill.ok{background:#14532d;color:#bbf7d0}.pill.bad{background:#7f1d1d;color:#fecaca}.pill.warn{background:#78350f;color:#fde68a}
  .ceo{background:#0e1a33;border-right:3px solid var(--accent);padding:10px 12px;border-radius:8px;margin:10px 0;white-space:pre-wrap}
  .btn{border:0;border-radius:10px;padding:10px 14px;font:inherit;font-size:14px;cursor:pointer;color:#fff;background:#2a3a5e}
  .btn.ok{background:var(--ok)}.btn.bad{background:var(--bad)}.btn.pri{background:var(--accent)}
  .btn:disabled{opacity:.5;cursor:wait}
  details{margin-top:8px}summary{cursor:pointer;color:var(--muted);font-size:13px}
  pre{white-space:pre-wrap;background:#0b1428;border:1px solid var(--line);border-radius:8px;padding:10px;font:13px/1.6 inherit;direction:auto;max-height:420px;overflow:auto}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
  .stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px;text-align:center}
  .stat b{display:block;font-size:24px}
  .chat{display:flex;flex-direction:column;gap:8px;max-height:420px;overflow:auto;padding:4px}
  .msg{max-width:85%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;font-size:14px}
  .msg.owner{align-self:flex-start;background:var(--accent);color:#fff}
  .msg.agent{align-self:flex-end;background:#1d2b4a}
  .msg .who{font-size:11px;color:var(--muted);display:block}
  .msg.owner .who{color:#dbe5ff}
  textarea,input{width:100%;background:#0b1428;color:var(--text);border:1px solid var(--line);border-radius:10px;padding:10px;font:inherit;font-size:14px}
  label{display:block;margin:10px 0 4px;color:var(--muted);font-size:13px}
  .empty{text-align:center;color:var(--muted);padding:30px 10px}
  .bar{height:6px;background:#22304f;border-radius:6px;overflow:hidden;width:90px;display:inline-block;vertical-align:middle}
  .bar i{display:block;height:100%;background:var(--accent)}
  .hide{display:none}
  a{color:#9db8ff}
  #login{max-width:380px;margin:12vh auto;padding:20px}
</style>
</head>
<body>
<div id="login" class="card hide">
  <h3>غرفة القرار</h3>
  <p class="muted">أدخل رمز الدخول الخاص بك.</p>
  <input id="key" type="password" autocomplete="current-password">
  <p><button class="btn pri" id="enter">دخول</button></p>
</div>

<div id="app" class="hide">
  <header>
    <h1 id="cname">شركة الوكلاء</h1>
    <div class="sub" id="sub"></div>
    <nav>
      <button data-tab="meet" class="on">🏛️ الاجتماع</button>
      <button data-tab="deals">💼 الصفقات</button>
      <button data-tab="team">👥 الفريق</button>
      <button data-tab="settings">⚙️ الشركة</button>
    </nav>
  </header>
  <main>
    <section id="meet"></section>
    <section id="deals" class="hide"></section>
    <section id="team" class="hide"></section>
    <section id="settings" class="hide"></section>
  </main>
</div>

<script>
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const safeUrl = (u) => /^https?:\\/\\//i.test(u || "") ? esc(u) : "#";
let KEY = localStorage.getItem("adminKey") || "";
let S = null;
let chatOpp = null;

const SOURCES = { freelancer: "Freelancer.com", remoteok: "Remote OK", remotive: "Remotive", weworkremotely: "We Work Remotely", web: "الإنترنت" };
const STATUS = { approved: ["قيد التقديم", ""], submitted: ["تم التقديم — بانتظار رد العميل", "warn"], needs_manual: ["يحتاج تقديم يدوي", "bad"],
  won: ["فزنا", "ok"], delivered: ["تم إنجاز العمل", "ok"], lost: ["لم نفز", "bad"] };

async function api(path, body) {
  const r = await fetch(path, { method: body ? "POST" : "GET", headers: { "x-admin-key": KEY, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { localStorage.removeItem("adminKey"); showLogin(); throw new Error("unauthorized"); }
  const data = await r.json();
  if (data.error === "no_key") throw new Error("الفريق متوقف: لازم تضيف مفتاح Claude API أولاً.");
  if (!r.ok) throw new Error(data.error || "خطأ");
  return data;
}

function showLogin() { $("#login").classList.remove("hide"); $("#app").classList.add("hide"); }
$("#enter").onclick = async () => { KEY = $("#key").value.trim(); localStorage.setItem("adminKey", KEY); await load(); };

document.querySelectorAll("nav button").forEach((b) => b.onclick = () => {
  document.querySelectorAll("nav button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll("main section").forEach((s) => s.classList.toggle("hide", s.id !== b.dataset.tab));
});

async function busy(btn, fn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = "⏳ الفريق يعمل…";
  try { await fn(); } catch (e) { alert(e.message); } finally { btn.disabled = false; btn.textContent = t; }
}

async function load() {
  try { S = await api("/api/state"); } catch (e) { if (e.message !== "unauthorized") alert(e.message); return; }
  $("#login").classList.add("hide"); $("#app").classList.remove("hide");
  $("#cname").textContent = S.settings.company_name;
  const last = S.meta.last_shift ? new Date(S.meta.last_shift).toLocaleString("ar") : "لم تبدأ بعد";
  $("#sub").textContent = "آخر وردية للفريق: " + last;
  renderMeet(); renderDeals(); renderTeam(); renderSettings();
}

function teamName(k) { return k === "owner" ? "أنت" : (S.team[k] ? S.team[k].name + " · " + S.team[k].role : k); }

function renderMeet() {
  const c = S.counts, money = S.deals.filter((d) => d.status === "delivered" || d.status === "won");
  let h = "";
  if (S.channels.engine === "none") h += '<div class="card" style="border-color:var(--warn)"><h3>⚠️ الفريق بانتظار تشغيله</h3><p class="muted">لا يوجد محرك ذكاء اصطناعي مفعّل.</p></div>';
  if (S.channels.engine === "free") h += '<div class="card"><b>🆓 الفريق يعمل مجاناً</b><div class="muted">على Cloudflare Workers AI بحصة يومية مجانية (حوالي 30 تحليل و8 عروض يومياً). لدقة أعلى وعدد أكبر أضف مفتاح Claude لاحقاً.</div></div>';
  h += '<div class="grid" style="margin-bottom:12px">' +
    stat("على جدول الأعمال", S.agenda.length) + stat("قيد التحليل", c.new || 0) +
    stat("عروض مقدّمة", (c.submitted || 0) + (c.needs_manual || 0)) + stat("مشاريع فزنا بها", money.length) + stat("دخل المتجر (USDT)", (S.earned?.total || 0).toFixed(2)) + "</div>";
  h += "<h3>📋 جدول أعمال الاجتماع</h3>";
  if (!S.agenda.length) h += '<div class="card empty">لا توجد قرارات تنتظرك الآن. الفريق يبحث كل 3 ساعات وسيعرض عليك الفرص المؤهلة فقط.</div>';
  for (const o of S.agenda) {
    const a = JSON.parse(o.analysis || "{}"), rv = JSON.parse(o.review || "{}");
    const risk = { low: ["خطر منخفض", "ok"], medium: ["خطر متوسط", "warn"], high: ["خطر مرتفع", "bad"] }[o.scam_risk] || ["", ""];
    h += '<div class="card" id="o' + o.id + '">' +
      "<h3>" + esc(o.title) + "</h3>" +
      '<div class="row muted">' + '<span class="pill">' + esc(SOURCES[o.source] || o.source) + '</span>' +
      '<span>الميزانية: ' + esc(o.budget || "غير محددة") + '</span>' +
      '<span class="pill ' + risk[1] + '">' + risk[0] + '</span></div>' +
      '<div class="row muted" style="margin-top:6px">ملاءمة ' + bar(o.fit_score) + " " + o.fit_score + '% · فرصة الفوز ' + bar(o.win_prob) + " " + o.win_prob + '%' +
      ' · عرضنا: ' + esc(o.bid_amount) + " " + esc(o.bid_currency) + " خلال " + esc(o.delivery_days) + " يوم</div>" +
      '<div class="ceo"><b>يوسف (المدير التنفيذي):</b>\\n' + esc(o.ceo_note) + "</div>" +
      "<details><summary>تفاصيل التحليل والعرض (اختياري)</summary>" +
      '<p class="muted">' + esc(a.summary_ar) + "</p>" +
      "<b>لماذا:</b><ul>" + (a.reasons_ar || []).map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" +
      "<b>المخاطر:</b><ul>" + (a.risks_ar || []).map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" +
      "<b>العرض النهائي (جودة " + esc(rv.score) + "/100 قبل التصحيح):</b><pre>" + esc(o.proposal) + "</pre>" +
      '<a href="' + safeUrl(o.url) + '" target="_blank" rel="noopener">الإعلان الأصلي على ' + esc(SOURCES[o.source] || o.source) + "</a></details>" +
      '<div class="row" style="margin-top:12px">' +
      '<button class="btn ok" data-act="approve" data-id="' + o.id + '">✅ موافق، قدّموا</button>' +
      '<button class="btn bad" data-act="reject" data-id="' + o.id + '">❌ لا</button>' +
      '<button class="btn" data-act="ask" data-id="' + o.id + '">💬 ناقش الفريق</button></div></div>';
  }
  h += '<h3 id="chatTitle">💬 النقاش مع الفريق</h3><div class="card"><div class="chat" id="chat"></div>' +
    '<div class="row" style="margin-top:10px;flex-wrap:nowrap"><input id="say" placeholder="اسأل الفريق أو أعطِ توجيهاً…"><button class="btn pri" id="send">إرسال</button></div></div>';
  $("#meet").innerHTML = h;
  renderChat();
  $("#send").onclick = (e) => busy(e.target, async () => {
    const text = $("#say").value.trim(); if (!text) return;
    $("#say").value = ""; await api("/api/chat", { text, opp_id: chatOpp }); await load();
  });
  $("#say").onkeydown = (e) => { if (e.key === "Enter") $("#send").click(); };
  $("#meet").querySelectorAll("[data-act]").forEach((b) => b.onclick = () => {
    const id = Number(b.dataset.id);
    if (b.dataset.act === "ask") { chatOpp = id; renderChat(); $("#say").focus(); return; }
    if (b.dataset.act === "reject") return busy(b, async () => { await api("/api/decide", { id, decision: "reject" }); await load(); });
    busy(b, async () => { const r = await api("/api/decide", { id, decision: "approve" }); alert(r.note || "تم"); await load(); });
  });
}

function renderChat() {
  const list = S.messages.filter((m) => chatOpp ? m.opp_id === chatOpp : true);
  const o = chatOpp && S.agenda.find((x) => x.id === chatOpp);
  $("#chatTitle").innerHTML = "💬 النقاش مع الفريق" + (o ? ' حول «' + esc(o.title) + '» <a href="#" id="allChat" class="muted">(عرض الكل)</a>' : "");
  if ($("#allChat")) $("#allChat").onclick = (e) => { e.preventDefault(); chatOpp = null; renderChat(); };
  $("#chat").innerHTML = list.length ? list.map((m) =>
    '<div class="msg ' + (m.sender === "owner" ? "owner" : "agent") + '"><span class="who">' + esc(teamName(m.sender)) + "</span>" + esc(m.content) + "</div>").join("")
    : '<div class="empty">ابدأ النقاش: اسأل يوسف عن أي شيء يخص الشركة.</div>';
  $("#chat").scrollTop = 1e9;
}

function renderDeals() {
  const OST = { awaiting_payment: ["بانتظار الدفع", ""], paid: ["مدفوع — قيد التنفيذ", "warn"], delivered: ["تم التسليم", "ok"], expired: ["انتهت المهلة", ""], error: ["خطأ", "bad"] };
  let h = "<h3>🛒 طلبات المتجر</h3>";
  if (!S.orders.length) h += '<div class="card empty">لا توجد طلبات بعد.</div>';
  for (const o of S.orders) {
    const st = OST[o.status] || [o.status, ""];
    h += '<div class="card"><div class="row" style="justify-content:space-between"><b>' + esc(o.service_name) + ' · ' + esc(o.amount) + ' USDT</b><span class="pill ' + st[1] + '">' + st[0] + '</span></div>' +
      '<div class="muted">طلب رقم ' + o.id + ' · ' + esc(o.created_at) + ' · <a href="/shop/order/' + esc(o.token) + '" target="_blank" rel="noopener">صفحة العميل</a></div>' +
      (o.review ? '<p class="muted">' + esc(o.review) + '</p>' : '') +
      (o.status === "error" ? '<button class="btn" data-retry="' + o.id + '">أعد المحاولة</button>' : '') + '</div>';
  }
  h += "<h3>💼 صفقات المنصات</h3>";
  if (!S.deals.length) h += '<div class="card empty">لا توجد صفقات بعد. أي فرصة توافق عليها في الاجتماع تظهر هنا.</div>';
  for (const d of S.deals) {
    const st = STATUS[d.status] || [d.status, ""];
    h += '<div class="card"><h3>' + esc(d.title) + '</h3><div class="row"><span class="pill ' + st[1] + '">' + st[0] + '</span><span class="muted">' +
      esc(SOURCES[d.source] || d.source) + " · " + esc(d.bid_amount ?? "") + " " + esc(d.bid_currency ?? "") + "</span></div>" +
      (d.submit_result ? '<p class="muted">' + esc(d.submit_result) + "</p>" : "");
    if (d.status === "needs_manual") h += "<details><summary>العرض جاهز للنسخ</summary><pre>" + esc(d.proposal) + '</pre><button class="btn" data-copy="' + d.id + '">نسخ العرض</button> <a href="' + safeUrl(d.url) + '" target="_blank" rel="noopener">فتح الإعلان</a></details>';
    if (d.status === "submitted" || d.status === "needs_manual")
      h += '<div class="row" style="margin-top:10px"><button class="btn ok" data-out="won" data-id="' + d.id + '">🎉 فزنا — ابدأوا العمل</button><button class="btn" data-out="lost" data-id="' + d.id + '">لم نفز</button></div>';
    if (d.deliverable) h += "<details><summary>العمل المنجز</summary><pre>" + esc(d.deliverable) + '</pre><button class="btn" data-copyd="' + d.id + '">نسخ</button></details>';
    h += "</div>";
  }
  $("#deals").innerHTML = h;
  $("#deals").querySelectorAll("[data-retry]").forEach((b) => b.onclick = () => busy(b, async () => { await api("/api/order/retry", { id: Number(b.dataset.retry) }); await load(); }));
  $("#deals").querySelectorAll("[data-out]").forEach((b) => b.onclick = () => busy(b, async () => {
    const notes = b.dataset.out === "won" ? (prompt("أي ملاحظات من العميل للفريق؟ (اختياري)") || "") : "";
    await api("/api/outcome", { id: Number(b.dataset.id), outcome: b.dataset.out, notes }); await load();
  }));
  $("#deals").querySelectorAll("[data-copy],[data-copyd]").forEach((b) => b.onclick = () => {
    const d = S.deals.find((x) => x.id === Number(b.dataset.copy || b.dataset.copyd));
    navigator.clipboard.writeText(b.dataset.copy ? d.proposal : d.deliverable); b.textContent = "✓ تم النسخ";
  });
}

function renderTeam() {
  let h = '<div class="card"><div class="row" style="justify-content:space-between"><div><b>وردية الفريق</b><div class="muted">يعمل الفريق تلقائياً كل 3 ساعات. يمكنك تشغيل وردية الآن.</div></div>' +
    '<button class="btn pri" id="run">▶️ شغّل الفريق الآن</button></div>' +
    '<div class="row muted" style="margin-top:8px">قنوات التقديم: ' +
    chan(S.channels.engine === "claude" ? "Claude" : "المحرك المجاني", S.channels.engine !== "none") + chan("Freelancer.com", S.channels.freelancer) + chan("البريد", S.channels.email) + "</div></div>";
  h += '<div class="grid">' + Object.entries(S.team).map(([k, t]) => {
    const last = S.activity.find((a) => a.agent === k);
    return '<div class="card" style="margin:0"><b>' + esc(t.name) + '</b><div class="muted">' + esc(t.role) + '</div><p style="font-size:13px">' + esc(t.desc) + '</p><div class="muted" style="font-size:12px">' + (last ? "آخر عمل: " + esc(last.action) : "لم يعمل بعد") + "</div></div>";
  }).join("") + "</div>";
  h += '<h3 style="margin-top:16px">📣 التسويق</h3><div class="card"><div class="row" style="justify-content:space-between"><div class="muted">الفريق بينشر مقال كل يوم على <a href="/blog" target="_blank" rel="noopener">مدونة الشركة</a>' +
    (S.channels.telegram ? ' وعلى قناة تلغرام' : '') + '.</div><button class="btn" id="mkt">✍️ اكتب مقال الآن</button></div>' +
    (S.posts.length ? S.posts.map((p) => '<div style="padding:6px 0;border-bottom:1px solid var(--line)"><a href="/blog/' + esc(p.slug) + '" target="_blank" rel="noopener">' + esc(p.title) + '</a> <span class="muted">' + esc(p.created_at.slice(0, 10)) + (p.telegram_sent ? ' · تلغرام ✓' : '') + '</span></div>').join("") : '<p class="muted">ما في مقالات لسا.</p>') + '</div>';
  h += '<h3 style="margin-top:16px">سجل العمل</h3><div class="card">' + (S.activity.length ? S.activity.map((a) =>
    '<div style="padding:6px 0;border-bottom:1px solid var(--line)"><b>' + esc(S.team[a.agent]?.name || a.agent) + "</b>: " + esc(a.action) + ' <span class="muted">' + esc(a.created_at) + "</span></div>").join("") : '<div class="empty">لا يوجد نشاط بعد.</div>') + "</div>";
  $("#team").innerHTML = h;
  $("#mkt").onclick = (e) => busy(e.target, async () => { const r = await api("/api/marketing/run", {}); alert(r.title ? "نُشر: " + r.title : "ما انتشر مقال (الجودة ما كانت كافية)، بيجرب الفريق بكرا"); await load(); });
  $("#run").onclick = (e) => busy(e.target, async () => {
    const r = await api("/api/run", {});
    alert(r.ok ? "انتهت الوردية: " + r.found + " فرصة جديدة، " + r.qualified + " مؤهلة، " + r.drafted + " على جدول الأعمال" : "توقفت الوردية: " + (r.error === "no_key" ? "مفتاح Claude API غير مضاف" : r.error));
    await load();
  });
}

function renderSettings() {
  const f = [["company_name", "اسم الشركة"], ["owner_name", "اسمك (يظهر في توقيع العروض)"], ["signature", "التوقيع في نهاية العروض"],
    ["services", "الخدمات التي يقدمها الفريق", 1], ["keywords", "كلمات البحث (مفصولة بفواصل)", 1],
    ["min_budget_usd", "أقل ميزانية مقبولة بالدولار"], ["min_fit_score", "أقل درجة ملاءمة لعرض الفرصة عليك (0-100)"],
    ["apply_from_email", "بريد الشركة الذي ترسل منه العروض (اختياري)"],
    ["wallet_address", "عنوان محفظتك لاستلام USDT على شبكة TRC20 (عنوان الاستلام فقط)"],
    ["auto_min_fit", "التقديم التلقائي: أقل درجة ملاءمة"], ["auto_min_win", "التقديم التلقائي: أقل فرصة فوز %"],
    ["auto_daily_cap", "التقديم التلقائي: أقصى عدد عروض باليوم"]];
  const fl = S.channels.freelancer
    ? '<p>✅ مربوط بحساب <b>' + esc(S.channels.freelancer_user || "") + '</b>. الفريق يقدّم العروض عليه عبر الـ API الرسمي.</p><button class="btn" id="flOff">فصل الحساب</button>'
    : '<p class="muted">الصق رمز الوصول (Access Token) من صفحة المطوّرين في حسابك على Freelancer.com. الرمز يُحفظ في قاعدة بيانات الشركة فقط ولا يظهر هنا مرة أخرى.</p>' +
      '<input id="flToken" type="password" placeholder="Access Token" autocomplete="off"><p><button class="btn pri" id="flOn">ربط الحساب</button></p>';
  const shopUrl = location.origin + "/shop";
  $("#settings").innerHTML = '<div class="card"><h3>🛒 متجر الشركة</h3>' + (S.settings.wallet_address
      ? '<p>✅ المتجر شغّال. ابعت هالرابط للعملاء أو انشره:</p><pre>' + esc(shopUrl) + '</pre><a href="/shop" target="_blank" rel="noopener">فتح المتجر</a>'
      : '<p class="muted">حط عنوان محفظتك (TRC20) بخانة «عنوان محفظتك» تحت واكبس حفظ، والمتجر بيشتغل.</p>') + '</div>' +
    '<div class="card"><h3>📣 قناة تلغرام</h3>' + (S.channels.telegram
      ? '<p>✅ مربوطة بقناة <b>' + esc(S.channels.telegram) + '</b>. كل مقال جديد بينزل عليها لحاله.</p><button class="btn" id="tgOff">فصل القناة</button>'
      : '<p class="muted">اعمل بوت من @BotFather وقناة، وضيف البوت للقناة كمشرف. بعدها الصق رمز البوت واسم القناة:</p>' +
        '<input id="tgToken" type="password" placeholder="رمز البوت (Bot Token)" autocomplete="off"><input id="tgChannel" placeholder="اسم القناة مثل @mychannel" style="margin-top:8px"><p><button class="btn pri" id="tgOn">ربط القناة</button></p>') + '</div>' +
    '<div class="card"><h3>🔗 حساب Freelancer.com</h3>' + fl + '</div>' +
    '<div class="card"><h3>🤖 الوضع التلقائي</h3><label><input type="checkbox" id="autoOn" style="width:auto" ' + (S.settings.auto_submit === "on" ? "checked" : "") +
    '> يقدّم الفريق لحاله العروض اللي بتتجاوز المعايير (تحت)، والباقي بيضل على جدول أعمالك</label></div>' +
    '<div class="card"><h3>ملف الشركة</h3><p class="muted">الفريق يستخدم هذه المعلومات في البحث والتحليل وكتابة العروض.</p>' +
    f.map(([k, l, big]) => "<label>" + l + "</label>" + (big ? '<textarea rows="3" id="s_' + k + '">' + esc(S.settings[k]) + "</textarea>" : '<input id="s_' + k + '" value="' + esc(S.settings[k]) + '">')).join("") +
    '<p><button class="btn pri" id="save">حفظ</button></p></div>' +
    '<div class="card"><button class="btn" id="logout">خروج</button></div>';
  $("#save").onclick = (e) => busy(e.target, async () => {
    const body = {}; f.forEach(([k]) => body[k] = $("#s_" + k).value); body.auto_submit = $("#autoOn").checked ? "on" : "off";
    await api("/api/settings", body); await load();
  });
  $("#autoOn").onchange = async (e) => { await api("/api/settings", { auto_submit: e.target.checked ? "on" : "off" }); await load(); };
  if ($("#flOn")) $("#flOn").onclick = (e) => busy(e.target, async () => {
    const r = await api("/api/freelancer/connect", { token: $("#flToken").value });
    alert(r.ok ? "تم الربط بحساب " + r.username : r.error); await load();
  });
  if ($("#tgOn")) $("#tgOn").onclick = (e) => busy(e.target, async () => {
    const r = await api("/api/telegram/connect", { token: $("#tgToken").value, channel: $("#tgChannel").value });
    alert(r.ok ? "تم الربط بقناة " + r.channel : r.error); await load();
  });
  if ($("#tgOff")) $("#tgOff").onclick = (e) => busy(e.target, async () => { if (confirm("فصل قناة تلغرام؟")) { await api("/api/telegram/disconnect", {}); await load(); } });
  if ($("#flOff")) $("#flOff").onclick = (e) => busy(e.target, async () => { if (confirm("فصل حساب Freelancer؟")) { await api("/api/freelancer/disconnect", {}); await load(); } });
  $("#logout").onclick = () => { localStorage.removeItem("adminKey"); location.reload(); };
}

const stat = (l, n) => '<div class="stat"><b>' + esc(n) + '</b><span class="muted">' + l + "</span></div>";
const bar = (n) => '<span class="bar"><i style="width:' + (Number(n) || 0) + '%"></i></span>';
const chan = (n, on) => '<span class="pill ' + (on ? "ok" : "") + '">' + n + (on ? " ✓" : " ✗") + "</span>";

if (KEY) load(); else showLogin();
</script>
</body>
</html>`;
