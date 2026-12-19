'use strict';
// Read-only target discovery. No guessed uid, gid or stock preload.
var fs=require('fs'),path=require('path');
var BASE='/var/opt/foxdalas-dashboard-service/versions/';
function target(prefix) {
  function read(p){return fs.readFileSync(path.join(prefix,p),'utf8');}
  var proc=path.join(prefix,'/proc');
  var pids=fs.readdirSync(proc).filter(function(p){
    if(!/^[1-9][0-9]*$/.test(p))return false;
    try{return fs.readlinkSync(path.join(proc,p,'exe'))==='/usr/bin/carplay';}
    catch(e){if(e.code==='ENOENT'||e.code==='ESRCH')return false;throw e;}
  });
  if(pids.length!==1)throw Error('Exactly one running stock CarPlay process is required for installation');
  var p=path.join('/proc',pids[0]),before=read(p+'/stat');
  var status=read(p+'/status'),uid=/^Uid:\s+\d+\s+(\d+)/m.exec(status),gid=/^Gid:\s+\d+\s+(\d+)/m.exec(status);
  if(!uid||!gid||Number(uid[1])<=0)throw Error('Cannot determine CarPlay credentials');
  var groups=read('/etc/group').split('\n').map(function(l){return l.split(':');});
  function group(name){var rows=groups.filter(function(g){return g[0]===name;});
    if(rows.length!==1||!/^\d+$/.test(rows[0][2])||Number(rows[0][2])<=0)throw Error('Missing/ambiguous group '+name);
    return Number(rows[0][2]);}
  var uiGid=group('tm_oap_app');
  ['hmi_5000','mgu_ufipc','video'].forEach(group);
  var env=read(p+'/environ').split('\0').filter(function(s){return s.indexOf('LD_PRELOAD=')===0;});
  if(env.length>1)throw Error('Ambiguous stock preload');
  var preload=(env[0]||'LD_PRELOAD=').slice(11).split(/[ :]+/).filter(Boolean);
  preload.forEach(function(s){if(!/^\/[a-zA-Z0-9_./-]+$/.test(s)||s.split('/').indexOf('..')>=0)throw Error('Invalid preload path');});
  if(preload.some(function(s){return s.indexOf(BASE)===0||s.indexOf('/var/opt/carplay-research/')===0;}))
    throw Error('Dashboard loader is still mapped; disable and complete maintenance before replacing the native service');
  var after=read(p+'/stat');
  function identity(s){var end=s.lastIndexOf(')');var fields=s.slice(end+2).trim().split(/\s+/);
    if(end<0||fields.length<20||!/^\d+$/.test(fields[19]))throw Error('Invalid process identity');return fields[19];}
  if(identity(before)!==identity(after)||fs.readlinkSync(path.join(prefix,p,'exe'))!=='/usr/bin/carplay')throw Error('CarPlay changed during discovery');
  return {uid:Number(uid[1]),gid:Number(gid[1]),uiGid:uiGid,stockPreload:preload.join(':')};
}
module.exports={target:target,BASE:BASE};
