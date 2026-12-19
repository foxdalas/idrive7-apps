'use strict';
// Opt-in 030 backport of 036's *fallback* fork ordering, not its angle path.
// This profile is intentionally restricted to the exact inspected image.
var crypto=require('crypto'), elf=require('../elf'), plans=require('../plan');
var SHA='ddb33e33161387c6479c391684b3d019b0de54ecfcee8d6877eca94aa62f3e50';
function edits(image) {
  if(crypto.createHash('sha256').update(image).digest('hex')!==SHA)
    throw new Error('on-ramp-defaults requires the exact stock 030_016_002 image');
  var e=elf.parse(image), at=e.offsetOf(0x1d9a18);
  var expected=Buffer.from('c744241c0a000000b809000000e93bfeffff','hex');
  if(at===null || !e.isExec(at) || !image.slice(at,at+expected.length).equals(expected))
    throw new Error('on-ramp fallback context mismatch');
  // 030 switch case 9 -> 1d9840 -> flag-zero fallback 1d9a18.
  // The helper chooses [rsp+1c] for side 0/absent, [rsp+20] for side 1.
  // 036 supplies 9,10 here; 030 supplies 10,9. Keep instruction lengths.
  return [plans.edit('on-ramp-default-side-0',at+4,Buffer.from([10]),Buffer.from([9])),
    plans.edit('on-ramp-default-side-1',at+9,Buffer.from([9]),Buffer.from([10]))];
}
module.exports={edits:edits};
