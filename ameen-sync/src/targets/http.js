'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// fetch مع إعادة محاولة عند انقطاع الشبكة أو أخطاء 429/5xx
async function request(fetchImpl, url, opts = {}, { retries = 3, baseDelay = 1000 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetchImpl(url, opts);
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} من ${new URL(url).host}`);
      } else {
        const text = await res.text();
        let body;
        try { body = text ? JSON.parse(text) : null; } catch { body = text; }
        if (!res.ok) {
          const msg = (body && body.message) || String(text).slice(0, 300);
          const e = new Error(`HTTP ${res.status}: ${msg}`);
          e.status = res.status;
          throw e;
        }
        return body;
      }
    } catch (e) {
      if (e.status) throw e; // خطأ 4xx: ما في داعي نعيد
      lastErr = e;
    }
    if (i < retries) await sleep(baseDelay * 2 ** i);
  }
  throw lastErr;
}

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};

module.exports = { request, chunk, sleep };
