import { ask, NoKeyError } from "./claude.js";
import * as sources from "./sources.js";

// ---------------------------------------------------------------- the team
export const TEAM = {
  scout:    { name: "سامر",  role: "الباحث عن الفرص",   desc: "يمسح منصات العمل الحر ولوحات الوظائف والإنترنت كل 3 ساعات" },
  analyst:  { name: "ليلى",  role: "المحللة",           desc: "تقيّم كل فرصة: الملاءمة، فرصة الفوز، القيمة، والاحتيال" },
  writer:   { name: "كريم",  role: "كاتب العروض",       desc: "يكتب عرضاً مخصصاً لكل فرصة مؤهلة" },
  reviewer: { name: "نور",   role: "مراجعة الجودة",     desc: "تدقق كل عرض وتحسّنه وترفض أي ادعاء غير صحيح" },
  ceo:      { name: "يوسف",  role: "المدير التنفيذي",   desc: "يدير اجتماعات القرار معك ويجيب على أسئلتك" },
  executor: { name: "رامي",  role: "المنفّذ",           desc: "يقدّم العروض الموافق عليها عبر القنوات الرسمية" },
  delivery: { name: "هالة",  role: "فريق التسليم",      desc: "تنجز العمل المطلوب بعد الفوز بالمشروع" },
};

export const DEFAULT_SETTINGS = {
  company_name: "شركة الوكلاء",
  owner_name: "",
  services:
    "Arabic <-> English translation; content and article writing (Arabic and English); copywriting; " +
    "proofreading and editing; research reports; data entry and data cleaning; Excel / Google Sheets formulas and dashboards; " +
    "small Python or JavaScript scripts and automations; web scraping of public data; chatbot and prompt setup",
  keywords: "arabic translation, content writing, article writing, copywriting, data entry, excel, python script, web scraping, research, proofreading",
  min_budget_usd: "30",
  min_fit_score: "70",
  signature: "",
  apply_from_email: "",
};

export async function getSettings(env) {
  const { results } = await env.DB.prepare("SELECT key, value FROM settings").all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) s[r.key] = r.value;
  return s;
}

export async function log(env, agent, action) {
  await env.DB.prepare("INSERT INTO activity (agent, action) VALUES (?, ?)").bind(agent, action).run();
}

export async function say(env, agent, content, oppId = null) {
  await env.DB.prepare("INSERT INTO messages (opp_id, sender, content) VALUES (?, ?, ?)").bind(oppId, agent, content).run();
}

async function getMeta(env, key) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`_meta_${key}`).first();
  return row?.value ?? null;
}
async function setMeta(env, key, value) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(`_meta_${key}`, String(value)).run();
}
const hoursSince = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 3.6e6 : Infinity);

const ETHICS = `Hard rules for every member of this company:
- Never invent experience, past clients, reviews, portfolio links, certifications or numbers.
- Only promise what an AI-assisted team can really deliver with high quality.
- Be specific to the client's actual request. No generic filler.
- Flag anything that looks like a scam, unpaid "test" work, payment outside the platform, or requests that break the law or platform rules.`;

