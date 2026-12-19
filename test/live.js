'use strict';
var assert=require('assert'), fs=require('fs'), os=require('os'), path=require('path'), cp=require('child_process');
var build=require('./variant').build, locate=require('../patch/locate'), plan=require('../patch/plan');
var live=require('../patch/live');
var image=build(), p=plan.nativeExperiment(image,locate.locate(image));
var request=live.request(image,p);
assert.strictEqual(request.toString('ascii',0,8),'CPMEM001');
assert.strictEqual(request.readUInt32LE(8),image.length);
assert.strictEqual(request.readUInt32LE(12),1);
assert(request.slice(16,16+image.length).equals(image));
assert.throws(function(){live.request(image,Object.assign({},p,{buildId:null}));},/build-id/);
assert.throws(function(){live.request(image,Object.assign({},p,{buildId:'abcd'}));},/build-id/);
var noop=JSON.parse(JSON.stringify(p)); noop.edits[0].to=noop.edits[0].from;
assert.throws(function(){live.request(image,noop);},/distinct stock/);
assert.throws(function(){live.run('overlay','2; echo unsafe','unused',p,'unused');},/PID/);
// Compile and exercise only protocol parsing and the non-Linux refusal (or a
// missing reference on Linux). Never attach, launch a target, or write memory.
var tmp=fs.mkdtempSync(path.join(os.tmpdir(),'carplay-helper-test-'));
var helper=path.join(tmp,'memory-helper');
try {
  var compile=cp.spawnSync(process.env.CXX || 'c++',['-std=c++14','-Wall','-Wextra','-Werror','patch/native/memory.cpp','-o',helper],{encoding:'utf8'});
  assert.strictEqual(compile.status,0,compile.stderr);
  function call(input) { return cp.spawnSync(helper,['verify','2',path.join(tmp,'absent-reference')],{input:input}); }
  var source=path.join(tmp,'reference'), planFile=path.join(tmp,'plan.json');
  fs.writeFileSync(source,image);
  var cli=cp.spawnSync(process.execPath,['patch/cli.js','experiment',source,'--out',planFile]);
  assert.strictEqual(cli.status,0,cli.stderr.toString());
  assert.strictEqual(JSON.parse(fs.readFileSync(planFile,'utf8')).purpose,'native-display-experiment');
  var preview=path.join(tmp,'preview');
  cli=cp.spawnSync(process.execPath,['patch/cli.js','overlay',source,'--plan',planFile,'--out',preview]);
  assert.strictEqual(cli.status,0,cli.stderr.toString());
  cli=cp.spawnSync(process.execPath,['patch/cli.js','verify',preview,'--plan',planFile]);
  assert.strictEqual(cli.status,0); assert.strictEqual(cli.stdout.toString(),'patched\n');
  cli=cp.spawnSync(process.execPath,['patch/cli.js','memory-verify',source,'--pid','invalid','--plan',planFile,'--helper',helper]);
  assert.strictEqual(cli.status,1); assert(/PID/.test(cli.stderr.toString()));
  cli=cp.spawnSync(process.execPath,['patch/cli.js','experiment',source,'--toString','x']);
  assert.strictEqual(cli.status,1); assert(/unknown option/.test(cli.stderr.toString()));
  var good=call(request); assert.strictEqual(good.status,1);
  assert(/require Linux|cannot open reference/.test(good.stderr.toString()));
  [request.slice(0,7),request.slice(0,-1),Buffer.concat([request,Buffer.from([1])])].forEach(function (bad) {
    var r=call(bad); assert.strictEqual(r.status,1); assert(/request|trailing/.test(r.stderr.toString()));
  });
  var oversized=Buffer.from(request); oversized.writeUInt32LE(257,12);
  assert(/limits/.test(call(oversized).stderr.toString()));
  var badStock=Buffer.from(request); badStock[16+image.length+12]^=1;
  assert(/not stock/.test(call(badStock).stderr.toString()));
} finally { fs.readdirSync(tmp).forEach(function(n){fs.unlinkSync(path.join(tmp,n));}); fs.rmdirSync(tmp); }
console.log('Live helper: protocol, stock identity, limits and host refusal passed; no live process tested');
