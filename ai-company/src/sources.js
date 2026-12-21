// Public, read-only sources of paid work. Each returns normalized opportunities:
// { source, external_id, url, title, description, budget, budget_usd, contact_email, posted_at }

const UA = { "User-Agent": "ai-company-scout/1.0" };
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

const stripHtml = (s = "") =>
  s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

const findEmail = (text) => {
  const m = (text || "").match(EMAIL_RE);
  return m && !/example\.|noreply|no-reply/i.test(m[0]) ? m[0] : null;
};

// Freelancer.com public projects API: real paid freelance projects.
export async function freelancer(keywords) {
  const out = [];
  for (const q of keywords.slice(0, 6)) {
    const url = `https://www.freelancer.com/api/projects/0.1/projects/active/?query=${encodeURIComponent(q)}` +
      `&limit=15&full_description=true&job_details=true&sort_field=time_updated`;
    const r = await fetch(url, { headers: UA });
    if (!r.ok) continue;
    const data = await r.json();
    for (const p of data?.result?.projects ?? []) {
      if (p.type && p.type !== "fixed" && p.type !== "hourly") continue;
      const rate = p.currency?.exchange_rate || 1;
      const max = p.budget?.maximum ?? p.budget?.minimum ?? 0;
      out.push({
        source: "freelancer",
        external_id: String(p.id),
        url: `https://www.freelancer.com/projects/${p.seo_url}`,
        title: p.title,
        description: stripHtml(p.description).slice(0, 4000),
        budget: `${p.budget?.minimum ?? "?"}-${p.budget?.maximum ?? "?"} ${p.currency?.code ?? ""} (${p.type})`,
        budget_usd: Math.round(max * rate),
        contact_email: null,
        posted_at: p.time_submitted ? new Date(p.time_submitted * 1000).toISOString() : null,
      });
    }
  }
  return out;
}

// RemoteOK public API (terms: link back and name Remote OK as the source; the dashboard does).
export async function remoteok() {
  const r = await fetch("https://remoteok.com/api", { headers: { "User-Agent": "Mozilla/5.0 ai-company-scout" } });
  if (!r.ok) return [];
  const data = await r.json();
  return data.filter((j) => j.id).slice(0, 60).map((j) => {
    const desc = stripHtml(j.description);
    return {
      source: "remoteok",
      external_id: String(j.id),
      url: j.url,
      title: `${j.position} — ${j.company}`,
      description: desc.slice(0, 4000),
      budget: j.salary_max ? `$${j.salary_min}-${j.salary_max}/yr` : "",
      budget_usd: j.salary_max || null,
      contact_email: findEmail(j.apply_url?.startsWith("mailto:") ? j.apply_url : desc),
      posted_at: j.date,
    };
  });
}

// Remotive public API (terms: at most 4 calls a day, link back, name Remotive as the source).
export async function remotive() {
  const r = await fetch("https://remotive.com/api/remote-jobs?limit=60", { headers: UA });
  if (!r.ok) return [];
  const data = await r.json();
  return (data.jobs ?? []).map((j) => {
    const desc = stripHtml(j.description);
    return {
      source: "remotive",
      external_id: String(j.id),
      url: j.url,
      title: `${j.title} — ${j.company_name}`,
      description: desc.slice(0, 4000),
      budget: j.salary || "",
      budget_usd: null,
      contact_email: findEmail(desc),
      posted_at: j.publication_date,
    };
  });
}

// We Work Remotely RSS feed.
export async function weworkremotely() {
  const r = await fetch("https://weworkremotely.com/remote-jobs.rss", { headers: UA });
  if (!r.ok) return [];
  const xml = await r.text();
  const items = xml.split("<item>").slice(1, 60);
  const tag = (s, t) => {
    const m = s.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`));
    return m ? m[1].trim() : "";
  };
  return items.map((it) => {
    const desc = stripHtml(tag(it, "description"));
    const link = tag(it, "link");
    return {
      source: "weworkremotely",
      external_id: tag(it, "guid") || link,
      url: link,
      title: stripHtml(tag(it, "title")),
      description: desc.slice(0, 4000),
      budget: "",
      budget_usd: null,
      contact_email: findEmail(desc),
      posted_at: tag(it, "pubDate"),
    };
  });
}