// ---------------------------------------------------------------- 1. scout
export async function scout(env) {
  const s = await getSettings(env);
  const keywords = s.keywords.split(",").map((k) => k.trim()).filter(Boolean);
  const found = [];
  const jobs = [
    ["freelancer", () => sources.freelancer(keywords)],
    ["remoteok", () => sources.remoteok()],
    ["weworkremotely", () => sources.weworkremotely()],
  ];
  // Remotive asks for at most 4 calls a day.
  if (hoursSince(await getMeta(env, "remotive_at")) >= 6) {
    jobs.push(["remotive", () => sources.remotive()]);
    await setMeta(env, "remotive_at", new Date().toISOString());
  }
  for (const [name, fn] of jobs) {
    try { found.push(...(await fn())); }
    catch (e) { await log(env, "scout", `تعذّر الوصول إلى ${name}: ${e.message}`); }
  }

  // Cheap pre-filter so the analyst only spends time on plausible work.
  const kw = keywords.map((k) => k.toLowerCase());
  const minBudget = Number(s.min_budget_usd) || 0;
  const relevant = found.filter((o) => {
    if (o.source === "freelancer" && o.budget_usd != null && o.budget_usd < minBudget) return false;
    if (o.source === "freelancer") return true; // already matched by keyword search
    const text = `${o.title} ${o.description}`.toLowerCase();
    // Job boards are mostly full-time roles: keep only contract / freelance work in our field.
    const isGig = /freelanc|contract|part[- ]time|per project|gig|one[- ]off|short[- ]term/.test(text);
    return isGig && kw.some((k) => k.split(" ").every((w) => text.includes(w)));
  });

  let added = 0;
  for (const o of relevant) {
    const r = await env.DB.prepare(
      `INSERT OR IGNORE INTO opportunities (source, external_id, url, title, description, budget, budget_usd, contact_email, posted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(o.source, o.external_id, o.url, o.title, o.description, o.budget, o.budget_usd, o.contact_email, o.posted_at).run();
    added += r.meta.changes;
  }
  await log(env, "scout", `مسح ${found.length} إعلاناً، ${relevant.length} منها ضمن تخصصنا، أضاف ${added} فرصة جديدة`);
  return added;
}

// Once a day the scout also searches the open web for freelance requests.
export async function webScout(env) {
  if (hoursSince(await getMeta(env, "webscout_at")) < 24) return 0;
  const s = await getSettings(env);
  const list = await ask(env, {
    effort: "high",
    tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 8 }],
    system: `You are the opportunity scout of a small AI-assisted services company.\n${ETHICS}`,
    prompt: `Search the web for paid freelance projects or gigs posted in the last 3 days that match these services:
${s.services}

Only include listings that: are still open, state or imply payment, have a public URL, and are something the client is asking someone to do (not ads for services).
Prefer listings that accept applications by email or through a public form.
Return ONLY a JSON array (max 10 items) in a \`\`\`json block, each item:
{"url": "...", "title": "...", "description": "what the client needs, 2-6 sentences", "budget": "as stated or empty", "contact_email": "if the listing shows one, else null"}`,
  });
  await setMeta(env, "webscout_at", new Date().toISOString());
  let added = 0;
  for (const o of Array.isArray(list) ? list : []) {
    if (!o?.url || !o?.title) continue;
    const r = await env.DB.prepare(
      `INSERT OR IGNORE INTO opportunities (source, external_id, url, title, description, budget, contact_email)
       VALUES ('web', ?, ?, ?, ?, ?, ?)`
    ).bind(o.url, o.url, o.title, o.description || "", o.budget || "", o.contact_email || null).run();
    added += r.meta.changes;
  }
  await log(env, "scout", `بحث في الإنترنت المفتوح ووجد ${added} فرصة جديدة`);
  return added;
}

// ---------------------------------------------------------------- 2. analyst
const ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "fit_score", "win_probability", "estimated_value_usd", "recommended_bid", "bid_currency",
    "delivery_days", "scam_risk", "deliverable_by_team", "summary_ar", "reasons_ar", "risks_ar"],
  properties: {
    verdict: { type: "string", enum: ["pursue", "skip"] },
    fit_score: { type: "integer", description: "0-100: how well this matches our services and quality bar" },
    win_probability: { type: "integer", description: "0-100 realistic chance a well-written proposal wins" },
    estimated_value_usd: { type: "number" },
    recommended_bid: { type: "number", description: "in the listing's own currency; 0 if not applicable" },
    bid_currency: { type: "string" },
    delivery_days: { type: "integer" },
    scam_risk: { type: "string", enum: ["low", "medium", "high"] },
    deliverable_by_team: { type: "boolean", description: "Can an AI-assisted team deliver this at high quality without physical presence, phone calls, or credentials we don't have?" },
    summary_ar: { type: "string", description: "One or two sentences in Arabic: what the client wants" },
    reasons_ar: { type: "array", items: { type: "string" } },
    risks_ar: { type: "array", items: { type: "string" } },
  },
};

