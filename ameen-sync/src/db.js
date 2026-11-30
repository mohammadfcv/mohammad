'use strict';
// الاتصال بقاعدة بيانات الأمين (SQL Server). قراءة فقط:
// كل الاستعلامات SELECT مع NOLOCK حتى ما نقفل أي جدول على برنامج الأمين وهو شغّال.
//
// طريقتين اتصال (sql.driver):
//   "windows" — مكتبة SQL المدمجة بـ Windows عبر PowerShell. بتدعم Named Pipes متل برنامج الأمين،
//               وهي يلي زبطت على سيرفرك بمشروع الداشبورد. (الافتراضي على Windows)
//   "tcp"     — اتصال TCP مباشر بمكتبة mssql (بدو TCP/IP مفعّل والمنفذ مفتوح).
//
// أسماء الجداول ممكن تكون "mt000" (من sql.database) أو "AmnDbMat.mt000" (من قاعدة تانية).

const path = require('path');
const { spawn } = require('child_process');

const IDENT = /^[A-Za-z0-9_]+$/;
const NULL_GUID = '00000000-0000-0000-0000-000000000000';

function ident(name) {
  if (!IDENT.test(String(name))) throw new Error(`اسم غير صالح: ${name}`);
  return `[${name}]`;
}

// "Db.table" -> { db: "Db", table: "table" }
function parseTable(spec) {
  const parts = String(spec).split('.');
  if (parts.length === 1) return { db: null, table: parts[0] };
  if (parts.length === 2) return { db: parts[0], table: parts[1] };
  throw new Error(`اسم جدول غير صالح: ${spec} (استخدم "جدول" أو "قاعدة.جدول")`);
}

// ---------- Windows: PowerShell + System.Data.SqlClient ----------
function connectionString(cfg) {
  const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
  let server = cfg.server + (cfg.instance ? '\\' + cfg.instance : '');
  if (cfg.port) server = `${cfg.server},${cfg.port}`;
  const protocol = cfg.protocol || 'auto';
  if (protocol === 'np') server = cfg.pipe ? `np:${cfg.pipe}` : `np:${server}`;
  if (protocol === 'tcp') server = `tcp:${server}`;
  const parts = [`Server=${q(server)}`, `Database=${q(cfg.database)}`, 'Connect Timeout=20', 'Application Name=ameen-sync', 'ApplicationIntent=ReadOnly'];
  if (cfg.user && !cfg.windowsAuth) parts.push(`User ID=${q(cfg.user)}`, `Password=${q(cfg.password || '')}`);
  else parts.push('Integrated Security=SSPI');
  return parts.join(';');
}

function windowsDriver(cfg) {
  let proc = null;
  let seq = 0;
  const pending = new Map();
  const timeoutSec = cfg.requestTimeoutSeconds || 180;

  function start() {
    const ps = cfg.bridgeCommand || (process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'pwsh');
    const args = cfg.bridgeArgs || ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'sqlbridge.ps1')];
    const p = spawn(ps, args, { env: { ...process.env, AMEEN_CONN: connectionString(cfg) }, windowsHide: true });
    let buf = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        const job = pending.get(msg.id);
        if (!job) continue;
        pending.delete(msg.id);
        clearTimeout(job.timer);
        if (msg.error) job.reject(new Error(msg.error));
        else job.resolve(msg.rows);
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    const fail = (e) => {
      if (proc === p) proc = null;
      for (const job of pending.values()) { clearTimeout(job.timer); job.reject(new Error(e)); }
      pending.clear();
    };
    p.on('error', (e) => fail('تعذّر تشغيل PowerShell: ' + e.message));
    p.on('exit', (code) => fail(`توقف جسر الاتصال (${code}) ${err.trim()}`));
    proc = p;
  }

  return {
    query(sql, params = {}) {
      if (!proc) start();
      const id = ++seq;
      const list = Object.entries(params).map(([name, value]) => ({ name, value: String(value) }));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error('انتهت مهلة الاستعلام')); }, (timeoutSec + 30) * 1000);
        pending.set(id, { resolve, reject, timer });
        proc.stdin.write(JSON.stringify({ id, sql, params: list, timeout: timeoutSec }) + '\n');
      });
    },
    async close() { if (proc) { proc.stdin.end(); proc = null; } },
  };
}

