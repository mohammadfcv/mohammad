import { ask } from "./claude.js";
import { getSettings, getMeta, setMeta, log, say } from "./agents.js";
import { SERVICES } from "./shop.js";

const TOPIC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "slug", "description", "service", "outline"],
  properties: {
    title: { type: "string", description: "Arabic title that matches what people actually search on Google" },
    slug: { type: "string", description: "short english kebab-case slug, 3-6 words" },
    description: { type: "string", description: "Arabic meta description, max 155 characters" },
    service: { type: "string", enum: Object.keys(SERVICES) },
    outline: { type: "array", items: { type: "string" } },
  },
};

const REVIEW_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "body", "social"],
  properties: {
    score: { type: "integer", description: "0-100 quality of the article before your fixes" },
    body: { type: "string", description: "the corrected final article, same format" },
    social: { type: "string", description: "Arabic post (max 450 characters) announcing the article, ending with a call to read it; no hashtags spam, max 3" },
  },
};

/** One useful article a day on the company blog, then announced on Telegram if connected. */
export async function dailyArticle(env, origin) {
  const last = await getMeta(env, "article_at");
  if (last && (Date.now() - Date.parse(last)) / 3.6e6 < 22) return null;
  const s = await getSettings(env);
  const { results: done } = await env.DB.prepare("SELECT title FROM posts ORDER BY id DESC LIMIT 60").all();

  const topic = await ask(env, {
    effort: "high",
    maxTokens: 3000,
    schema: TOPIC_SCHEMA,
    system: `You are the marketing lead of "${s.company_name}", which sells these services to Arabic speakers: ${Object.values(SERVICES).map((x) => x.name).join("، ")}.
Pick ONE article topic that Arabic-speaking people really search for and that naturally leads to one of our services (e.g. how to write a CV for a specific job, common Excel formulas, how to translate a document correctly).
Practical and evergreen. Never repeat an existing topic.
Never pick legal, medical, financial, immigration or "certified/official translation" topics: we are not certified and must not imply it.
Prefer topics where general knowledge is enough and mistakes are unlikely: CV and cover letters, everyday Excel formulas, writing tips, proofreading, social media writing, general translation tips.`,
    prompt: `Existing articles:\n${done.map((d) => "- " + d.title).join("\n") || "(none yet)"}\n\nGive the next topic.`,
  });

  const draft = await ask(env, {
    effort: "high",
    maxTokens: 8000,
    system: `أنت كاتب محتوى عربي محترف. اكتب مقالاً مفيداً فعلاً بالعربية الفصحى المبسطة، 700 إلى 1000 كلمة.
التنسيق: نص عادي، العناوين الفرعية تبدأ بـ "## "، والقوائم تبدأ بـ "- ". لا تستخدم ** ولا روابط.
لا تخترع إحصاءات أو دراسات أو اقتباسات أو أسماء هيئات أو قواميس. لا تكتب أي مصطلح أو معلومة لست متأكداً منها 100%. أعطِ أمثلة عملية.
لا تكرر العنوان في بداية النص. في الفقرة الأخيرة اذكر بلطف أن فريق "${s.company_name}" يقدم خدمة «${SERVICES[topic.service].name}» لمن يريد إنجازها بسرعة.`,
    prompt: `العنوان: ${topic.title}\nالمحاور: ${topic.outline.join(" | ")}`,
  });

  const review = await ask(env, {
    effort: "high",
    maxTokens: 9000,
    schema: REVIEW_SCHEMA,
    system: `أنتِ نور، مراجعة الجودة. دققي المقال: صحة المعلومات، اللغة، عدم وجود إحصاءات مخترعة، الفائدة العملية، والتنسيق (عناوين "## " وقوائم "- " فقط). احذفي أي معلومة أو مصطلح أو اسم هيئة أو مرجع لستِ متأكدة منه 100%، ولا تدّعي أن الشركة معتمدة. صححي كل شيء وأعيدي النسخة النهائية، واكتبي منشوراً قصيراً للإعلان عنه.`,
    prompt: `العنوان: ${topic.title}\n\n${draft}`,
  });
  await setMeta(env, "article_at", new Date().toISOString());
  if (review.score > 0 && review.score <= 10) review.score *= 10;
  if (review.score < 60) {
    await log(env, "reviewer", `رفضت مقال «${topic.title}» لضعف الجودة (${review.score}/100)`);
    return null;
  }

  const slug = (topic.slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "post") + "-" + Date.now().toString(36);
  await env.DB.prepare("INSERT INTO posts (slug, title, description, body, service, social) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(slug, topic.title, topic.description.slice(0, 200), review.body, topic.service, review.social).run();
  await log(env, "writer", `نشر مقال «${topic.title}» على مدونة الشركة`);

  const url = `${origin}/blog/${slug}`;
  if (await telegramPost(env, `${review.social}\n\n${url}`)) {
    await env.DB.prepare("UPDATE posts SET telegram_sent=1 WHERE slug=?").bind(slug).run();
  }
  return { title: topic.title, url };
}

// ---------------------------------------------------------------- Telegram channel (official Bot API)
async function secret(env, key) {
  return (await env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(`_secret_${key}`).first())?.value ?? null;
}

export async function telegramStatus(env) {
  const channel = await secret(env, "telegram_channel");
  return channel ? { channel } : null;
}

/** Save the bot token and channel after checking that the bot can post there. */
export async function telegramConnect(env, token, channel, origin) {
  channel = channel.trim();
  if (!channel.startsWith("@") && !/^-?\d+$/.test(channel)) channel = "@" + channel.replace(/^https?:\/\/t\.me\//, "");
  const me = await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json().catch(() => ({}));
  if (!me.ok) return { ok: false, error: "رمز البوت غير صحيح. انسخه كاملاً من BotFather." };
  const test = await (await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: channel, text: `أهلاً بكم في قناة ${(await getSettings(env)).company_name} 👋\nخدمات ترجمة وكتابة وإكسل: ${origin}/shop` }),
  })).json().catch(() => ({}));
  if (!test.ok) return { ok: false, error: "البوت ما قدر ينشر بالقناة. أضف البوت للقناة كمشرف (Admin) مع صلاحية النشر، وتأكد من اسم القناة." };
  for (const [k, v] of [["telegram_token", token], ["telegram_channel", channel]]) {
    await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(`_secret_${k}`, v).run();
  }
  return { ok: true, bot: me.result.username, channel };
}

export async function telegramDisconnect(env) {
  await env.DB.prepare("DELETE FROM settings WHERE key IN ('_secret_telegram_token','_secret_telegram_channel')").run();
}

async function telegramPost(env, text) {
  const token = await secret(env, "telegram_token");
  const channel = await secret(env, "telegram_channel");
  if (!token || !channel) return false;
  const r = await (await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: channel, text: text.slice(0, 4000) }),
  })).json().catch(() => ({}));
  if (!r.ok) await say(env, "ceo", `⚠️ ما قدرنا ننشر على تلغرام: ${r.description || "خطأ"}`);
  return Boolean(r.ok);
}