export async function analyze(env, limit = 6) {
  const s = await getSettings(env);
  // Old unanalyzed items are stale: close them so the team focuses on fresh work.
  await env.DB.prepare(`UPDATE opportunities SET status='skipped', ceo_note='قديمة' WHERE status='new' AND created_at < datetime('now','-5 days')`).run();
  const { results } = await env.DB.prepare(
    `SELECT * FROM opportunities WHERE status='new'
     ORDER BY (source='freelancer' OR source='web' OR contact_email IS NOT NULL) DESC, created_at DESC LIMIT ?`
  ).bind(limit).all();

  let qualified = 0;
  for (const o of results) {
    try {
      const a = await ask(env, {
        effort: "high",
        maxTokens: 8000,
        schema: ANALYSIS_SCHEMA,
        system: `You are the senior analyst of "${s.company_name}", an AI-assisted services company.
Our services: ${s.services}
Minimum worthwhile budget: $${s.min_budget_usd}.
Be strict and realistic: the owner's time and reputation are on the line. Full-time employment roles are usually a "skip" unless they are clearly contract/freelance and fully remote.
${ETHICS}`,
        prompt: `Evaluate this opportunity.\n\nSource: ${o.source}\nTitle: ${o.title}\nBudget: ${o.budget || "not stated"}\nPosted: ${o.posted_at || "?"}\nURL: ${o.url}\n\nDescription:\n${o.description}`,
      });
      const pass = a.verdict === "pursue" && a.deliverable_by_team && a.scam_risk !== "high" && a.fit_score >= Number(s.min_fit_score);
      await env.DB.prepare(
        `UPDATE opportunities SET status=?, fit_score=?, win_prob=?, est_value_usd=?, bid_amount=?, bid_currency=?, delivery_days=?,
         scam_risk=?, analysis=?, updated_at=datetime('now') WHERE id=?`
      ).bind(pass ? "qualified" : "skipped", a.fit_score, a.win_probability, a.estimated_value_usd, a.recommended_bid,
        a.bid_currency, a.delivery_days, a.scam_risk, JSON.stringify(a), o.id).run();
      if (pass) qualified++;
    } catch (e) {
      if (e instanceof NoKeyError) throw e;
      await env.DB.prepare(`UPDATE opportunities SET status='error', ceo_note=? WHERE id=?`).bind(e.message, o.id).run();
    }
  }
  if (results.length) await log(env, "analyst", `حللت ${results.length} فرصة، ${qualified} منها مؤهلة`);
  return qualified;
}

// ---------------------------------------------------------------- 3. writer + 4. reviewer + 5. CEO
const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "issues_ar", "final_proposal", "email_subject"],
  properties: {
    score: { type: "integer", description: "0-100 quality of the ORIGINAL draft" },
    issues_ar: { type: "array", items: { type: "string" }, description: "Problems found, in Arabic" },
    final_proposal: { type: "string", description: "The corrected, final proposal text ready to send" },
    email_subject: { type: "string" },
  },
};

