'use strict';
const assert=require('assert'),observe=require('../patch/control/observe').observe;
let data=Buffer.from('aabb','hex'),after=false,changed=false,denied=false;
const stat=()=> '42 (name with spaces) S '+Array(18).fill('0').join(' ')+' '+(changed&&after?'101':'100');
const io={readdirSync:()=>['42','self'],readlinkSync:()=>'/usr/bin/carplay',
  readFileSync(p){if(p.endsWith('/stat'))return stat();return '1000-2000 r-xp 00000000 08:01 123 /usr/bin/carplay\n';},
  openSync(){if(denied)throw Error();return 5;},closeSync(){after=true;},
  readSync(fd,b,off,n,at){assert.strictEqual(at,0x1010);data.copy(b);return n;}};
const elf={loadAtOffset:()=>({offset:0,vaddr:0}),vaddrOf:()=>0x10};
const plan={edits:[{offset:16,from:'aabb',to:'ccdd'}],guards:[]};
assert.deepStrictEqual(observe('/usr/bin/carplay',plan,elf,io),{actual:'stock',token:'42:100'});
data=Buffer.from('ccdd','hex');assert.strictEqual(observe('/usr/bin/carplay',plan,elf,io).actual,'patched');
data=Buffer.from('aadd','hex');assert.strictEqual(observe('/usr/bin/carplay',plan,elf,io).actual,'mixed');
changed=true;after=false;assert.strictEqual(observe('/usr/bin/carplay',plan,elf,io).actual,'unknown');
denied=true;assert.strictEqual(observe('/usr/bin/carplay',plan,elf,io).actual,'unknown');
console.log('Read-only process observation: stock/patched/mixed, PID reuse and denied memory access passed');
