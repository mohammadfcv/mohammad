// Public blog pages, rendered on the server so search engines can read them.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const STYLE = `<style>
  body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:#f6f7fb;color:#111827;line-height:1.9}
  .wrap{max-width:720px;margin:0 auto;padding:20px 16px 60px}
  header a{color:#111827;text-decoration:none;font-weight:700;font-size:20px}
  nav{margin-top:4px;font-size:14px}nav a{color:#2f5bea;margin-left:14px}
  article,.item{background:#fff;border:1px solid #e3e6ef;border-radius:14px;padding:18px;margin:14px 0}
  h1{font-size:26px;line-height:1.5}h2{font-size:20px;margin-top:26px}
  .muted{color:#6b7280;font-size:14px}
  .cta{display:block;text-align:center;background:#2f5bea;color:#fff;text-decoration:none;border-radius:12px;padding:14px;margin-top:20px;font-weight:600}
  .item a{color:#111827;text-decoration:none}.item h2{margin:0 0 6px;font-size:18px}
</style>`;

function layout({ company, title, description, canonical, body }) {
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="article"><meta property="og:url" content="${esc(canonical)}">
${STYLE}</head><body><div class="wrap">
<header><a href="/blog">${esc(company)}</a><nav><a href="/blog">المقالات</a><a href="/shop">اطلب خدمة</a></nav></header>
${body}</div></body></html>`;
}

// Our articles use "## " headings and "- " lists; everything else is a paragraph.
function renderBody(text, title = "") {
  const out = [];
  const norm = (t) => t.replace(/^\s*(العنوان|Title)\s*[:：]/i, "").replace(/[#*\s]+/g, "");
  let list = [];
  const flush = () => { if (list.length) { out.push(`<ul>${list.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`); list = []; } };
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim().replace(/\*+/g, "");
    if (!line) continue;
    if (!out.length && norm(line) === norm(title)) continue; // title repeated as first line
    if (/^#{2,3}\s/.test(line)) { flush(); out.push(`<h2>${esc(line.replace(/^#+\s*/, ""))}</h2>`); }
    else if (/^[-•]\s/.test(line)) list.push(line.replace(/^[-•]\s*/, ""));
    else { flush(); out.push(`<p>${esc(line.replace(/^#\s*/, ""))}</p>`); }
  }
  flush();
  return out.join("\n");
}

export function blogIndex(company, origin, posts) {
  const body = `<h1>مقالات ${esc(company)}</h1><p class="muted">نصائح عملية في الكتابة والترجمة والسيرة الذاتية والإكسل.</p>` +
    (posts.length ? posts.map((p) => `<div class="item"><a href="/blog/${esc(p.slug)}"><h2>${esc(p.title)}</h2></a><div class="muted">${esc(p.description)}</div></div>`).join("")
      : `<div class="item muted">أول مقال ينزل قريباً.</div>`) +
    `<a class="cta" href="/shop">اطلب خدمتك الآن</a>`;
  return layout({ company, title: `مقالات ${company}`, description: "نصائح عملية في الكتابة والترجمة والسيرة الذاتية والإكسل.", canonical: `${origin}/blog`, body });
}

export function blogPost(company, origin, p, serviceName) {
  const body = `<article><h1>${esc(p.title)}</h1><div class="muted">${esc(p.created_at.slice(0, 10))}</div>${renderBody(p.body, p.title)}
<a class="cta" href="/shop">اطلب «${esc(serviceName || "خدمتك")}» من فريقنا الآن</a></article>`;
  return layout({ company, title: p.title, description: p.description, canonical: `${origin}/blog/${p.slug}`, body });
}

export function sitemap(origin, posts) {
  const urls = [`${origin}/shop`, `${origin}/blog`, ...posts.map((p) => `${origin}/blog/${p.slug}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `<url><loc>${esc(u)}</loc></url>`).join("\n") + "\n</urlset>";
}

export const robots = (origin) => `User-agent: *\nAllow: /shop\nAllow: /blog\nDisallow: /api/\nDisallow: /public/\nDisallow: /shop/order/\nSitemap: ${origin}/sitemap.xml\n`;
