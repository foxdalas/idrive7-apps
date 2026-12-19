'use strict';
const fs=require('fs'),path=require('path'),os=require('os');
// App-owned private temporary storage. A click replaces this app user's last
// capture, never follows existing links, and never writes route data automatically.
function save(text,base=os.tmpdir(),uid=process.getuid()) {
  if(typeof text!=='string'||Buffer.byteLength(text,'utf8')>1024*1024)throw Error('Capture exceeds 1 MiB');
  if(!Number.isSafeInteger(uid)||uid<0)throw Error('Invalid app identity');
  const dir=path.join(base,'foxdalas-dashboard-capture-'+uid);
  try{fs.mkdirSync(dir,448);}catch(e){if(e.code!=='EEXIST')throw e;}
  const st=fs.lstatSync(dir);
  if(!st.isDirectory()||st.uid!==uid||(st.mode&63))throw Error('Capture directory is not private');
  const file=path.join(dir,'session.json');
  try{
    const old=fs.lstatSync(file);
    if(!old.isFile()||old.nlink!==1||old.uid!==uid||(old.mode&63))throw Error('Existing capture is not private');
  }catch(e){if(e.code!=='ENOENT')throw e;}
  const tmp=path.join(dir,'capture-'+process.pid+'-'+require('crypto').randomBytes(6).toString('hex')+'.tmp');
  let fd;
  try{
    fd=fs.openSync(tmp,'wx',384);fs.writeFileSync(fd,text);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
    fs.renameSync(tmp,file);
    const d=fs.openSync(dir,'r');try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
    return file;
  }finally{
    if(fd!==undefined)fs.closeSync(fd);
    try{fs.unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')throw e;}
  }
}
module.exports={save};
