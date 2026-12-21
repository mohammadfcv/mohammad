import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

// Free engine: Cloudflare Workers AI (10,000 neurons a day at no charge, no key needed).
export const FREE_MODEL = "@cf/openai/gpt-oss-120b";

export class NoKeyError extends Error {}
// The engine cannot work right now (free daily allowance used up, outage): stop the shift, retry next time.
export class StopShift extends Error {}
// The free engine has no web search.
export class Unsupported extends Error {}

export const engineName = (env) => (env.ANTHROPIC_API_KEY ? "claude" : env.AI ? "free" : "none");

/**
 * One call to Claude.
 * - schema: JSON schema -> returns the parsed object (structured outputs).
 * - tools: server tools such as web search (then JSON is pulled from the text).
 * Refusals fall back server-side ("default" routing) instead of just stopping.
 */
export async function ask(env, opts) {
  if (env.ANTHROPIC_API_KEY) return askClaude(env, opts);
  if (env.AI) return askFree(env, opts);
  throw new NoKeyError("no AI engine configured");
}

async function askFree(env, { system, prompt, schema, maxTokens = 8000, tools }) {
  if (tools) throw new Unsupported("web search needs Claude");
  let res;
  try {
    res = await env.AI.run(FREE_MODEL, {
      messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }],
      max_tokens: maxTokens,
      ...(schema ? { response_format: { type: "json_schema", json_schema: schema } } : {}),
    });
  } catch (e) {
    throw new StopShift(`Workers AI: ${e.message}`);
  }
  const text = res?.choices?.[0]?.message?.content ?? res?.response ?? "";
  if (!text) throw new Error("empty answer from the free model");
  return schema ? (typeof text === "string" ? JSON.parse(text) : text) : String(text).trim();
}

async function askClaude(env, { system, prompt, schema, effort = "high", maxTokens = 16000, tools }) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

  const outputConfig = { effort };
  if (schema) outputConfig.format = { type: "json_schema", schema };

  const messages = [{ role: "user", content: prompt }];
  for (let turn = 0; turn < 5; turn++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages,
      output_config: outputConfig,
      ...(tools ? { tools } : {}),
    });

    // Long server-tool turns (web search) can pause: send the turn back to continue it.
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    if (res.stop_reason === "refusal") {
      throw new Error(`Claude declined (${res.stop_details?.category ?? "unknown"})`);
    }
    if (res.stop_reason === "max_tokens") throw new Error("Answer was cut off (max_tokens)");

    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    if (schema) return JSON.parse(text);
    if (tools) return extractJson(text);
    return text.trim();
  }
  throw new Error("Claude kept pausing; gave up after 5 turns");
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
  return JSON.parse(raw);
}
