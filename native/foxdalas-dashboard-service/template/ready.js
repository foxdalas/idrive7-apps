// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
var fs=require('fs');
function ready(text,pid) {
  return text.indexOf('pid: '+pid+'\n')===0 && text.indexOf('\navb: joined media_transport.avb_streaming.15\n')>=0;
}
if(require.main===module) {
  var file=process.argv[2], pid=process.argv[3], deadline=Date.now()+10000;
  if(!file || !/^[1-9][0-9]*$/.test(pid || '')) throw new Error('ready requires probe path and MAINPID');
  function poll() {
    try { if(ready(fs.readFileSync(file,'utf8'),pid)) return; } catch(e) { if(e.code!=='ENOENT') throw e; }
    if(Date.now()>=deadline) { console.error('AVB receiver did not become ready; preload will refuse'); process.exitCode=1;return; }
    setTimeout(poll,100);
  }
  poll();
}
module.exports={ready:ready};
