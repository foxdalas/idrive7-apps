'use strict';
const fs=require('fs'),path=require('path'),os=require('os'),crypto=require('crypto');
function create(){let previous=null,old;
  async function show(ui,url){
    if(previous===url)return;const dir=path.join(os.tmpdir(),'foxdalas-dashboard-qr-'+process.getuid());
    try{fs.mkdirSync(dir,493);}catch(e){if(e.code!=='EEXIST')throw e;}
    const st=fs.lstatSync(dir);if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&18))throw Error('Unsafe QR directory');
    const file=path.join(dir,crypto.randomBytes(8).toString('hex')+'.png');
    fs.writeFileSync(file,require('./qr.js').qrPng(url,300).png,{flag:'wx',mode:420});
    const bundle=ui.getResourceBundle();
    try{await bundle.createResourceHandles([file]);await ui.getByName('shareQr').setValue(0,'Graphic',file,'ResourceId');await ui.flush();}
    catch(e){try{fs.unlinkSync(file);}catch(_){}throw e;}
    if(old){try{await bundle.destroyResourceHandles([old]);}catch(_){}try{fs.unlinkSync(old);}catch(_){}}
    old=file;previous=url;
  }
  async function close(ui){if(old){try{await ui.getResourceBundle().destroyResourceHandles([old]);}catch(_){}try{fs.unlinkSync(old);}catch(_){}old=null;}previous=null;}
  return {show,close};
}
module.exports={create};
