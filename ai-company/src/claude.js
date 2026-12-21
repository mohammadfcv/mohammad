import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

export class NoKeyError extends Error {}

/**
 * One call to Claude.
 * - schema: JSON schema -> returns the parsed object (structured outputs).
 * - tools: server tools such as web search (then JSON is pulled from the text).
 * Refusals fall back server-side ("default" routing) instead of just stopping.
 */
export async function ask(env, { system, prompt, schema, effort = "high", maxTokens = 16000, tools }) {
  if (!env.ANTHROPIC_API_KEY) throw new NoKeyError("ANTHROPIC_API_KEY is not set");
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