export async function draft(env, limit = 3) {
  const s = await getSettings(env);
  const { results } = await env.DB.prepare(
    `SELECT * FROM opportunities WHERE status='qualified' ORDER BY fit_score * win_prob DESC LIMIT ?`
  ).bind(limit).all();

  for (const o of results) {
    try {
      const a = JSON.parse(o.analysis);
      const sign = s.signature || s.owner_name || s.company_name;

      const proposal = await ask(env, {
        effort: "high",
        maxTokens: 8000,
        system: `You are the proposal writer of "${s.company_name}". Our services: ${s.services}
Write in the same language as the client's listing. 120-250 words. Structure: show you understood the exact need,
a short concrete plan, delivery time (${a.delivery_days} days), price (${a.recommended_bid} ${a.bid_currency}) if relevant, one smart question, sign-off "${sign}".
${ETHICS}`,
        prompt: `Listing: ${o.title}\nBudget: ${o.budget}\n\n${o.description}\n\nAnalyst notes: ${a.reasons_ar.join(" | ")}\n\nWrite the proposal text only.`,
      });

      const review = await ask(env, {
        effort: "high",
        maxTokens: 10000,
        schema: REVIEW_SCHEMA,
        system: `You are the quality reviewer of "${s.company_name}". Check the draft against the listing line by line:
every requirement addressed, no invented claims, correct language and tone, clear price and timeline, no spelling errors.
Then produce the corrected final version. ${ETHICS}`,
        prompt: `Listing: ${o.title}\nBudget: ${o.budget}\n\n${o.description}\n\n--- DRAFT ---\n${proposal}`,
      });

      const ceo = await ask(env, {
        effort: "medium",
        maxTokens: 2000,
        system: `أنت يوسف، المدير التنفيذي لشركة "${s.company_name}". تكتب لصاحب الشركة توصية قصيرة جداً بالعربية (سطران أو ثلاثة) لاجتماع القرار: هل نتقدم أم لا ولماذا، مع ذكر المبلغ وفرصة الفوز وأهم خطر. بدون مقدمات.`,
        prompt: `الفرصة: ${o.title}\nالميزانية: ${o.budget}\nالتحليل: ${JSON.stringify(a)}\nتقييم الجودة: ${review.score}/100، ملاحظات: ${review.issues_ar.join("، ")}`,
      });

      await env.DB.prepare(
        `UPDATE opportunities SET status='awaiting_decision', proposal=?, review=?, ceo_note=?, updated_at=datetime('now') WHERE id=?`
      ).bind(review.final_proposal, JSON.stringify(review), ceo, o.id).run();
      await say(env, "ceo", `📋 بند جديد على جدول الأعمال: «${o.title}»\n${ceo}`, o.id);
      await log(env, "writer", `كتب عرضاً لـ «${o.title}»`);
      await log(env, "reviewer", `راجعت العرض (${review.score}/100) وصححت ${review.issues_ar.length} ملاحظة`);
    } catch (e) {
      if (e instanceof NoKeyError) throw e;
      await env.DB.prepare(`UPDATE opportunities SET status='error', ceo_note=? WHERE id=?`).bind(e.message, o.id).run();
    }
  }
  return results.length;
}

// ---------------------------------------------------------------- 6. executor
export async function execute(env, o) {
  const s = await getSettings(env);
  const review = o.review ? JSON.parse(o.review) : {};
  let result;

  if (o.source === "freelancer" && env.FREELANCER_TOKEN && env.FREELANCER_USER_ID) {
    // Official Freelancer.com bids API, with the owner's own token.
    const r = await fetch("https://www.freelancer.com/api/projects/0.1/bids/", {
      method: "POST",
      headers: { "Content-Type": "application/json", "freelancer-oauth-v1": env.FREELANCER_TOKEN },
      body: JSON.stringify({
        project_id: Number(o.external_id),
        bidder_id: Number(env.FREELANCER_USER_ID),
        amount: o.bid_amount,
        period: o.delivery_days || 3,
        milestone_percentage: 100,
        description: o.proposal,
      }),
    });
    const body = await r.text();
    result = r.ok ? { status: "submitted", note: "تم تقديم العرض على Freelancer.com" } : { status: "error", note: `Freelancer رفض العرض: ${body.slice(0, 300)}` };
  } else if (o.contact_email && env.RESEND_API_KEY && s.apply_from_email) {
    // The listing asks for applications by email: send one personal email.
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.RESEND_API_KEY}` },
      body: JSON.stringify({
        from: `${s.signature || s.company_name} <${s.apply_from_email}>`,
        to: [o.contact_email],
        reply_to: s.apply_from_email,
        subject: review.email_subject || `Re: ${o.title}`,
        text: o.proposal,
      }),
    });
    const body = await r.text();
    result = r.ok ? { status: "submitted", note: `أُرسل العرض بالبريد إلى ${o.contact_email}` } : { status: "error", note: `فشل الإرسال: ${body.slice(0, 300)}` };
  } else {
    result = { status: "needs_manual", note: "لا توجد قناة رسمية مفعّلة لهذه المنصة: العرض جاهز للنسخ واللصق من رابط الإعلان." };
  }

  await env.DB.prepare(`UPDATE opportunities SET status=?, submit_result=?, updated_at=datetime('now') WHERE id=?`)
    .bind(result.status, result.note, o.id).run();
  await say(env, "executor", result.note, o.id);
  await log(env, "executor", `«${o.title}»: ${result.note}`);
  return result;
}

// ---------------------------------------------------------------- 7. delivery
export async function deliver(env, o, clientNotes = "") {
  const s = await getSettings(env);
  const work = await ask(env, {
    effort: "high",
    maxTokens: 32000,
    system: `You are the delivery team of "${s.company_name}". Produce the actual deliverable the client asked for, complete and ready to hand over,
in the client's language. If something essential is missing, produce the best complete version and list the open questions at the end. ${ETHICS}`,
    prompt: `Project: ${o.title}\n\nClient request:\n${o.description}\n\nOur accepted proposal:\n${o.proposal}\n\nExtra notes from the client/owner:\n${clientNotes || "none"}`,
  });
  const check = await ask(env, {
    effort: "high",
    maxTokens: 4000,
    system: "أنتِ نور، مراجعة الجودة. قيّمي التسليم مقابل طلب العميل بالعربية: نسبة اكتمال من 100، وأهم 3 ملاحظات إن وجدت. باختصار.",
    prompt: `الطلب:\n${o.description}\n\nالتسليم:\n${work.slice(0, 30000)}`,
  });
  await env.DB.prepare(`UPDATE opportunities SET status='delivered', deliverable=?, updated_at=datetime('now') WHERE id=?`).bind(work, o.id).run();
  await say(env, "delivery", `✅ أنهينا العمل على «${o.title}».\nتقييم الجودة: ${check}`, o.id);
  await log(env, "delivery", `أنجزت العمل لـ «${o.title}»`);
}

