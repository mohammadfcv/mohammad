import { TEAM, DEFAULT_SETTINGS, getSettings, runShift, execute, deliver, chat, log } from "./agents.js";
import { NoKeyError, StopShift, engineName } from "./claude.js";
import * as freelancer from "./freelancer.js";
import { DASHBOARD } from "./dashboard.js";
import * as shop from "./shop.js";
import { shopPage } from "./shoppage.js";

const PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:",
  "Referrer-Policy": "no-referrer",
};

// Public endpoints of the shop (no admin key).
async function publicApi(request, env, path) {
  if (path === "/public/services") {
    const s = await getSettings(env);
    if (!s.wallet_address) return json({ error: "المتجر غير مفعّل بعد" });
    return json(Object.fromEntries(Object.entries(shop.SERVICES).map(([k, v]) =>
      [k, { name: v.name, hint: v.hint, perWords: v.perWords, min: v.min, price: v.price }])));
  }
  if (path === "/public/order" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    return json(await shop.createOrder(env, body.service, body.details));
  }
  const m = path.match(/^\/public\/order\/([a-f0-9]{32})$/);
  if (m) return json((await shop.publicOrder(env, m[1])) || { error: "not found" });
  return json({ error: "not found" }, 404);
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });

function authorized(request, env) {
  const key = request.headers.get("x-admin-key") || "";
  if (!env.ADMIN_KEY || key.length !== env.ADMIN_KEY.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ env.ADMIN_KEY.charCodeAt(i);
  return diff === 0;
}

async function state(env) {
  const db = env.DB;
  const settings = await getSettings(env);
  const meta = await db.prepare("SELECT key, value FROM settings WHERE key LIKE '\\_meta\\_%' ESCAPE '\\'").all();
  const agenda = await db.prepare(
    `SELECT id, source, url, title, budget, fit_score, win_prob, est_value_usd, bid_amount, bid_currency, delivery_days,
            scam_risk, analysis, proposal, review, ceo_note, contact_email
     FROM opportunities WHERE status='awaiting_decision' ORDER BY fit_score * win_prob DESC`
  ).all();
  const orders = await db.prepare(
    `SELECT id, token, service, words, amount, status, review, created_at, paid_at, delivered_at
     FROM orders WHERE status != 'expired' OR created_at > datetime('now','-2 days') ORDER BY id DESC LIMIT 50`
  ).all();
  const earned = await db.prepare("SELECT COALESCE(SUM(CAST(amount AS REAL)),0) total, COUNT(*) n FROM orders WHERE status IN ('paid','delivered','error')").first();
  const deals = await db.prepare(
    `SELECT id, source, url, title, budget, status, bid_amount, bid_currency, submit_result, deliverable, proposal, updated_at
     FROM opportunities WHERE status IN ('approved','submitted','needs_manual','won','delivered','lost') ORDER BY updated_at DESC LIMIT 50`
  ).all();
  const counts = await db.prepare("SELECT status, COUNT(*) n FROM opportunities GROUP BY status").all();
  const activity = await db.prepare("SELECT agent, action, created_at FROM activity ORDER BY id DESC LIMIT 40").all();
  const messages = await db.prepare("SELECT id, opp_id, sender, content, created_at FROM messages ORDER BY id DESC LIMIT 60").all();
  const fl = await freelancer.getAuth(env);
  const publicSettings = Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, settings[k]]));
  return {
    team: TEAM,
    settings: publicSettings,
    meta: Object.fromEntries(meta.results.map((r) => [r.key.replace("_meta_", ""), r.value])),
    agenda: agenda.results,
    orders: orders.results.map((o) => ({ ...o, service_name: shop.SERVICES[o.service]?.name })),
    earned,
    deals: deals.results,
    counts: Object.fromEntries(counts.results.map((r) => [r.status, r.n])),
    activity: activity.results,
    messages: messages.results.reverse(),
    channels: {
      claude: Boolean(env.ANTHROPIC_API_KEY),
      engine: engineName(env),
      freelancer: Boolean(fl),
      freelancer_user: fl?.username || null,
      email: Boolean(env.RESEND_API_KEY && settings.apply_from_email),
    },
  };
}

