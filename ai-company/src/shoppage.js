// Public shop: order form and order status page (same page, switched by URL).
export function shopPage(companyName) {
  const name = companyName.replace(/[<>&"]/g, "");
  return /* html */ `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${name} — خدمات كتابة وترجمة</title>
<meta name="description" content="ترجمة عربي إنجليزي، كتابة مقالات، تدقيق لغوي، سيرة ذاتية، ومعادلات إكسل. اطلب الآن وادفع بـ USDT واستلم عملك بسرعة.">
<style>
  :root{--bg:#f6f7fb;--card:#fff;--line:#e3e6ef;--text:#111827;--muted:#6b7280;--accent:#2f5bea;--ok:#15803d}
  *{box-sizing:border-box}
  body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:var(--bg);color:var(--text);line-height:1.7}
  .wrap{max-width:720px;margin:0 auto;padding:20px 16px 60px}
  h1{font-size:24px;margin:10px 0 4px}
  .muted{color:var(--muted);font-size:14px}
  .card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:14px 0}
  .svc{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px}
  .svc label{display:block;border:1px solid var(--line);border-radius:12px;padding:12px;cursor:pointer;background:#fff}
  .svc input{display:none}
  .svc input:checked + span{color:var(--accent);font-weight:600}
  .svc label:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 2px #2f5bea22}
  textarea{width:100%;min-height:180px;border:1px solid var(--line);border-radius:12px;padding:12px;font:inherit;font-size:15px}
  .btn{background:var(--accent);color:#fff;border:0;border-radius:12px;padding:12px 18px;font:inherit;font-size:16px;cursor:pointer;width:100%}
  .btn:disabled{opacity:.5}
  .price{font-size:20px;font-weight:700;margin:10px 0}
  code{display:block;word-break:break-all;background:#f1f3f9;border-radius:8px;padding:10px;font-size:15px;direction:ltr;text-align:left}
  .copy{background:#eef2ff;color:var(--accent);border:0;border-radius:8px;padding:6px 12px;font:inherit;cursor:pointer;margin-top:6px}
  .status{font-size:18px;font-weight:600}
  pre{white-space:pre-wrap;background:#f9fafb;border:1px solid var(--line);border-radius:10px;padding:12px;font:15px/1.7 inherit;direction:auto}
  .warn{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:10px;font-size:14px}
  .hide{display:none}
</style>
</head>
<body>
<div class="wrap">
  <h1>${name}</h1>
  <div class="muted">ترجمة، كتابة، تدقيق، وإكسل — تسليم سريع بجودة مراجَعة. الدفع بـ USDT. · <a href="/blog">مقالات مفيدة</a></div>

  <div id="orderForm">
    <div class="card">
      <b>1. اختر الخدمة</b>
      <div class="svc" id="svcList" style="margin-top:10px"></div>
    </div>
    <div class="card">
      <b>2. تفاصيل الطلب</b>
      <p class="muted" id="hint"></p>
      <textarea id="details" maxlength="60000"></textarea>
      <div class="price" id="price"></div>
      <button class="btn" id="go">اطلب الآن</button>
      <p class="muted">بعد الطلب بتوصلك صفحة فيها مبلغ الدفع وعنوان المحفظة. أول ما توصل الدفعة بيبلش الفريق الشغل تلقائياً، وبيطلع التسليم على نفس الصفحة.</p>
    </div>
  </div>

  <div id="orderView" class="hide"></div>
</div>
<script>
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let SERVICES = {};

function priceOf(key, text) {
  const s = SERVICES[key]; if (!s) return 0;
  const words = (text.trim().match(/\\S+/g) || []).length;
  return s.perWords ? Math.max(s.min, Math.ceil(words / 100) * s.perWords) : s.price;
}
function update() {
  const key = document.querySelector("input[name=svc]:checked")?.value;
  $("#hint").textContent = key ? SERVICES[key].hint : "";
  $("#price").textContent = key ? "السعر: " + priceOf(key, $("#details").value) + " USDT تقريباً" : "";
}

async function showForm() {
  SERVICES = await (await fetch("/public/services")).json();
  if (SERVICES.error) { $("#orderForm").innerHTML = '<div class="card">' + esc(SERVICES.error) + "</div>"; return; }
  $("#svcList").innerHTML = Object.entries(SERVICES).map(([k, s], i) =>
    '<label><input type="radio" name="svc" value="' + k + '"' + (i ? "" : " checked") + '><span>' + esc(s.name) + '</span><div class="muted">' +
    (s.perWords ? s.perWords + " USDT لكل 100 كلمة (الحد الأدنى " + s.min + ")" : s.price + " USDT") + "</div></label>").join("");
  document.querySelectorAll("input[name=svc]").forEach((r) => r.onchange = update);
  $("#details").oninput = update; update();
  $("#go").onclick = async () => {
    const service = document.querySelector("input[name=svc]:checked")?.value;
    $("#go").disabled = true;
    const r = await (await fetch("/public/order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ service, details: $("#details").value }) })).json();
    $("#go").disabled = false;
    if (r.error) return alert(r.error);
    location.href = "/shop/order/" + r.token;
  };
}

async function showOrder(token) {
  $("#orderForm").classList.add("hide"); $("#orderView").classList.remove("hide");
  const o = await (await fetch("/public/order/" + token)).json();
  if (o.error) { $("#orderView").innerHTML = '<div class="card">الطلب غير موجود.</div>'; return; }
  const states = { awaiting_payment: "⏳ بانتظار الدفع", paid: "⚙️ وصلت الدفعة — الفريق يعمل على طلبك", delivered: "✅ تم التسليم", expired: "انتهت مهلة الدفع", error: "⚠️ حدث خطأ، سنعيد المحاولة" };
  let h = '<div class="card"><div class="status">' + (states[o.status] || o.status) + '</div><div class="muted">' + esc(o.service_name) + "</div>" +
    '<p class="warn">احفظ رابط هذه الصفحة: هو طريقتك الوحيدة لمتابعة الطلب واستلام العمل.</p></div>';
  if (o.status === "awaiting_payment") {
    h += '<div class="card"><b>ادفع المبلغ بالضبط:</b><code id="amt">' + esc(o.amount) + '</code><button class="copy" data-c="amt">نسخ المبلغ</button>' +
      '<p><b>عملة USDT على شبكة ' + esc(o.network) + ' إلى العنوان:</b></p><code id="addr">' + esc(o.wallet_address) + '</code><button class="copy" data-c="addr">نسخ العنوان</button>' +
      '<p class="warn">مهم: أرسل المبلغ بالضبط (مع الكسور) وعلى شبكة TRC20 فقط، وإلا ما بيتعرّف النظام على دفعتك. المهلة ' + esc(o.ttl_hours) + ' ساعة. الصفحة بتتحدث لحالها.</p></div>';
  }
  if (o.status === "delivered") {
    h += '<div class="card"><b>العمل المسلّم:</b><pre id="work">' + esc(o.deliverable) + '</pre><button class="copy" data-c="work">نسخ</button> <button class="copy" id="dl">تحميل كملف</button></div>';
  }
  $("#orderView").innerHTML = h;
  document.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => { navigator.clipboard.writeText($("#" + b.dataset.c).textContent); b.textContent = "✓ تم النسخ"; });
  if ($("#dl")) $("#dl").onclick = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([o.deliverable], { type: "text/plain;charset=utf-8" })); a.download = "delivery.txt"; a.click(); };
  if (o.status === "awaiting_payment" || o.status === "paid") setTimeout(() => showOrder(token), 30000);
}

const m = location.pathname.match(/^\\/shop\\/order\\/([a-f0-9]{32})$/);
if (m) showOrder(m[1]); else showForm();
</script>
</body>
</html>`;
}
