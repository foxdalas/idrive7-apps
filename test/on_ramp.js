'use strict';
var assert=require('assert'), fs=require('fs'), cp=require('child_process');
var backport=require('../patch/backports/on_ramp'), a=require('../patch/activation');
var plans=require('../patch/plan'), apply=require('../patch/apply'), elf=require('../patch/elf');
assert.throws(function(){backport.edits(Buffer.alloc(100));},/exact stock/);
var payload=backport.payloads();
assert.strictEqual(payload.length,5);
payload.forEach(function(p){assert(p.bytes.length<=128);});
if(process.env.CARPLAY_ACTIVATION_BIN) {
  var image=fs.readFileSync(process.env.CARPLAY_ACTIVATION_BIN), e=elf.parse(image);
  var p=a.create(image,{coding:7,backport:'on-ramp-036'});
  assert.deepStrictEqual(p.backports,['on-ramp-036']);
  assert.strictEqual(p.edits.length,16);
  var plain=a.create(image,{coding:7});
  assert.strictEqual(plain.edits.length,11);
  assert(!plain.edits.some(function(x){return /^on-ramp/.test(x.name);}));
  // Only the three confirmed switch cases enter rewritten blocks.
  var expected={8:0x1d98b0,9:0x1d9840,51:0x1d9988}, table=e.offsetOf(0x29bd54);
  for(var i=0;i<54;i++) {
    var target=0x29bd54+image.readInt32LE(table+4*i);
    var hits=payload.filter(function(x){return target>=x.va && target<x.va+x.bytes.length;});
    if(hits.length) assert.strictEqual(target,expected[i]);
    if(expected[i]) assert.strictEqual(target,expected[i]);
  }
  var patched=apply.overlay(image,p);
  assert.strictEqual(plans.verify(patched,p),'patched');
  assert(apply.revert(patched,p).equals(image));
  // Reconstruct from the actual loader format, including its unchanged guards.
  var text=a.preload(image,p), rebuilt=Buffer.from(image);
  text.trim().split('\n').slice(2,-1).forEach(function(line){
    var parts=line.split(' '),at=e.offsetOf(parseInt(parts[2],16));
    assert.strictEqual(image.toString('hex',at,at+parts[3].length/2),parts[3]);
    Buffer.from(parts[4],'hex').copy(rebuilt,at);
  });
  assert(rebuilt.equals(patched));
  payload.forEach(function(x){
    var bad=Buffer.from(image);bad[e.offsetOf(x.va)]^=1;
    assert.throws(function(){backport.edits(bad);},/exact stock/);
  });
  assert.throws(function(){backport.edits(patched);},/exact stock/);
  var old=a.create(image,{coding:7,backport:'on-ramp-defaults'});
  assert.throws(function(){backport.edits(apply.overlay(image,old));},/exact stock/);
  var viaCLI=JSON.parse(cp.execFileSync(process.execPath,['patch/cli.js','activation',
    process.env.CARPLAY_ACTIVATION_BIN,'--coding','7','--backport','on-ramp-036'],{encoding:'utf8'}));
  assert.deepStrictEqual(viaCLI.edits,p.edits);
  console.log('030 full on-ramp backport: CLI, switch entries, exact identity, preload and rollback passed');
} else console.log('Full on-ramp real-image tests skipped: set CARPLAY_ACTIVATION_BIN');
if(process.env.CARPLAY_UNSUPPORTED_BIN)
  assert.throws(function(){backport.edits(fs.readFileSync(process.env.CARPLAY_UNSUPPORTED_BIN));},/exact stock/);
