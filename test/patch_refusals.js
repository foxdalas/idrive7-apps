'use strict';
const assert = require('assert');
const plans = require('../patch/plan');
const apply = require('../patch/apply');
const elf = require('../patch/elf');
const locate = require('../patch/locate');
const fixture = require('../patch/fixtures/elf_build').build;
const input = Buffer.from([0]);
const overlap = {version:1,edits:[
  {name:'a',offset:0,from:'00',to:'11'},
  {name:'b',offset:0,from:'11',to:'22'}
]};
for (const operation of [plans.validate,p=>plans.verify(input,p),p=>apply.overlay(input,p),p=>apply.revert(input,p)])
  assert.throws(()=>operation(overlap),/overlap/);
assert.strictEqual(input[0],0);
assert.throws(()=>plans.verify(input,{version:1,edits:[]}),/no edits/);
assert.throws(()=>apply.overlay(input,{version:1,buildId:'abcd',edits:[overlap.edits[0]]}),/build-id/);
assert.throws(()=>plans.validate({version:2,edits:[overlap.edits[0]]}),/version/);
assert.throws(()=>plans.validate({version:1,edits:[Object.assign({},overlap.edits[0],{offset:Number.MAX_SAFE_INTEGER})]}),/safe integer/);
const b = fixture().image;
const ph = b.readUInt32LE(32), size=b.readUInt16LE(54), count=b.readUInt16LE(56);
for(let i=0;i<count;i++) {
  const pos=ph+i*size;
  if(b.readUInt32LE(pos)===1) {
    b.writeUInt32LE(0,pos+40);
    b.writeUInt32LE(0,pos+44);
    break;
  }
}
assert.throws(()=>elf.parse(b),/memory size/);
assert.throws(()=>locate.locate(b),/memory size/);
console.log('Overlaps, identity mismatch, malformed plans and ELF rejected before output');
