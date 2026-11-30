#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { connect } = require('./db');
const { loadCatalog } = require('./catalog');
const { FIELDS } = require('./schema');
const { createEngine } = require('./engine');
const { createServer } = require('./server');

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? undefined : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true;
};
const log = (...m) => console.log(new Date().toISOString().replace('T', ' ').slice(0, 19), ...m);

function loadConfig() {
  const file = path.resolve(flag('config') || process.env.AMEEN_SYNC_CONFIG || 'config.json');
  if (!fs.existsSync(file)) {
    console.error(`ما لقيت ملف الإعدادات ${file}\nانسخ config.example.json لـ config.json وعدّل معلومات الاتصال.`);
    process.exit(1);
  }
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  cfg.stateDir = path.resolve(path.dirname(file), cfg.stateDir || 'data');
  if (process.env.AMEEN_SQL_PASSWORD) cfg.sql.password = process.env.AMEEN_SQL_PASSWORD;
  return cfg;
}

async function discover(cfg) {
  const db = await connect(cfg.sql);
  const t = { materials: 'mt000', stock: 'ms000', stores: 'st000', groups: 'gr000', currencies: 'my000', ...(cfg.ameen?.tables || {}) };
  const { resolveColumns } = require('./schema');
  const report = { database: cfg.sql.database, at: new Date().toISOString(), tables: {} };
  try {
    console.log(`\nنجح الاتصال (${db.driverName}). القاعدة المحددة: ${cfg.sql.database}`);
    try {
      const dbs = await db.listDatabases();
      report.databases = dbs;
      console.log(`قواعد البيانات على السيرفر: ${dbs.join(' | ')}`);
      for (const name of dbs) {
        try {
          const cols = await db.tableColumns(`${name}.mt000`);
          if (cols.length) console.log(`  • ${name}: فيها جدول مواد mt000`);
        } catch { /* ما في صلاحية على هالقاعدة */ }
      }
    } catch { /* ما في صلاحية */ }
    for (const [kind, table] of Object.entries(t)) {
      const cols = await db.tableColumns(table);
      const r = cols.length ? resolveColumns(kind, cols, cfg.ameen?.columns?.[kind]) : { map: {}, missing: ['(الجدول مش موجود)'] };
      const unmapped = cols.filter((c) => !Object.values(r.map).includes(c));
      report.tables[table] = { kind, exists: cols.length > 0, columns: cols, mapping: r.map, missing: r.missing, sample: cols.length ? await db.sample(table, kind === 'materials' ? 3 : 10) : [] };
      console.log(`\n=== ${table} (${kind}) ${cols.length ? `— ${cols.length} عمود` : '— غير موجود!'}`);
      if (!cols.length) continue;
      const found = Object.entries(r.map).filter(([, v]) => v).map(([k, v]) => (k === v ? k : `${k}=${v}`));
      const notFound = Object.keys(FIELDS[kind]).filter((k) => !r.map[k]);
      console.log(`  مربوط: ${found.join(', ')}`);
      if (notFound.length) console.log(`  مش موجود (عادي إذا مش مستخدم): ${notFound.join(', ')}`);
      if (r.missing.length) console.log(`  ⚠ ناقص أساسي: ${r.missing.join(', ')}`);
      if (unmapped.length) console.log(`  أعمدة تانية بالجدول: ${unmapped.join(', ')}`);
    }
    const catalog = await loadCatalog(db, cfg);
    report.firstProduct = catalog.products[0] || null;
    console.log(`\nالعملات: ${catalog.currencies.map((c) => `${c.code}=${c.rate}${c.isBase ? ' (أساسية)' : ''}`).join(' | ')}`);
    console.log(`المستودعات: ${catalog.stores.map((s) => `${s.code} ${s.name}`).join(' | ') || '-'}`);
    console.log(`عدد المواد: ${catalog.products.length}`);
    const sc = catalog.stockCheck;
    report.stockCheck = sc;
    const srcName = { ms000: `جدول ${t.stock}`, bills: 'الفواتير المرحّلة', none: 'بطاقة المادة بس (بدون مستودعات)' }[sc.source];
    console.log(`مصدر الكميات: ${srcName}`);
    if (sc.source !== 'none' && sc.total) {
      const pct = ((sc.matched / sc.total) * 100).toFixed(1);
      console.log(`مطابقة مجموع المستودعات مع الكمية ببطاقة المادة: ${sc.matched} من ${sc.total} (${pct}%)`);
      for (const x of sc.samples) console.log(`  ✗ ${x.code}: البطاقة ${x.cardQty} — المحسوب ${x.computed}`);
      if (sc.matched < sc.total) console.log('  إذا الفرق كبير، جرّب "stockSource": "bills" أو "ms000"، أو "includeUnposted": true، وقارن مع جرد المستودع بالأمين.');
    }
    for (const w of catalog.warnings) console.log(`⚠ ${w}`);
  } finally {
    await db.close();
  }
  fs.mkdirSync(cfg.stateDir, { recursive: true });
  const out = path.join(cfg.stateDir, 'discover-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`\nالتقرير الكامل (مع عينات من الجداول): ${out}`);
}

async function check(cfg, key) {
  const db = await connect(cfg.sql);
  try {
    const catalog = await loadCatalog(db, cfg);
    const k = key && String(key).toLowerCase();
    const p = k ? catalog.products.find((x) => x.code.toLowerCase() === k || x.barcodes.some((b) => b.toLowerCase() === k)) : catalog.products[0];
    if (!p) return console.log('ما لقيت المادة');
    console.log(JSON.stringify(p, null, 2));
    console.log('\nقارن الأسعار والكميات مع بطاقة المادة بالأمين. إذا الأسعار مضروبة أو مقسومة على سعر الصرف، غيّر ameen.pricesStoredIn');
  } finally {
    await db.close();
  }
}

function toCsv(products, cfg) {
  const currencies = cfg.ameen?.outputCurrencies?.length ? cfg.ameen.outputCurrencies : null;
  const rows = [];
  const header = new Set(['code', 'name', 'latinName', 'barcode', 'group', 'unitIndex', 'unit', 'factor', 'qtyTotal']);
  for (const p of products) {
    for (const u of p.units) {
      const r = { code: p.code, name: p.name, latinName: p.latinName, barcode: u.barcode || p.barcodes[0] || '', group: p.group?.name || '', unitIndex: u.index, unit: u.name, factor: u.factor, qtyTotal: u.stock.total };
      for (const [s, q] of Object.entries(u.stock.byStore)) { r[`qty_${s}`] = q; header.add(`qty_${s}`); }
      for (const [type, byCur] of Object.entries(u.prices)) {
        for (const [c, v] of Object.entries(byCur)) {
          if (currencies && !currencies.includes(c)) continue;
          r[`${type}_${c}`] = v; header.add(`${type}_${c}`);
        }
      }
      rows.push(r);
    }
  }
  const cols = [...header];
  const esc = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

async function main() {
  if (!cmd || ['-h', '--help', 'help'].includes(cmd)) {
    console.log(`ameen-sync — وسيط مزامنة بين برنامج الأمين والمتاجر

  node src/cli.js discover          يفحص جداول الأمين ويطلع تقرير بالأعمدة
  node src/cli.js check [رمز]        يعرض مادة وحدة بالشكل النهائي للتأكد من الأسعار
  node src/cli.js serve             يشغّل الـ API والمزامنة الدورية
  node src/cli.js sync [--dry-run]  قراءة ودفع للمتاجر مرة وحدة
  node src/cli.js export --format csv|json --out ملف

  --config ملف   (الافتراضي: config.json)`);
    return;
  }
  const cfg = loadConfig();
  if (cmd === 'discover') return discover(cfg);
  if (cmd === 'check') return check(cfg, args[1] && !args[1].startsWith('--') ? args[1] : undefined);

  if (cmd === 'export') {
    const db = await connect(cfg.sql);
    try {
      const catalog = await loadCatalog(db, cfg);
      const fmt = flag('format') || 'csv';
      const out = path.resolve(flag('out') || `ameen-products.${fmt}`);
      fs.writeFileSync(out, fmt === 'json' ? JSON.stringify(catalog, null, 2) : toCsv(catalog.products, cfg));
      console.log(`انحفظ ${catalog.products.length} مادة بـ ${out}`);
    } finally {
      await db.close();
    }
    return;
  }

  if (cmd === 'sync') {
    const db = await connect(cfg.sql);
    try {
      const engine = createEngine(cfg, { db, log });
      if (!engine.targets.length) log('ما في أهداف مفعّلة بـ targets');
      await engine.refresh({ dryRun: !!flag('dry-run') });
      console.log(JSON.stringify(engine.status().targets, null, 2));
    } finally {
      await db.close();
    }
    return;
  }

  if (cmd === 'serve') {
    const db = await connect(cfg.sql);
    const engine = createEngine(cfg, { db, log });
    const server = createServer(engine, cfg.api);
    const port = cfg.api?.port || 8787;
    const host = cfg.api?.host || '127.0.0.1';
    server.listen(port, host, () => log(`الـ API شغّال على http://${host}:${port}  (فحص: /health)`));
    engine.start(cfg.refreshSeconds || 60);
    const shutdown = async () => {
      log('عم يسكّر...');
      engine.stop();
      server.close();
      await db.close().catch(() => {});
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return;
  }

  console.error(`أمر غير معروف: ${cmd}. جرّب: node src/cli.js help`);
  process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    console.error('خطأ:', e.message);
    process.exit(1);
  });
}

module.exports = { toCsv };
