'use strict';
// Complete scalar on-ramp classification backport for the pinned 030 converter.
// All destinations remain inside its existing code; no allocation or ABI call.
var crypto=require('crypto'), elf=require('../elf'), plans=require('../plan');
var SHA='ddb33e33161387c6479c391684b3d019b0de54ecfcee8d6877eca94aa62f3e50';
var COMMON=0x1d9787, RETURN=0x1d9685, FLAG=0x556b60, REJECT=0x1d9a18;
function assemble(base, capacity, build) {
  var data=[], labels={}, fixups=[];
  var a={
    hex:function(s){Array.prototype.push.apply(data,Array.from(Buffer.from(s,'hex')));},
    label:function(s){if(labels[s]!==undefined)throw new Error('duplicate label');labels[s]=base+data.length;},
    branch:function(op,target,short){a.hex(op);var at=data.length,n=short?1:4;for(var i=0;i<n;i++)data.push(0);fixups.push({at:at,n:n,target:target});},
    flag:function(){a.hex('803d');var at=data.length;data.push(0,0,0,0,0);fixups.push({at:at,n:4,target:FLAG,extra:1});},
    here:function(){return base+data.length;}
  };
  build(a);
  if(data.length>capacity)throw new Error('backport exceeds reserved block');
  while(data.length<capacity)data.push(0x90);
  var b=Buffer.from(data);
  fixups.forEach(function(f){var target=typeof f.target==='string'?labels[f.target]:f.target;
    if(target===undefined)throw new Error('unresolved branch');
    var d=target-(base+f.at+f.n+(f.extra||0));
    if(f.n===1){if(d < -128 || d>127)throw new Error('short branch overflow');b.writeInt8(d,f.at);}
    else b.writeInt32LE(d,f.at);
  });
  return b;
}
function payloads() {
  var side;
  var main=assemble(0x1d9840,112,function(a){
    a.hex('ba04000000b903000000'); // existing highway-in defaults 4,3
    a.flag();a.branch('75','side',true);
    a.hex('ba09000000b90a000000'); // 036 fork defaults 9,10
    a.hex('80bbc200000000');a.branch('74','side',true);
    a.hex('0fbf83c000000085c0');a.branch('74','side',true);
    a.hex('8db0b400000081fe68010000'); // unsigned(angle+180) <= 360
    a.branch('0f87',REJECT);
    a.hex('85c00f4fd1'); // positive -> 10, negative -> 9
    a.branch('eb','join',true);
    a.label('side');side=a.here();
    a.hex('80bb9c00000000');a.branch('74','join',true); // absent -> first
    a.hex('8b839800000083f801');a.branch('0f87',REJECT);
    a.hex('0f44d1'); // side == 1 -> second
    a.label('join');a.branch('e9',COMMON);
  });
  // Two other switch cases shared the overwritten stack-based side helper.
  // Preserve their scalar results using the same new side decision block.
  var off=assemble(0x1d98b0,48,function(a){
    a.hex('ba07000000b906000000');a.flag();a.branch('0f85',side);
    a.hex('ba02000000b901000000');a.branch('e9',side);
  });
  var change=assemble(0x1d9988,32,function(a){a.hex('ba02000000b901000000');a.branch('e9',side);});
  var oldOff=assemble(0x1d9a30,18,function(a){a.hex('ba02000000b901000000');a.branch('e9',side);});
  var reject=assemble(REJECT,18,function(a){a.hex('31ed');a.branch('e9',RETURN);});
  return [{name:'on-ramp-angle',va:0x1d9840,bytes:main},
    {name:'on-ramp-preserve-off',va:0x1d98b0,bytes:off},
    {name:'on-ramp-preserve-change',va:0x1d9988,bytes:change},
    {name:'on-ramp-invalid',va:REJECT,bytes:reject},
    {name:'on-ramp-off-tail',va:0x1d9a30,bytes:oldOff}];
}
function edits(image) {
  if(crypto.createHash('sha256').update(image).digest('hex')!==SHA)
    throw new Error('on-ramp-036 requires the exact stock 030_016_002 image');
  var e=elf.parse(image);
  return payloads().map(function(p){var at=e.offsetOf(p.va),s=at===null?null:e.loadAtOffset(at);
    if(!s || !e.isExec(at) || at+p.bytes.length>s.offset+s.filesz)throw new Error('backport outside executable segment');
    return plans.edit(p.name,at,image.slice(at,at+p.bytes.length),p.bytes);
  });
}
function guards(image) {
  // The replacement rejoins these stock blocks and relies on this switch.
  edits(image); // require the same exact reference identity
  var e=elf.parse(image);
  return [[0x1d95e0,83,'on-ramp-entry'],[0x1d9685,37,'on-ramp-return'],
    [0x1d9787,27,'on-ramp-constructor'],[0x29bd54,128,'on-ramp-table-1'],
    [0x29bdd4,88,'on-ramp-table-2']].map(function(x){
      var at=e.offsetOf(x[0]);
      if(at===null || at+x[1]>image.length)throw new Error('backport guard outside image');
      return {name:x[2],offset:at,bytes:image.slice(at,at+x[1]).toString('hex')};
    });
}
module.exports={edits:edits,payloads:payloads,guards:guards};
