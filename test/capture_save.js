'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path');
const save=require('../apps/foxdalas_dashboard/src/capture_save').save;
const base=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-save-test-')),uid=process.getuid();
const dir=path.join(base,'foxdalas-dashboard-capture-'+uid),other=path.join(base,'untouched');
try{
  const file=save('{"version":2}',base,uid);
  assert.strictEqual(fs.statSync(file).mode&511,384);assert.strictEqual(fs.statSync(dir).mode&511,448);
  save('{"version":2,"events":[]}',base,uid);assert(fs.readFileSync(file,'utf8').includes('events'));
  assert.throws(()=>save('x'.repeat(1024*1024+1),base,uid),/1 MiB/);
  fs.unlinkSync(file);fs.writeFileSync(other,'original');fs.symlinkSync(other,file);
  assert.throws(()=>save('{}',base,uid),/not private/);assert.strictEqual(fs.readFileSync(other,'utf8'),'original');
  fs.unlinkSync(file);fs.rmdirSync(dir);fs.symlinkSync(base,dir);
  assert.throws(()=>save('{}',base,uid),/not private/);
  fs.unlinkSync(dir);fs.unlinkSync(other);
  console.log('Explicit capture save: private file, bounded replacement and symlink refusal passed');
}finally{
  if(fs.existsSync(dir)&&fs.lstatSync(dir).isDirectory()){
    fs.readdirSync(dir).forEach(n=>fs.unlinkSync(path.join(dir,n)));fs.rmdirSync(dir);
  }
  fs.readdirSync(base).forEach(n=>fs.unlinkSync(path.join(base,n)));fs.rmdirSync(base);
}
