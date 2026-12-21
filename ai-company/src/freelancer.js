// Freelancer.com official API, used with the owner's own access token.
const API = "https://www.freelancer.com/api";

// Two ways the API may expect the token; the working one is remembered at connect time.
const HEADERS = {
  oauth: (t) => ({ "freelancer-oauth-v1": t }),
  bearer: (t) => ({ Authorization: `Bearer ${t}` }),
};

async function setSecret(env, key, value) {
  await env.DB.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(`_secret_${key}`, String(value)).run();
}
async function getSecret(env, key) {
  return (await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(`_secret_${key}`).first())?.value ?? null;
}

/** Connection details: Worker secrets win, else what was saved from the dashboard. */
export async function getAuth(env) {
  const token = env.FREELANCER_TOKEN || (await getSecret(env, "freelancer_token"));
  if (!token) return null;
  return {
    token,
    style: (await getSecret(env, "freelancer_header")) || "oauth",
    userId: env.FREELANCER_USER_ID || (await getSecret(env, "freelancer_user_id")),
    username: await getSecret(env, "freelancer_username"),
  };
}

async function call(auth, path, init = {}) {
  const r = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...HEADERS[auth.style](auth.token), ...(init.headers || {}) },
  });
  const body = await r.json().catch(() => ({}));
  return { ok: r.ok && body.status === "success", status: r.status, body };
}

/** Check a token against the account it belongs to, and save it. */
export async function connect(env, token) {
  for (const style of Object.keys(HEADERS)) {
    const res = await call({ token, style }, "/users/0.1/self/");
    if (res.ok && res.body.result?.id) {
      const u = res.body.result;
      await setSecret(env, "freelancer_token", token);
      await setSecret(env, "freelancer_header", style);
      await setSecret(env, "freelancer_user_id", u.id);
      await setSecret(env, "freelancer_username", u.username || "");
      return { ok: true, username: u.username, id: u.id };
    }
  }
  return { ok: false, error: "Freelancer لم يقبل الرمز. تأكد أنك نسخته كاملاً وأنه ما زال صالحاً." };
}

export async function disconnect(env) {
  await env.DB.prepare("DELETE FROM settings WHERE key LIKE '\\_secret\\_freelancer%' ESCAPE '\\'").run();
}

export async function placeBid(env, o) {
  const auth = await getAuth(env);
  if (!auth?.userId) return { ok: false, error: "not connected" };
  const res = await call(auth, "/projects/0.1/bids/", {
    method: "POST",
    body: JSON.stringify({
      project_id: Number(o.external_id),
      bidder_id: Number(auth.userId),
      amount: o.bid_amount,
      period: o.delivery_days || 3,
      milestone_percentage: 100,
      description: o.proposal,
    }),
  });
  if (res.ok) return { ok: true, bidId: res.body.result?.id ?? null };
  return { ok: false, error: res.body.message || `HTTP ${res.status}` };
}

/** Did the client award us the project? (best effort: reads the bid's award status) */
export async function bidAwarded(env, bidId) {
  const auth = await getAuth(env);
  if (!auth || !bidId) return null;
  const res = await call(auth, `/projects/0.1/bids/${bidId}/`);
  if (!res.ok) return null;
  const st = String(res.body.result?.award_status || "").toLowerCase();
  return st === "awarded" || st === "accepted";
}
