// بديل عن sqlbridge.ps1 للتجربة: نفس البروتوكول (طلب JSON بسطر -> رد JSON بسطر)
const rl = require('readline').createInterface({ input: process.stdin });
let last = null;
rl.on('line', (line) => {
  const req = JSON.parse(line);
  let reply;
  if (req.sql === 'FAIL') reply = { id: req.id, error: "Login failed for user 'ss'." };
  else if (req.sql === 'ECHO') reply = { id: req.id, rows: [{ req: last }] };
  else if (req.sql.includes('INFORMATION_SCHEMA')) reply = { id: req.id, rows: [{ COLUMN_NAME: 'GUID' }, { COLUMN_NAME: 'Code' }] };
  else reply = { id: req.id, rows: [{ GUID: 'x', Code: 'A"1' }] };
  if (req.sql !== 'ECHO') last = line;
  process.stdout.write(JSON.stringify(reply) + '\n');
});