async function api(request, env, path) {
  if (!authorized(request, env)) return json({ error: "unauthorized" }, 401);
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  const getOpp = (id) => env.DB.prepare("SELECT * FROM opportunities WHERE id=?").bind(Number(id)).first();

  switch (path) {
    case "/api/state":
      return json(await state(env));

    case "/api/run":
      return json(await runShift(env));

    case "/api/decide": {
      const o = await getOpp(body.id);
      if (!o || o.status !== "awaiting_decision") return json({ error: "not on the agenda" }, 400);
      if (body.decision === "approve") {
        if (body.bid_amount) {
          await env.DB.prepare("UPDATE opportunities SET bid_amount=? WHERE id=?").bind(Number(body.bid_amount), o.id).run();
          o.bid_amount = Number(body.bid_amount);
        }
        await env.DB.prepare("UPDATE opportunities SET status='approved', owner_note=? WHERE id=?").bind(body.note || "", o.id).run();
        await log(env, "ceo", `صاحب الشركة وافق على «${o.title}»`);
        return json(await execute(env, o));
      }
      await env.DB.prepare("UPDATE opportunities SET status='rejected', owner_note=? WHERE id=?").bind(body.note || "", o.id).run();
      await log(env, "ceo", `صاحب الشركة رفض «${o.title}»`);
      return json({ status: "rejected" });
    }

    case "/api/outcome": {
      const o = await getOpp(body.id);
      if (!o) return json({ error: "not found" }, 404);
      if (body.outcome === "lost") {
        await env.DB.prepare("UPDATE opportunities SET status='lost' WHERE id=?").bind(o.id).run();
        return json({ status: "lost" });
      }
      await env.DB.prepare("UPDATE opportunities SET status='won' WHERE id=?").bind(o.id).run();
      await log(env, "ceo", `🎉 فزنا بـ «${o.title}»`);
      await deliver(env, o, body.notes || "");
      return json({ status: "delivered" });
    }

    case "/api/freelancer/connect":
      if (!body.token?.trim()) return json({ error: "empty" }, 400);
      return json(await freelancer.connect(env, body.token.trim()));

    case "/api/freelancer/disconnect":
      await freelancer.disconnect(env);
      return json({ ok: true });

    case "/api/order/retry":
      await env.DB.prepare("UPDATE orders SET status='paid' WHERE id=? AND status='error'").bind(Number(body.id)).run();
      await shop.processPaidOrders(env, 1);
      return json({ ok: true });

    case "/api/chat":
      if (!body.text?.trim()) return json({ error: "empty" }, 400);
      return json({ reply: await chat(env, body.text.trim().slice(0, 4000), body.opp_id || null) });

    case "/api/settings": {
      if (body.wallet_address && !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(body.wallet_address.trim()))
        return json({ error: "عنوان المحفظة لازم يكون عنوان TRC20 (يبدأ بحرف T وطوله 34 حرف)" }, 400);
      if (body.wallet_address) body.wallet_address = body.wallet_address.trim();
      for (const k of Object.keys(DEFAULT_SETTINGS)) {
        if (typeof body[k] === "string") {
          await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
            .bind(k, body[k].slice(0, 4000)).run();
        }
      }
      return json({ ok: true });
    }
  }
  return json({ error: "not found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env, url.pathname);
      } catch (e) {
        if (e instanceof NoKeyError) return json({ error: "no_key" }, 503);
        if (e instanceof StopShift) return json({ error: "انتهت الحصة المجانية لليوم. الفريق يكمل غداً." }, 503);
        return json({ error: e.message }, 500);
      }
    }
    if (url.pathname.startsWith("/public/")) {
      try { return await publicApi(request, env, url.pathname); }
      catch (e) { return json({ error: "خطأ مؤقت، حاول مرة ثانية" }, 500); }
    }
    if (url.pathname === "/shop" || url.pathname.startsWith("/shop/")) {
      const s = await getSettings(env);
      return new Response(shopPage(s.company_name), { headers: PAGE_HEADERS });
    }
    return new Response(DASHBOARD, { headers: PAGE_HEADERS });
  },

  async scheduled(event, env, ctx) {
    if (event.cron === "*/5 * * * *") {
      // Every 5 minutes: check the wallet for payments and deliver paid orders.
      ctx.waitUntil(shop.checkPayments(env).then(() => shop.processPaidOrders(env, 1)));
    } else {
      ctx.waitUntil(runShift(env));
    }
  },
};
