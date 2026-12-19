'use strict';

// Refuse existing outputs through the helper and all implemented activation CLI writers.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const writeNew = require('../patch/output.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'output-safety-'));
const file = name => path.join(dir,name);
try {
  fs.writeFileSync(file('original'),'keep');
  fs.linkSync(file('original'),file('alias'));
  fs.symlinkSync(file('original'),file('link'));
  fs.symlinkSync(file('missing'),file('dangling'));
  ['new',Buffer.from('new')].forEach((data,i)=>{
    const write = name => writeNew(file(name),data);
    for (const name of ['original','alias','link','dangling'])
      assert.throws(()=>write(name),e=>e.code==='EEXIST');
    assert.strictEqual(fs.readFileSync(file('original'),'utf8'),'keep');
    assert(!fs.existsSync(file('missing')));
    write('fresh'+i);
    assert.strictEqual(fs.statSync(file('fresh'+i)).mode & 0o077,0);
  });
  const cp=require('child_process');
  const image=require('../third_party/idrive-apps/native/waze-on-cluster/patch/test/synthetic_carplay').build().buf;
  const plan=require('../patch/activation').create(image,{coding:7});
  fs.writeFileSync(file('source'),image);
  fs.writeFileSync(file('plan.json'),JSON.stringify(plan));
  const commands=[
    ['activation',file('source'),'--coding','7'],
    ['preload',file('source'),'--plan',file('plan.json')],
    ['overlay',file('source'),'--plan',file('plan.json')],
    ['revert',file('source'),'--plan',file('plan.json')]
  ];
  commands.forEach(args=>{
    ['original','alias','link','dangling'].forEach(name=>{
      const r=cp.spawnSync(process.execPath,[path.join(__dirname,'../patch/cli.js')].concat(args,['--out',file(name)]));
      assert.strictEqual(r.status,1);
      assert(/EEXIST/.test(r.stderr.toString()),r.stderr.toString());
      assert.strictEqual(fs.readFileSync(file('original'),'utf8'),'keep');
      assert(!fs.existsSync(file('missing')));
    });
  });
  console.log(process.version,'Existing paths and link targets preserved');
} finally {
  for (const name of fs.readdirSync(dir)) fs.unlinkSync(file(name));
  fs.rmdirSync(dir);
}
