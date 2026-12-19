'use strict';
// One bounded request per Unix connection. No privileged action in the OAP app.
const SOCKET='/run/carplay-research-control/control.sock';
function create(render,connect,clock={setTimeout,clearTimeout}) {
  let active=false,epoch=0,timer,socket,busy=false;
  let state={actual:'unavailable',enabled:false,canEnable:false,canDisable:false,pending:false};
  function stop(){active=false;epoch++;busy=false;clock.clearTimeout(timer);if(socket)socket.destroy();socket=null;}
  function request(cmd){
    if(!active||busy)return;
    busy=true;render();const generation=epoch;
    let data='',finished=false,s;
    function finish(next){
      if(finished)return;finished=true;
      if(s)s.destroy();
      if(!active||generation!==epoch)return;
      socket=null;busy=false;state=next;render();
      clock.clearTimeout(timer);timer=clock.setTimeout(()=>request('status'),2000);
    }
    function failed(message){finish({actual:'unavailable',enabled:false,canEnable:false,canDisable:false,pending:false,error:message});}
    try{
      const dial=connect||require('net').createConnection;
      s=socket=dial({path:SOCKET});
      s.setTimeout(2500,()=>failed('Control service did not respond'));
      s.on('connect',()=>s.write(JSON.stringify({version:1,cmd})+'\n'));
      s.on('error',()=>failed('Control service unavailable'));
      s.on('end',()=>{if(!finished)failed('Incomplete control response');});
      s.on('data',chunk=>{
        data+=chunk.toString('utf8');if(Buffer.byteLength(data)>4096)return failed('Invalid control response');
        if(data.indexOf('\n')<0)return;
        try{
          const r=JSON.parse(data.trim());
          if(r.version!==1||r.ok!==true)return failed(typeof r.error==='string'?r.error.slice(0,160):'Control request failed');
          if(!['stock','patched','mixed','absent','unknown'].includes(r.actual)||
            !['enabled','canEnable','canDisable','pending','ready'].every(k=>typeof r[k]==='boolean'))throw Error();
          r.video=videoStatus(r.video);
          finish(r);
        }catch(_){failed('Invalid control response');}
      });
    }catch(_){failed('Control service unavailable');}
  }
  function start(){if(active)return;active=true;epoch++;request('status');}
  function text(){
    if(state.actual==='unavailable')return 'Patch  /  '+(state.error||'Control service unavailable');
    const desired=state.enabled?'Enabled':'Disabled';
    return 'Patch  /  '+desired+'  /  '+state.actual+
      (state.pending?'  /  Restart head unit to apply':'')+
      (state.reason && state.reason.indexOf('recovery:')===0?'  /  '+state.reason:'')+
      (state.error?'  /  '+String(state.error).slice(0,160):'');
  }
  function videoText(){
    const v=active&&state.video;
    if(!v||!v.available)return 'Native video  /  '+(v&&v.reason||'Unavailable');
    return 'Native video  /  '+v.state+'  /  Frame '+v.frameId+
      (v.frameAgeMs>=0?'  /  '+v.frameAgeMs+' ms ago':'  /  No decoded frame')+
      (v.bmwRoute?'  /  BMW route':'')+
      (v.reason?'  /  '+v.reason:'')+
      (v.page?'  /  '+v.page:'');
  }
  return {start,stop,text,videoText,pipeline:()=>active&&state.video?JSON.parse(JSON.stringify(state.video)):null,
    canEnable:()=>active&&!busy&&state.canEnable,
    canDisable:()=>active&&!busy&&state.canDisable,
    enable:()=>{if(active&&!busy&&state.canEnable)request('enable');},
    disable:()=>{if(active&&!busy&&state.canDisable)request('disable');}};
}
function videoStatus(v){
  const clean=s=>typeof s==='string'&&s.length<=160&&!/[\x00-\x1f\x7f]/.test(s);
  if(!v||typeof v.available!=='boolean')return null;
  if(!v.available)return {available:false,reason:clean(v.reason)?v.reason:'Unavailable'};
  if(!Number.isInteger(v.pid)||v.pid<=0||typeof v.frameId!=='string'||!/^[0-9]{1,20}$/.test(v.frameId)||
    !Number.isSafeInteger(v.frameAgeMs)||v.frameAgeMs< -1||!clean(v.state)||!clean(v.target)||
    typeof v.bmwRoute!=='boolean')return null;
  return {available:true,pid:v.pid,frameId:v.frameId,frameAgeMs:v.frameAgeMs,state:v.state,target:v.target,bmwRoute:v.bmwRoute,
    reason:clean(v.reason)?v.reason:'',page:clean(v.page)?v.page:''};
}
module.exports={create};