// ---------- TCP: mssql (tedious) ----------
async function tcpDriver(cfg) {
  let sql;
  try { sql = require('mssql'); } catch { throw new Error('مكتبة mssql مش منصّبة. شغّل: npm install'); }
  const conf = {
    server: cfg.server || 'localhost',
    database: cfg.database,
    port: cfg.port ? Number(cfg.port) : undefined,
    requestTimeout: (cfg.requestTimeoutSeconds || 180) * 1000,
    connectionTimeout: 30000,
    pool: { max: 2, min: 0, idleTimeoutMillis: 30000 },
    options: {
      encrypt: !!cfg.encrypt,
      trustServerCertificate: cfg.trustServerCertificate !== false,
      instanceName: cfg.port ? undefined : cfg.instance || undefined,
      readOnlyIntent: true,
      appName: 'ameen-sync',
    },
  };
  if (cfg.windowsAuth) {
    conf.authentication = { type: 'ntlm', options: { domain: cfg.domain || '', userName: cfg.user, password: cfg.password } };
  } else {
    conf.user = cfg.user;
    conf.password = cfg.password;
  }
  const pool = await new sql.ConnectionPool(conf).connect();
  return {
    async query(text, params = {}) {
      const req = pool.request();
      for (const [k, v] of Object.entries(params)) req.input(k, sql.NVarChar, String(v));
      return (await req.query(text)).recordset;
    },
    close: () => pool.close(),
  };
}

// ---------- محوّل موحّد فوق أي طريقة ----------
function makeAdapter(driver, cfg) {
  const schemaName = cfg.schema || 'dbo';
  const full = (spec) => {
    const { db, table } = parseTable(spec);
    return `${db ? ident(db) + '.' : ''}${ident(schemaName)}.${ident(table)}`;
  };

  return {
    driverName: cfg.driver,
    query: (t, p) => driver.query(t, p),
    async listDatabases() {
      const r = await driver.query('SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name');
      return r.map((x) => x.name);
    },
    async tableColumns(spec) {
      const { db, table } = parseTable(spec);
      const r = await driver.query(
        `SELECT COLUMN_NAME FROM ${db ? ident(db) + '.' : ''}INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@s AND TABLE_NAME=@t ORDER BY ORDINAL_POSITION`,
        { s: schemaName, t: table },
      );
      return r.map((x) => x.COLUMN_NAME);
    },
    async selectAll(spec, columns) {
      return driver.query(`SELECT ${columns.map(ident).join(', ')} FROM ${full(spec)} WITH (NOLOCK)`);
    },
    async sample(spec, n = 3) {
      return driver.query(`SELECT TOP (${Math.max(1, Math.min(50, n | 0))}) * FROM ${full(spec)} WITH (NOLOCK)`);
    },
    // الكمية بكل مستودع محسوبة من الفواتير: إدخال (+) وإخراج (-)، مع الهدايا
    async stockFromBills({ items = 'bi000', bills = 'bu000', types = 'bt000', includeUnposted = false } = {}) {
      return driver.query(`
SELECT bi.MatGUID AS matGuid,
       CASE WHEN bi.StoreGUID IS NULL OR bi.StoreGUID = '${NULL_GUID}' THEN bu.StoreGUID ELSE bi.StoreGUID END AS storeGuid,
       SUM((ISNULL(bi.Qty, 0) + ISNULL(bi.BonusQnt, 0)) *
           CASE WHEN bt.bIsInput = 1 THEN 1 WHEN bt.bIsOutput = 1 THEN -1 ELSE 0 END) AS qty
FROM ${full(items)} bi WITH (NOLOCK)
JOIN ${full(bills)} bu WITH (NOLOCK) ON bu.GUID = bi.ParentGUID
JOIN ${full(types)} bt WITH (NOLOCK) ON bt.GUID = bu.TypeGUID
${includeUnposted ? '' : 'WHERE bu.IsPosted = 1'}
GROUP BY bi.MatGUID, CASE WHEN bi.StoreGUID IS NULL OR bi.StoreGUID = '${NULL_GUID}' THEN bu.StoreGUID ELSE bi.StoreGUID END`);
    },
    close: () => driver.close(),
  };
}

async function connect(sqlCfg) {
  const name = sqlCfg.driver || (process.platform === 'win32' ? 'windows' : 'tcp');
  const driver = name === 'windows' ? windowsDriver(sqlCfg) : await tcpDriver(sqlCfg);
  const db = makeAdapter(driver, { ...sqlCfg, driver: name });
  if (name === 'windows') await db.query('SELECT 1 AS ok'); // يطلع خطأ الاتصال من أول خطوة
  return db;
}

module.exports = { connect, ident, parseTable, connectionString, makeAdapter, windowsDriver };
