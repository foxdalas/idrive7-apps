'use strict';
// Synthetic test payload: only our generated instructions, no firmware bytes.
var items=require('../patch/backports/on_ramp').payloads();
function u32(n){var b=Buffer.alloc(4);b.writeUInt32LE(n,0);return b;}
var out=[u32(items.length)];
items.forEach(function(p){out.push(u32(p.va),u32(p.bytes.length),p.bytes);});
process.stdout.write(Buffer.concat(out));
