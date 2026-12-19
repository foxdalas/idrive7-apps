'use strict';
var fs=require('fs'),path=require('path');
// Called once per boot before CarPlay. Disabled means no Dashboard preload at all.
function prepare(root,output,run){
  var manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.json'),'utf8'));
  if(typeof manifest.stockPreload!=='string'||(manifest.stockPreload&&!/^(?:\/[a-zA-Z0-9_./-]+)(?::\/[a-zA-Z0-9_./-]+)*$/.test(manifest.stockPreload)))throw Error('Invalid stock preload');
  var baseline='# Dashboard disabled; retain the stock service environment\n';
  // Publish stock first. An exception during preparation never leaves an enabled env.
  fs.writeFileSync(output,baseline,{mode:384});
  run(root,'prepare');
  var state=JSON.parse(fs.readFileSync(path.join(root,'control-state.json'),'utf8'));
  if(state.enabled===true&&fs.readFileSync(path.join(root,'trial.ticket'),'utf8')==='armed\n') {
    var bytes=fs.readFileSync(path.join(root,'activation.env'));
    var temp=output+'.new';fs.writeFileSync(temp,bytes,{flag:'wx',mode:384});fs.renameSync(temp,output);
  }
}
if(require.main===module){try{
  if(process.platform!=='linux'||process.getuid()!==0)throw Error('Prepare requires Linux root');
  var root=path.join(fs.realpathSync(__dirname),'runtime');
  prepare(root,'/run/foxdalas-dashboard-service/activation.env',require('./runtime/control/daemon').main);
}catch(e){console.error('Dashboard preparation: '+e.message);process.exitCode=0;}}
module.exports={prepare:prepare};
