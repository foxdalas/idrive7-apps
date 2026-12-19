'use strict';
// Pure desired/observed-state policy. No process restart and no memory writes.
function initial(){return {version:1,enabled:false,failures:0,preparedBoot:null,attempt:null,reason:'disabled'};}
function valid(s){
  if(!s || s.version!==1 || typeof s.enabled!=='boolean' || !Number.isInteger(s.failures) || s.failures<0 || s.failures>3 ||
    !(s.preparedBoot===null || typeof s.preparedBoot==='string') || typeof s.reason!=='string') throw Error('Invalid control state');
  if(s.attempt && (typeof s.attempt.boot!=='string' || typeof s.attempt.healthy!=='boolean' ||
    !(s.attempt.token===null || typeof s.attempt.token==='string'))) throw Error('Invalid attempt');
  return s;
}
function create(io){
  var s=valid(io.load() || initial()), actual='unknown', token=null, since=null, ready=false, error=null, mixedSince=null, mixedToken=null;
  function save(){io.save(s);}
  function disable(reason){
    // Disarm first: a persistence failure must not leave the current ticket armed.
    io.disarm();s.enabled=false;s.reason=reason;
    try{save();}catch(e){
      ready=false;error='Disabled state could not be saved';
      // Missing state defaults to disabled; do not retain an old enable record.
      try{io.invalidate();}catch(_){}
      throw e;
    }
  }
  function check(){try{io.verify();ready=true;error=null;}catch(e){ready=false;error=e.message;}}
  function prepare(boot){
    if(typeof boot!=='string' || !boot || boot.length>80) throw Error('Invalid boot identity');
    if(s.preparedBoot===boot)return;
    var attempted=s.attempt && (s.attempt.token!==null || io.attempted());
    io.disarm();
    if(s.enabled && attempted && !s.attempt.healthy)s.failures=Math.min(3,s.failures+1);
    s.preparedBoot=boot;s.attempt=null;
    if(s.failures>=3){s.enabled=false;s.reason='recovery: unconfirmed starts';}
    save();check();
    if(!s.enabled)return;
    if(!ready){disable('bundle verification failed');return;}
    // Persist the attempt before creating its one-use ticket.
    s.attempt={boot:boot,token:null,healthy:false};s.reason='armed for this start';save();
    try{io.arm();}catch(e){error=e.message;disable('arming failed');}
  }
  function command(cmd){
    if(cmd==='enable'){
      check();if(!ready)throw Error(error || 'Bundle unavailable');
      // A repeated enable must not reset the recovery budget.
      if(!s.enabled){
        var next=Object.assign({},s,{enabled:true,failures:0,attempt:null,reason:'enable after head-unit restart'});
        try{io.save(next);}catch(e){
          // rename may have completed before directory fsync failed. A failed
          // enable acknowledgement must not leave a durable enabled record.
          ready=false;error='Enabled state could not be saved';
          try{io.disarm();}catch(_){}
          try{io.invalidate();}catch(_){}
          throw e;
        }
        s=next;
      }
    }else if(cmd==='disable') disable('disabled by user');
    else if(cmd!=='status')throw Error('Unsupported command');
    return status();
  }
  function observe(o,now){
    if(!Number.isSafeInteger(now)||now<0)throw Error('Invalid observation time');
    if(!o || ['stock','patched','mixed','absent','unknown'].indexOf(o.actual)<0)throw Error('Invalid observation');
    actual=o.actual;
    var next=o.token || null;
    if(actual==='mixed'){
      if(mixedToken!==next || mixedSince===null){mixedToken=next;mixedSince=now;}
      if(s.enabled && now-mixedSince>=2000){disable('recovery: mixed memory');return;}
    }else{mixedSince=null;mixedToken=null;}
    if(s.enabled && s.attempt && s.attempt.token && (next!==s.attempt.token || actual==='stock' || actual==='absent') && actual!=='unknown'){
      disable('recovery: patched process ended');return;
    }
    if(actual==='patched' && next){
      if(token!==next || since===null){token=next;since=now;}
      if(s.enabled && s.attempt){
        if(!s.attempt.token){s.attempt.token=next;save();}
        if(!s.attempt.healthy && now-since>=60000){s.attempt.healthy=true;s.failures=0;s.reason='observed healthy';save();}
      }
    }else {token=null;since=null;}
  }
  function status(){return {version:1,enabled:s.enabled,actual:actual,reason:s.reason,error:error,
    ready:ready,failures:s.failures,pending:s.enabled?(actual==='stock'||actual==='absent'):(actual==='patched'||actual==='mixed'),
    canEnable:ready&&!s.enabled,canDisable:s.enabled||actual==='patched'||actual==='mixed'};}
  check();return {prepare:prepare,command:command,observe:observe,status:status};
}
module.exports={create:create,initial:initial,valid:valid};
