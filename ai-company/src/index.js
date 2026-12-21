import { TEAM, DEFAULT_SETTINGS, getSettings, runShift, execute, deliver, chat, log } from "./agents.js";
import { NoKeyError, StopShift, engineName } from "./claude.js";
import * as freelancer from "./freelancer.js";
import { DASHBOARD } from "./dashboard.js";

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

    case "/api/chat":
      if (!body.text?.trim()) return json({ error: "empty" }, 400);
      return json({ reply: await chat(env, body.text.trim().slice(0, 4000), body.opp_id || null) });

    case "/api/settings": {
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
    return new Response(DASHBOARD, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:",
        "Referrer-Policy": "no-referrer",
      },
    });
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runShift(env));
  },
};
