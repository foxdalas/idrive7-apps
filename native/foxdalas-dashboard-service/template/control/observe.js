'use strict';
var disk=require('fs');
function start(pid,fs){var s=fs.readFileSync('/proc/'+pid+'/stat','utf8');return s.slice(s.lastIndexOf(')')+2).split(' ')[19];}
// Read-only /proc observation, never ptrace attach or process signalling.
function observe(reference,plan,elf,io){
  var fs=io||disk;
  try {
    var found=fs.readdirSync('/proc').filter(function(p){
      if(!/^[1-9][0-9]*$/.test(p))return false;
      try{return fs.readlinkSync('/proc/'+p+'/exe')===reference;}catch(_){return false;}
    });
    if(!found.length)return {actual:'absent',token:null};
    if(found.length!==1)return {actual:'unknown',token:null};
    var pid=found[0], before=start(pid,fs), token=pid+':'+before;
    var first=elf.loadAtOffset(0);if(!first || first.offset!==0)throw Error('No header mapping');
    var matches=fs.readFileSync('/proc/'+pid+'/maps','utf8').split('\n').map(function(line){
      return /^([0-9a-f]+)-[0-9a-f]+\s+\S+\s+0+\s+\S+\s+\d+\s+(.+)$/.exec(line);
    }).filter(function(m){return m && m[2]===reference;});
    if(matches.length!==1)throw Error('Ambiguous image mapping');
    var base=parseInt(matches[0][1],16)-first.vaddr, seen={}, fd=fs.openSync('/proc/'+pid+'/mem','r');
    try {
      var entries=plan.edits.concat((plan.guards||[]).map(function(g){return {offset:g.offset,from:g.bytes,to:g.bytes,guard:true};}));
      entries.forEach(function(e){
        var va=elf.vaddrOf(e.offset);if(va===null)throw Error('Unmapped plan');
        var b=Buffer.alloc(e.from.length/2), n=fs.readSync(fd,b,0,b.length,base+va),h=b.toString('hex');
        if(n!==b.length)throw Error('Short read');
        if(e.guard){if(h!==e.from)throw Error('Changed guard');return;}
        seen[h===e.from?'stock':h===e.to?'patched':'mixed']=true;
      });
    }finally{fs.closeSync(fd);}
    if(start(pid,fs)!==before || fs.readlinkSync('/proc/'+pid+'/exe')!==reference)throw Error('Process changed');
    return {token:token,actual:seen.mixed||seen.stock&&seen.patched?'mixed':seen.patched?'patched':'stock'};
  }catch(_){return {actual:'unknown',token:null};}
}
module.exports={observe:observe};
