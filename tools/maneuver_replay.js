'use strict';
// Offline only; no SDK, target binary, bus, or network.
const fs = require('fs');
try {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/maneuver_replay.js session.json');
  const file = process.argv[2];
  if (fs.statSync(file).size > 1024 * 1024) throw new Error('Journal too large');
  const result = require('../apps/foxdalas_dashboard/src/maneuver_session').replay(fs.readFileSync(file,'utf8'));
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
