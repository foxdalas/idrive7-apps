'use strict';
const crypto=require('crypto'),zlib=require('zlib');
const HOST='172.16.222.97',PORT=8476,TTL=10*60*1000,LIMIT=1024*1024;
function manager(clock=Date.now){
  let value=null;
  function stop(){value=null;}
  function current(){if(value&&clock()>=value.expires)stop();return value;}
  function save(capture,native){
    if(typeof capture!=='string'||Buffer.byteLength(capture)>LIMIT)throw Error('Capture exceeds 1 MiB');
    const parsed=JSON.parse(capture);
    if(!parsed||![1,2].includes(parsed.version)||!Array.isArray(parsed.events))throw Error('Invalid Dashboard capture');
    const token=crypto.randomBytes(16).toString('hex'),expires=clock()+TTL;
    const bytes=zlib.gzipSync(Buffer.from(JSON.stringify({version:1,app:'Dashboard',createdAt:new Date(clock()).toISOString(),
      navigation:parsed,native:native||{available:false}},null,2)));
    value={token,expires,bytes};
    return {url:'http://'+HOST+':'+PORT+'/'+token+'/',expires};
  }
  function handler(req,res){
    const v=current(),remote=(req.socket.remoteAddress||'').replace(/^::ffff:/,'');
    const allowed=/^172\.16\.222\.(\d{1,3})$/.exec(remote);
    const head={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",'Connection':'close'};
    function send(code,type,body,extra){res.writeHead(code,Object.assign(head,{'Content-Type':type},extra));res.end(body);}
    if(!v||!allowed||Number(allowed[1])>254||!['GET','HEAD'].includes(req.method)||
      req.headers.host!==HOST+':'+PORT)return send(404,'text/plain','Not available');
    const base='/'+v.token+'/';
    if(req.url===base+'dashboard-diagnostics.json.gz')return send(200,'application/gzip',req.method==='HEAD'?undefined:v.bytes,
      {'Content-Disposition':'attachment; filename="dashboard-diagnostics.json.gz"','Content-Length':v.bytes.length});
    if(req.url!==base)return send(404,'text/plain','Not available');
    const page='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Dashboard diagnostics</title>'+
      '<h1>Dashboard diagnostics</h1><p>The archive contains navigation observations and native service status. It may include route details.</p>'+
      '<p><a href="dashboard-diagnostics.json.gz">Download diagnostics</a></p><p>Access expires after 10 minutes. Stop sharing in Dashboard when finished.</p>';
    send(200,'text/html; charset=utf-8',req.method==='HEAD'?undefined:page);
  }
  return {save,stop,current,handler};
}
module.exports={manager,HOST,PORT,TTL,LIMIT};
