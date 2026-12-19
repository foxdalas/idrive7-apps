'use strict';
var fs=require('fs'),path=require('path'),net=require('net'),crypto=require('crypto');
var state=require('./state'), arming=require('../arm'), elfReader=require('../elf'), observer=require('./observe');
var RUNTIME='/run/carplay-research-control', SOCKET=RUNTIME+'/control.sock';
function disarm(root){try{fs.unlinkSync(path.join(root,'trial.ticket'));}catch(e){if(e.code!=='ENOENT')throw e;}}
function atomic(file,value){
  var tmp=file+'.tmp-'+process.pid+'-'+crypto.randomBytes(6).toString('hex'),fd=fs.openSync(tmp,'wx',384);
  try{
    try{fs.writeFileSync(fd,JSON.stringify(value)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(tmp,file);var dir=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
  }finally{try{fs.unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
function read(file){var st=fs.lstatSync(file);if(!st.isFile()||st.size>65536)throw Error('Invalid control file');return JSON.parse(fs.readFileSync(file,'utf8'));}
function configuration(root){
  if(process.platform!=='linux'||process.getuid()!==0)throw Error('Control service requires Linux root');
  var dir=fs.lstatSync(root),file=fs.lstatSync(path.join(root,'control.json'));
  if(!dir.isDirectory()||dir.uid!==0||(dir.mode&18)||!file.isFile()||file.uid!==0||(file.mode&63))
    throw Error('Control root/config must be root-owned and protected');
  var c=read(path.join(root,'control.json'));
  if(c.version!==1 || !Number.isInteger(c.uid)||c.uid<=0 || !Number.isInteger(c.gid)||c.gid<0 ||
    !Number.isInteger(c.uiGid)||c.uiGid<=0)throw Error('Configure actual CarPlay uid/gid and authorized UI group');
  return c;
}
function controller(root,c){
  var file=path.join(root,'control-state.json'),reference='/usr/bin/carplay';
  return state.create({
    load:function(){try{
      var st=fs.lstatSync(file);
      if(!st.isFile()||st.uid!==0||st.nlink!==1||(st.mode&63))throw Error('Unprotected control state');
      return read(file);
    }catch(e){if(e.code==='ENOENT')return null;throw e;}},
    attempted:function(){
      try{var p=path.join(root,'trial.ticket'),st=fs.lstatSync(p);
        return st.isFile()&&st.size===6&&fs.readFileSync(p,'utf8')==='spent\n';
      }catch(e){if(e.code==='ENOENT')return false;throw e;}
    },
    invalidate:function(){
      try{fs.unlinkSync(file);}catch(e){if(e.code!=='ENOENT')throw e;}
      var fd=fs.openSync(root,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    },
    save:function(s){atomic(file,s);},disarm:function(){disarm(root);},
    verify:function(){
      function protectedFile(name){var st=fs.lstatSync(path.join(root,name));
        if(!st.isFile()||st.uid!==0||(st.mode&18))throw Error('Unprotected control artifact');}
      protectedFile('manifest.json');
      var declared=read(path.join(root,'manifest.json'));
      Object.keys(declared.artifacts||{}).concat(['activation.json']).forEach(function(name){
        if(!/^(?:control\/)?[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name))throw Error('Invalid artifact path');
        protectedFile(name);
      });
      var m=arming.verify(root,reference,c.uid,c.gid);
      if(!m.activationJsonSha256 || crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'activation.json'))).digest('hex')!==m.activationJsonSha256)
        throw Error('Control requires a matching activation JSON');
    },
    arm:function(){arming.arm(root,reference,c.uid,c.gid);}
  });
}
function serve(control,socket,permissions,transport){
  var clients=0;
  var server=(transport||net).createServer(function(s){
    if(++clients>8){s.destroy();}
    s.on('close',function(){clients--;});s.on('error',function(){});
    s.setTimeout(2000,function(){s.destroy();});
    var data='',done=false;
    s.on('data',function(chunk){
      if(done)return;data+=chunk.toString('utf8');
      if(Buffer.byteLength(data)>256){done=true;s.destroy();return;}
      if(data.indexOf('\n')<0)return;done=true;
      try{
        var req=JSON.parse(data.trim());
        if(!req||Object.keys(req).sort().join(',')!=='cmd,version'||req.version!==1 ||
          ['status','enable','disable'].indexOf(req.cmd)<0)throw Error('Invalid command');
        var result=control.command(req.cmd);
        s.end(JSON.stringify(Object.assign({ok:true},result))+'\n');
      }catch(e){s.end(JSON.stringify({version:1,ok:false,error:String(e.message).slice(0,160)})+'\n');}
    });
  });
  server.on('error',function(e){console.error('Patch control: '+e.message);});
  server.listen(socket,function(){if(permissions){fs.chownSync(socket,0,permissions.gid);fs.chmodSync(socket,432);}});
  return server;
}
function main(root,mode){
  var c=configuration(root),control=controller(root,c);
  if(mode==='prepare'){
    control.prepare(fs.readFileSync('/proc/sys/kernel/random/boot_id','utf8').trim());return;
  }
  if(mode!=='serve')throw Error('Expected prepare or serve');
  var runtime=fs.lstatSync(RUNTIME);
  if(!runtime.isDirectory()||runtime.uid!==0||(runtime.mode&18))throw Error('Unsafe runtime directory');
  var server=serve({command:function(cmd){
    return Object.assign({},control.command(cmd),{video:require('./video').observe(root+'/waze-on-cluster',Date.now())});
  }},SOCKET,{gid:c.uiGid});
  var plan=read(path.join(root,'activation.json')),elf=elfReader.parse(fs.readFileSync('/usr/bin/carplay'));
  var origin=process.hrtime();
  function poll(){
    try{var t=process.hrtime(origin);control.observe(observer.observe('/usr/bin/carplay',plan,elf),Math.floor(t[0]*1000+t[1]/1e6));}
    catch(e){try{disarm(root);}catch(_){}console.error('Patch observation failed: '+e.message);}
  }
  poll();var timer=setInterval(poll,2000);
  function close(){clearInterval(timer);server.close(function(){process.exit(0);});}
  process.on('SIGTERM',close);process.on('SIGINT',close);
}
if(require.main===module){
  var root=path.dirname(__dirname);
  try{main(root,process.argv[2]);}catch(e){
    // Missing/invalid configuration cannot leave an old ticket armed or block CarPlay.
    try{disarm(root);}catch(_){}
    console.error('Patch control unavailable: '+e.message);
    process.exitCode=process.argv[2]==='prepare'?0:1;
  }
}
module.exports={serve:serve,atomic:atomic,main:main};
