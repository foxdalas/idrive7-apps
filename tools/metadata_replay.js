// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
// Offline JSONL replay only; no socket, hook installation or vehicle writes.
var fs=require('fs'),Model=require('../patch/metadata/model').Model;
function replay(text) {
  if(Buffer.byteLength(text)>1024*1024)throw new Error('replay exceeds 1 MiB');
  var model=new Model(),out=[];
  text.split('\n').forEach(function(line,index){
    if(!line.trim())return;
    try {
      var event=JSON.parse(line);
      if(event.kind==='tick')out.push(model.snapshot(event.at));
      else if(event.kind==='disconnect'){model.disconnect(event.at);out.push(model.snapshot(event.at));}
      else if(event.kind==='datagram') {
        if(typeof event.hex!=='string' || event.hex.length>8192 || !/^(?:[0-9a-fA-F]{2})+$/.test(event.hex))throw new Error('invalid hex payload');
        out.push(model.observe(Buffer.from(event.hex,'hex'),{pid:event.pid,start:event.start},event.at));
      } else throw new Error('unknown replay event');
    } catch(e) {throw new Error('replay line '+(index+1)+': '+e.message);}
  });
  return out;
}
if(require.main===module) {
  try {replay(fs.readFileSync(process.argv[2] || 0,'utf8')).forEach(function(s){process.stdout.write(JSON.stringify(s)+'\n');});}
  catch(e){console.error(e.message);process.exitCode=1;}
}
module.exports={replay:replay};
