'use strict';
var assert=require('assert'), fs=require('fs');
var a=require('../patch/activation'), plans=require('../patch/plan'), apply=require('../patch/apply'), elf=require('../patch/elf');
var fixture=require('../third_party/idrive-apps/native/waze-on-cluster/patch/test/synthetic_carplay');
var runtime=require('../patch/runtime'), ready=require('../patch/ready').ready;
function roundtrip(b,p) {
  var patched=apply.overlay(b,p);assert.strictEqual(plans.verify(patched,p),'patched');
  assert(apply.revert(patched,p).equals(b));assert(apply.overlay(patched,p).equals(patched));
  var e=elf.parse(b),text=a.preload(b,p),lines=text.trim().split('\n');
  assert.strictEqual(lines[0],'wocplan 1');
  assert.strictEqual(lines[1],'build-id '+p.buildId);
  assert.strictEqual(lines[lines.length-1],'end '+(p.edits.length+p.guards.length));
  var reconstructed=Buffer.from(b);
  lines.slice(2,-1).forEach(function(line){var v=line.split(' '),at=e.offsetOf(parseInt(v[2],16));
    assert(at!==null);assert.strictEqual(b.toString('hex',at,at+v[3].length/2),v[3]);Buffer.from(v[4],'hex').copy(reconstructed,at);
  });
  assert(reconstructed.equals(patched),'startup plan exactly matches offline result');
}
[{}, {pad:32}, {codeVa:0x500000,dataVa:0x800000}, {highViaJne:true,midFirst:true}, {showSwapped:true}].forEach(function(options){
  var f=fixture.build(options),p=a.create(f.buf,{coding:7});
  assert.strictEqual(p.edits.length,11);assert.strictEqual(p.transport,'stock-avb');
  assert.strictEqual(p.geometry.safe.width,504);roundtrip(f.buf,p);
  assert(!p.edits.some(function(e){return e.name==='sink';}));
  var native=a.create(f.buf,{coding:7,presentation:'stock'});
  assert.strictEqual(native.geometry,null);assert.strictEqual(native.edits.length,7);roundtrip(f.buf,native);
});
['twoConverters','twoSinks','noEhFrame','relocSink','relocUrl','relocShow','pointShow','relocFps','twoSpares'].forEach(function(key){
  var o={};o[key]=true;
  assert.throws(function(){a.create(fixture.build(o).buf,{coding:7});},/unsupported/,key);
});
var b=fixture.build().buf,p=a.create(b,{coding:7});
assert.throws(function(){a.create(b,{});},/coding/);
assert.throws(function(){a.create(b,{coding:9});},/coding/);
assert.throws(function(){a.create(b,{coding:7,presentation:'whatever'});},/presentation/);
assert.throws(function(){a.create(apply.overlay(b,p),{coding:7});},/stock|already|capture profile/);
var tampered=Buffer.from(b);tampered[tampered.length-1]^=1;
assert.throws(function(){apply.overlay(tampered,p);},/SHA-256/);
var g=JSON.parse(JSON.stringify(a.REFERENCE));g.safe.x=1000;
assert.throws(function(){a.geometry(g);},/safe/);
var config=runtime.decoderConfig(p);
['hide_bmw_guidance = 0','turn_card = off','guidance = 1','guidance_socket =\n','udp_port = 0','state_file =\n','features_file =\n'].forEach(function(s){assert(config.indexOf(s)>=0,s);});
var env=runtime.environment('/var/opt/carplay-research','/usr/lib/stock.so',true);
assert(env.indexOf('LD_PRELOAD=/usr/lib/stock.so:/var/opt/carplay-research/libcarplay-research.so')>=0);
assert(env.indexOf('CARPLAY_RESEARCH_READY=')>=0);
assert.throws(function(){runtime.environment('/x','/lib/a.so\nLD_PRELOAD=evil');},/preload/);
assert(ready('pid: 123\navb: joined media_transport.avb_streaming.15\n',123));
assert(!ready('pid: 122\navb: joined media_transport.avb_streaming.15\n',123));
assert(!ready('pid: 123\navb: waiting\n',123));
if(process.env.CARPLAY_ACTIVATION_BIN) {
  var real=fs.readFileSync(process.env.CARPLAY_ACTIVATION_BIN),realPlan=a.create(real,{coding:7});
  assert.strictEqual(realPlan.buildId,'5de62156575d737391ea42254e778a97dbbb51f8');
  assert.strictEqual(realPlan.edits.length,11);roundtrip(real,realPlan);
  console.log('030 real binary: all 11 activation regions and startup-plan equivalence passed');
}
if(process.env.CARPLAY_UNSUPPORTED_BIN) assert.throws(function(){a.create(fs.readFileSync(process.env.CARPLAY_UNSUPPORTED_BIN),{coding:7});},/unsupported/);
console.log('Activation: cross-layout fixtures, instruction/relocation refusals, profiles, full-image identity and runtime configuration passed');
