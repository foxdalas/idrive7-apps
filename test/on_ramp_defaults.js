'use strict';
var assert=require('assert'), fs=require('fs');
var backport=require('../patch/backports/on_ramp_defaults');
var activation=require('../patch/activation'), plans=require('../patch/plan'), apply=require('../patch/apply');
assert.throws(function(){backport.edits(Buffer.alloc(100));},/exact stock/);
if(process.env.CARPLAY_ACTIVATION_BIN) {
  var image=fs.readFileSync(process.env.CARPLAY_ACTIVATION_BIN);
  var base=activation.create(image,{coding:7});
  assert.deepStrictEqual(base.backports,[]);
  var p=activation.create(image,{coding:7,backport:'on-ramp-defaults'});
  assert.strictEqual(p.edits.length,base.edits.length+2);
  assert.deepStrictEqual(p.backports,['on-ramp-defaults']);
  var patched=apply.overlay(image,p);
  assert.strictEqual(plans.verify(patched,p),'patched');
  assert(apply.revert(patched,p).equals(image));
  assert(activation.preload(image,p).includes('edit on-ramp-default-side-0 1d9a1c 0a 09'));
  assert(activation.preload(image,p).includes('edit on-ramp-default-side-1 1d9a21 09 0a'));
  var mutation=Buffer.from(image);mutation[0x1d9a18]^=1;
  assert.throws(function(){backport.edits(mutation);},/exact stock/);
  assert.throws(function(){backport.edits(patched);},/exact stock/);
  assert.throws(function(){activation.create(image,{coding:7,backport:'all'});},/unsupported backport/);
  console.log('030 opt-in defaults: two guarded edits, preload export, rollback and identity refusal passed');
} else console.log('030 backport real-image tests skipped: set CARPLAY_ACTIVATION_BIN');
if(process.env.CARPLAY_UNSUPPORTED_BIN)
  assert.throws(function(){backport.edits(fs.readFileSync(process.env.CARPLAY_UNSUPPORTED_BIN));},/exact stock/);
