'use strict';
// نسخة بالذاكرة من آخر قراءة للأمين + رقم إصدار لكل مادة.
// كل ما تتغير مادة (سعر/كمية/اسم...) بياخد رقم إصدار جديد، فالمتجر بيسأل:
// "شو تغيّر من بعد الإصدار N؟" وبياخد بس الفروقات.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const hashOf = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

class CatalogStore {
  constructor(stateDir) {
    this.file = stateDir ? path.join(stateDir, 'versions.json') : null;
    const st = this.file ? readJson(this.file, null) : null;
    this.seq = st?.seq || 0;
    this.items = st?.items || {}; // guid -> { h: hash|null, v: version }
    this.catalog = null;
    this.byGuid = new Map();
    this.byKey = new Map();
    this.lastRefresh = null;
    this.lastError = null;
  }

  update(catalog) {
    const changed = [];
    const deleted = [];
    const seen = new Set();
    let next = this.seq;
    for (const p of catalog.products) {
      seen.add(p.guid);
      const h = hashOf(p);
      const cur = this.items[p.guid];
      if (!cur || cur.h !== h) {
        next += 1;
        this.items[p.guid] = { h, v: next };
        changed.push(p.guid);
      }
    }
    for (const [guid, it] of Object.entries(this.items)) {
      if (!seen.has(guid) && it.h !== null) {
        next += 1;
        this.items[guid] = { h: null, v: next };
        deleted.push(guid);
      }
    }
    this.seq = next;
    this.catalog = catalog;
    this.byGuid = new Map(catalog.products.map((p) => [p.guid, p]));
    this.byKey = new Map();
    for (const p of catalog.products) {
      for (const k of [p.code, ...p.barcodes, ...p.units.map((u) => u.barcode)]) {
        if (k && !this.byKey.has(k.toLowerCase())) this.byKey.set(k.toLowerCase(), p);
      }
    }
    this.lastRefresh = new Date().toISOString();
    this.lastError = null;
    if (this.file && (changed.length || deleted.length)) writeJson(this.file, { seq: this.seq, items: this.items });
    return { changed, deleted, seq: this.seq };
  }

  versionOf(guid) {
    return this.items[guid]?.v || 0;
  }

  find(key) {
    if (!key) return null;
    const k = String(key).toLowerCase();
    return this.byGuid.get(k) || this.byKey.get(k) || null;
  }

  // كل التغييرات بعد الإصدار since، مرتبة حسب رقم الإصدار (تعديلات وحذف مع بعض)
  changesSince(since) {
    const s = Number(since) || 0;
    const entries = [];
    for (const [guid, it] of Object.entries(this.items)) {
      if (it.v <= s) continue;
      if (it.h === null) entries.push({ version: it.v, guid, deleted: true });
      else if (this.byGuid.has(guid)) entries.push({ version: it.v, guid, product: this.byGuid.get(guid) });
    }
    entries.sort((a, b) => a.version - b.version);
    return { since: s, seq: this.seq, entries };
  }
}

module.exports = { CatalogStore, hashOf, readJson, writeJson };
