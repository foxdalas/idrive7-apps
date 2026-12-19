'use strict';
var disk=require('fs');
var FILE='/run/carplay-research-video/dashboard.json';
function observe(executable,now,io) {
  var fs=io||disk;
  function unavailable(reason){return {available:false,reason:reason};}
  try {
    var st=fs.lstatSync(FILE);
    if(!st.isFile()||st.nlink!==1||st.size>8192||st.size<2||(st.mode&18))return unavailable('invalid telemetry file');
    var age=now-st.mtime.getTime();
    if(!Number.isFinite(age)||age<0||age>3500)return unavailable('telemetry expired');
    var v=JSON.parse(fs.readFileSync(FILE,'utf8'));
    if(v.version!==1||!Number.isInteger(v.pid)||v.pid<=0||
      !/^[0-9]{1,20}$/.test(v.startTicks)||typeof v.startTicks!=='string'||
      typeof v.frameId!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(v.frameId)||
      !Number.isSafeInteger(v.frameAgeMs)||v.frameAgeMs< -1||!v.feed)return unavailable('invalid telemetry');
    var proc='/proc/'+v.pid;
    function identity(){
      var stat=fs.readFileSync(proc+'/stat','utf8');
      return fs.readlinkSync(proc+'/exe')===executable&&stat.slice(stat.lastIndexOf(')')+2).trim().split(/\s+/)[19]===v.startTicks;
    }
    if(!identity())return unavailable('decoder changed');
    var uid=/^Uid:\s+\d+\s+(\d+)/m.exec(fs.readFileSync(proc+'/status','utf8'));
    if(!uid||Number(uid[1])!==st.uid)return unavailable('telemetry owner mismatch');
    function text(s){return typeof s==='string'&&s.length<=160&&!/[\x00-\x1f\x7f]/.test(s)?s:null;}
    var state=text(v.feed.state),target=text(v.feed.target);
    if(!state||target===null||!identity())return unavailable('invalid decoder status');
    return {available:true,pid:v.pid,frameId:v.frameId,
      frameAgeMs:v.frameAgeMs<0?-1:v.frameAgeMs+Math.ceil(age),
      state:state,target:target,bmwRoute:v.feed.bmw_route===1,
      reason:text(v.feed.reason)||'',page:text(v.feed.page)||''};
  }catch(_){return unavailable('decoder unavailable');}
}
module.exports={observe:observe};
