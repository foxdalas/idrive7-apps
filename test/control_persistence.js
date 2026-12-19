'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const atomic=require('../patch/control/daemon').atomic;
const root=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-persistence-'));
const file=path.join(root,'state.json'),directory=path.join(root,'directory');
try {
  atomic(file,{enabled:false});
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(file,'utf8')),{enabled:false});
  assert.strictEqual(fs.statSync(file).mode&511,384);
  fs.mkdirSync(directory);
  assert.throws(()=>atomic(directory,{enabled:true}));
  assert.deepStrictEqual(fs.readdirSync(root).sort(),['directory','state.json']);
  // Simulate an error after rename; state policy must invalidate this record.
  const original=fs.fsyncSync;let calls=0;
  fs.fsyncSync=fd=>{if(++calls===2)throw Error('directory fsync failed');return original(fd);};
  try {assert.throws(()=>atomic(file,{enabled:true}),/directory fsync failed/);}
  finally {fs.fsyncSync=original;}
  assert.strictEqual(JSON.parse(fs.readFileSync(file,'utf8')).enabled,true);
  assert.deepStrictEqual(fs.readdirSync(root).sort(),['directory','state.json']);
  console.log('Private atomic state writes, failed-rename cleanup and post-rename fsync failure passed');
} finally {
  if(fs.existsSync(file))fs.unlinkSync(file);
  if(fs.existsSync(directory))fs.rmdirSync(directory);
  fs.rmdirSync(root);
}
