'use strict';
// طبقة الاتصال بقاعدة بيانات الأمين (SQL Server). قراءة فقط:
// كل الاستعلامات SELECT مع NOLOCK حتى ما نقفل أي جدول على برنامج الأمين وهو شغّال.

const IDENT = /^[A-Za-z0-9_]+$/;

function ident(name) {
  if (!IDENT.test(String(name))) throw new Error(`اسم غير صالح: ${name}`);
  return `[${name}]`;
}

async function connect(sqlCfg) {
  let sql;
  try {
    sql = require('mssql');
  } catch {
    throw new Error('مكتبة mssql مش منصّبة. شغّل: npm install');
  }
  const conf = {
    server: sqlCfg.server || 'localhost',
    database: sqlCfg.database,
    port: sqlCfg.port || undefined,
    requestTimeout: (sqlCfg.requestTimeoutSeconds || 120) * 1000,
    connectionTimeout: 30000,
    pool: { max: 2, min: 0, idleTimeoutMillis: 30000 },
    options: {
      encrypt: !!sqlCfg.encrypt,
      trustServerCertificate: sqlCfg.trustServerCertificate !== false,
      instanceName: sqlCfg.instance || undefined,
      readOnlyIntent: true,
      appName: 'ameen-sync',
    },
  };
  if (sqlCfg.windowsAuth) {
    conf.authentication = {
      type: 'ntlm',
      options: { domain: sqlCfg.domain || '', userName: sqlCfg.user, password: sqlCfg.password },
    };
  } else {
    conf.user = sqlCfg.user;
    conf.password = sqlCfg.password;
  }
  const pool = await new sql.ConnectionPool(conf).connect();
  const schemaName = sqlCfg.schema || 'dbo';

  return {
    async listTables() {
      const r = await pool.request()
        .input('s', sql.NVarChar, schemaName)
        .query('SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA=@s ORDER BY TABLE_NAME');
      return r.recordset.map((x) => x.TABLE_NAME);
    },
    async tableColumns(table) {
      const r = await pool.request()
        .input('s', sql.NVarChar, schemaName)
        .input('t', sql.NVarChar, table)
        .query('SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA=@s AND TABLE_NAME=@t ORDER BY ORDINAL_POSITION');
      return r.recordset.map((x) => x.COLUMN_NAME);
    },
    async selectAll(table, columns) {
      const cols = columns.map(ident).join(', ');
      const r = await pool.request()
        .query(`SELECT ${cols} FROM ${ident(schemaName)}.${ident(table)} WITH (NOLOCK)`);
      return r.recordset;
    },
    async sample(table, n = 3) {
      const r = await pool.request()
        .query(`SELECT TOP (${Math.max(1, Math.min(50, n | 0))}) * FROM ${ident(schemaName)}.${ident(table)} WITH (NOLOCK)`);
      return r.recordset;
    },
    async close() { await pool.close(); },
  };
}

module.exports = { connect, ident };
