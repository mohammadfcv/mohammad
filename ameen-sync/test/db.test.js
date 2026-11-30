'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { connectionString, parseTable, windowsDriver, makeAdapter } = require('../src/db');

test('سطر الاتصال لطريقة Windows: Named Pipe متل الداشبورد', () => {
  const cs = connectionString({ server: '192.168.1.30', protocol: 'np', pipe: '\\\\192.168.1.30\\pipe\\sql\\query', database: 'Data2024', user: 'ss', password: 'p"w' });
  assert.match(cs, /Server="np:\\\\192\.168\.1\.30\\pipe\\sql\\query"/);
  assert.match(cs, /Database="Data2024"/);
  assert.match(cs, /Password="p""w"/);
  assert.match(connectionString({ server: 'srv', instance: 'SQLEXPRESS', database: 'x' }), /Server="srv\\SQLEXPRESS".*Integrated Security=SSPI/);
});

test('أسماء جداول من قاعدة تانية', () => {
  assert.deepEqual(parseTable('mt000'), { db: null, table: 'mt000' });
  assert.deepEqual(parseTable('AmnDbMat.mt000'), { db: 'AmnDbMat', table: 'mt000' });
  assert.throws(() => parseTable('a.b.c'));
});

test('جسر Windows: بروتوكول سطر JSON بالطلب والرد (بديل وهمي عن PowerShell)', async () => {
  const drv = windowsDriver({ server: 's', database: 'd', bridgeCommand: process.execPath, bridgeArgs: [path.join(__dirname, 'fake-bridge.js')] });
  const db = makeAdapter(drv, { driver: 'windows' });
  try {
    const cols = await db.tableColumns('AmnDbMat.mt000');
    assert.deepEqual(cols, ['GUID', 'Code']);
    const last = JSON.parse((await db.query('ECHO')).at(0).req);
    assert.match(last.sql, /\[AmnDbMat\]\.INFORMATION_SCHEMA\.COLUMNS/);
    const rows = await db.selectAll('AmnDbMat.mt000', ['GUID', 'Code']);
    assert.equal(rows[0].Code, 'A"1');
    await assert.rejects(db.query('FAIL'), /Login failed/);
    assert.equal((await db.query('ECHO')).length, 1, 'بيكمل بعد الخطأ');
  } finally {
    await db.close();
  }
});
