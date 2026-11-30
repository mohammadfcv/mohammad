'use strict';
// المحرك: بيقرأ من الأمين كل فترة، بيحدّث النسخة بالذاكرة، وبيدفع التغييرات للمتاجر.

const { loadCatalog } = require('./catalog');
const { CatalogStore } = require('./store');
const { createWooTarget } = require('./targets/woocommerce');
const { createWebhookTarget } = require('./targets/webhook');

const FACTORIES = { woocommerce: createWooTarget, webhook: createWebhookTarget };

function buildTargets(cfg, opts) {
  return (cfg.targets || [])
    .filter((t) => t.enabled !== false)
    .map((t) => {
      const f = FACTORIES[t.type];
      if (!f) throw new Error(`نوع هدف غير معروف: ${t.type} (المتاح: ${Object.keys(FACTORIES).join(', ')})`);
      return f(t, opts);
    });
}

function createEngine(cfg, { db, fetchImpl, log = console.log } = {}) {
  const store = new CatalogStore(cfg.stateDir);
  const targets = buildTargets(cfg, { stateDir: cfg.stateDir, fetchImpl, log });
  const targetResults = {};
  let running = null;

  async function refreshOnce({ dryRun = false, push = true } = {}) {
    const started = Date.now();
    try {
      const catalog = await loadCatalog(db, cfg);
      const diff = store.update(catalog);
      for (const w of catalog.warnings) log(`تنبيه: ${w}`);
      log(`قراءة الأمين: ${catalog.products.length} مادة، تغيّر ${diff.changed.length}، انحذف ${diff.deleted.length} (${Date.now() - started}ms)`);
      if (push) {
        for (const t of targets) {
          try {
            targetResults[t.name] = { at: new Date().toISOString(), ...(await t.push(catalog.products, { dryRun })) };
          } catch (e) {
            targetResults[t.name] = { at: new Date().toISOString(), error: e.message };
            log(`[${t.name}] خطأ: ${e.message}`);
          }
        }
      }
      return diff;
    } catch (e) {
      store.lastError = e.message;
      log(`خطأ بقراءة الأمين: ${e.message}`);
      throw e;
    }
  }

  // ما منسمح بقراءتين بنفس الوقت
  function refresh(opts) {
    if (!running) running = refreshOnce(opts).finally(() => { running = null; });
    return running;
  }

  let timer = null;
  function start(seconds) {
    const loop = async () => {
      try { await refresh(); } catch { /* انسجل */ }
      timer = setTimeout(loop, Math.max(15, seconds || 60) * 1000);
    };
    return loop();
  }
  const stop = () => timer && clearTimeout(timer);

  const status = () => ({
    lastRefresh: store.lastRefresh,
    lastError: store.lastError,
    seq: store.seq,
    products: store.catalog?.products.length || 0,
    targets: targets.map((t) => ({ ...t.status(), last: targetResults[t.name] || null })),
  });

  return { store, targets, refresh, start, stop, status };
}

module.exports = { createEngine, buildTargets };
