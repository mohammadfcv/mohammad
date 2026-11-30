'use strict';
// بيبعت المواد يلي تغيّرت (POST JSON) لأي رابط: متجر مبرمج خصيصاً، n8n، Zapier، إلخ.
// كل طلب موقّع بـ HMAC-SHA256 بالهيدر X-Ameen-Signature حتى الطرف التاني يتأكد إنو الطلب منك.

const path = require('path');
const crypto = require('crypto');
const { request, chunk } = require('./http');
const { readJson, writeJson, hashOf } = require('../store');

function createWebhookTarget(t, { stateDir, fetchImpl = globalThis.fetch, log = console.log } = {}) {
  if (!t.url) throw new Error(`الهدف ${t.name}: لازم url`);
  const name = t.name || 'webhook';
  const stateFile = stateDir ? path.join(stateDir, `target-${name.replace(/[^\w-]/g, '_')}.json`) : null;
  const state = { sent: {}, ...(stateFile ? readJson(stateFile, {}) : {}) };

  async function push(products, { dryRun = false } = {}) {
    const isDry = dryRun || !!t.dryRun;
    const seen = new Set(products.map((p) => p.guid));
    const changed = products.filter((p) => state.sent[p.guid] !== hashOf(p));
    const deleted = Object.keys(state.sent).filter((guid) => !seen.has(guid));
    if (!changed.length && !deleted.length) return { target: name, sent: 0 };
    if (isDry) {
      log(`[${name}] (تجربة) رح ينبعت ${changed.length} مادة متغيرة و ${deleted.length} محذوفة`);
      return { target: name, sent: 0, dryRun: true, planned: changed.length };
    }
    const batches = chunk(changed, t.batchSize || 200);
    if (!batches.length) batches.push([]);
    let sent = 0;
    for (let i = 0; i < batches.length; i++) {
      const payload = JSON.stringify({
        event: 'ameen.products.changed',
        sentAt: new Date().toISOString(),
        products: batches[i],
        deleted: i === 0 ? deleted : [],
      });
      const headers = { 'Content-Type': 'application/json', 'User-Agent': 'ameen-sync' };
      if (t.secret) headers['X-Ameen-Signature'] = 'sha256=' + crypto.createHmac('sha256', t.secret).update(payload).digest('hex');
      await request(fetchImpl, t.url, { method: 'POST', headers, body: payload });
      for (const p of batches[i]) state.sent[p.guid] = hashOf(p);
      if (i === 0) for (const d of deleted) delete state.sent[d];
      sent += batches[i].length;
      if (stateFile) writeJson(stateFile, state);
    }
    return { target: name, sent, deleted: deleted.length };
  }

  return { name, type: 'webhook', push, status: () => ({ name, type: 'webhook', tracked: Object.keys(state.sent).length }) };
}

module.exports = { createWebhookTarget };