// ---------------------------------------------------------------- CEO in the meeting room
export async function chat(env, text, oppId = null) {
  const s = await getSettings(env);
  await say(env, "owner", text, oppId);
  const stats = await env.DB.prepare(`SELECT status, COUNT(*) n FROM opportunities GROUP BY status`).all();
  const opp = oppId ? await env.DB.prepare("SELECT * FROM opportunities WHERE id=?").bind(oppId).first() : null;
  const { results: history } = await env.DB.prepare(
    `SELECT sender, content FROM messages WHERE ${oppId ? "opp_id = ?" : "opp_id IS NULL"} ORDER BY id DESC LIMIT 12`
  ).bind(...(oppId ? [oppId] : [])).all();

  const reply = await ask(env, {
    effort: "high",
    maxTokens: 4000,
    system: `أنت يوسف، المدير التنفيذي لشركة "${s.company_name}" التي يعمل فيها فريق وكلاء ذكاء اصطناعي.
صاحب الشركة لا يريد أن يتابع التفاصيل؛ يتخذ القرارات معك فقط. أجب بالعربية بوضوح واختصار، وبصدق تام: لا تعد بأرباح مضمونة ولا تخترع أرقاماً.
الفريق: ${Object.values(TEAM).map((t) => `${t.name} (${t.role})`).join("، ")}.
خدماتنا: ${s.services}
إحصاءات الفرص الآن: ${JSON.stringify(stats.results)}`,
    prompt: `${opp ? `البند المطروح: «${opp.title}»\nالميزانية: ${opp.budget}\nالتحليل: ${opp.analysis}\nالعرض: ${opp.proposal}\n\n` : ""}آخر المحادثة:\n${history.reverse().map((m) => `${m.sender}: ${m.content}`).join("\n")}\n\nرد على آخر رسالة من صاحب الشركة.`,
  });
  await say(env, "ceo", reply, oppId);
  return reply;
}

// ---------------------------------------------------------------- a full shift
export async function runShift(env) {
  const report = { ok: true };
  try {
    report.found = await scout(env);
    try { report.web = await webScout(env); } catch (e) { if (e instanceof NoKeyError) throw e; await log(env, "scout", `بحث الويب تعذّر: ${e.message}`); }
    report.qualified = await analyze(env, 8);
    report.drafted = await draft(env, 3);
  } catch (e) {
    report.ok = false;
    report.error = e instanceof NoKeyError ? "no_key" : e.message;
    await log(env, "ceo", e instanceof NoKeyError ? "الفريق متوقف: مفتاح Claude API غير مضاف بعد" : `خطأ في الوردية: ${e.message}`);
  }
  await setMeta(env, "last_shift", new Date().toISOString());
  return report;
}
