'use strict';
// Optional browser integration test. Install playwright-core outside the repository.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const {pathToFileURL} = require('url');
const {chromium} = require('playwright-core');
const session = require('../apps/foxdalas_dashboard/src/maneuver_session');
(async()=>{
 const browser = await chromium.launch({channel:'chrome',headless:true});
 const temp = fs.mkdtempSync(path.join(os.tmpdir(),'kombi-lab-test-'));
 try {
  const page = await browser.newPage({viewport:{width:1440,height:1000}}), errors=[], requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  assert((await page.locator('#count').innerText()).includes('совпадений'));
  const previewNames=await page.evaluate(()=>Object.keys(previews));
  let previewCount=0;
  for(const name of previewNames){
   await page.selectOption('#scene',name);
   const count=await page.locator('#previewVariant option').count();previewCount+=count;
   for(let i=0;i<count;i++){
    if(count>1)await page.selectOption('#previewVariant',String(i));
    await page.waitForFunction(()=>document.getElementById('previewImage').complete&&document.getElementById('previewImage').naturalWidth>0);
    assert(await page.locator('#preview').isVisible());
    const report=JSON.parse(await page.locator('#previewReport').textContent());
    assert.strictEqual(await page.locator('#previewImage').evaluate(img=>img.naturalWidth),report.pixels.width);
    if(report.conversion&&report.conversion.dynamicTextOmitted)assert((await page.locator('#previewCaption').textContent()).includes('динамических надписей'));
    const before=await page.locator('#previewImage').getAttribute('src');
    await page.click('#demo');await page.click('#next');
    assert.strictEqual(await page.locator('#previewImage').getAttribute('src'),before,'static preview changed with replay');
   }
  }
  await page.selectOption('#scene','BMW_AG_Combustion_Main.ramscene');
  const graph=await page.evaluate(()=>graphs['BMW_AG_Combustion_Main.ramscene']);
  if(graph){assert(await page.locator('#graphPanel').isVisible());assert.strictEqual(await page.locator('#graphRows p').count(),graph.matches.length);}
  if(!previewNames.includes('BMW_AG_Combustion_Main.ramscene')){
   assert(!(await page.locator('#preview').isVisible()));
   assert(await page.locator('#previewMissing').isVisible());
   assert.strictEqual(await page.locator('#previewImage').getAttribute('src'),null);
  }
  await page.click('#demo');assert.strictEqual(await page.locator('#status').innerText(),'observed');
  const log = await page.evaluate(()=>JSON.parse(JSON.stringify(recording)));
  const demoBindings = await page.evaluate(()=>JSON.parse(JSON.stringify(bindings)));
  assert.strictEqual(await page.locator('#cueCanvas #guidance').count(),1);
  assert.strictEqual(await page.locator('#cueCanvas #junction').count(),1);
  assert.strictEqual(await page.locator('#cueCanvas #lane-arrows').count(),1);
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('#cueCanvas').screenshot({path:path.join(temp,'cue.png')});
  const expectedBindingDigest=crypto.createHash('sha256').update(JSON.stringify(log)).digest('hex');
  const bindingDownload=page.waitForEvent('download');await page.click('#exportBinding');const bd=await bindingDownload;
  await bd.saveAs(path.join(temp,'bindings.json'));
  const bindingFile=JSON.parse(fs.readFileSync(path.join(temp,'bindings.json'),'utf8'));
  assert.strictEqual(bindingFile.recordingSha256,expectedBindingDigest);assert.deepStrictEqual(bindingFile.bindings,demoBindings);
  await page.check('#compactCue');assert.strictEqual(await page.locator('#cueCanvas [data-layout="compact"]').count(),1);
  await page.uncheck('#compactCue');
  await page.evaluate(()=>show(1500));assert.strictEqual(await page.locator('#cueCanvas #lane-arrows').count(),0);
  assert.strictEqual(await page.locator('#cueCanvas #guidance').count(),1);
  await page.click('#play');assert.strictEqual(await page.locator('#cueCanvas #lane-arrows').count(),0,'resume rewound expired lanes');
  await page.click('#play');await page.evaluate(()=>show());
  const expected=session.replay(JSON.stringify(log)).frames;
  assert.deepStrictEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(frames))),expected);
  for(let i=1;i<expected.length;i++){
   await page.click('#next');assert.deepStrictEqual(JSON.parse(await page.locator('#frame').innerText()),expected[i]);
  }
  assert.strictEqual(await page.locator('#status').innerText(),'stopped');
  await page.click('#back');assert.strictEqual(await page.locator('#status').innerText(),expected[expected.length-2].status);
  const archive=path.join(temp,'test.json.gz');fs.writeFileSync(archive,zlib.gzipSync(JSON.stringify({version:1,app:'Dashboard',navigation:log,native:{status:'test'}})));
  await page.setInputFiles('#file',archive);await page.waitForFunction(()=>document.getElementById('source').textContent==='test.json.gz');
  assert.deepStrictEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(frames))),expected);
  assert(JSON.parse(await page.locator('#native').textContent()).status==='test');
  assert.strictEqual(await page.locator('#cueCanvas svg').count(),0,'fixture bindings leaked into an imported journal');
  assert((await page.locator('#cueStatus').innerText()).includes('отдельная офлайн-привязка'));
  await page.setInputFiles('#bindingFile',path.join(temp,'bindings.json'));
  await page.waitForFunction(()=>document.getElementById('bindingSource').textContent.startsWith('ОФЛАЙН-ГИПОТЕЗА'));
  assert.strictEqual(await page.locator('#cueCanvas #lane-arrows').count(),1);
  await page.setInputFiles('#bindingFile',{name:'wrong-bindings.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...bindingFile,recordingSha256:'0'.repeat(64)}))});
  await page.waitForFunction(()=>document.getElementById('error').textContent.includes('Привязка не соответствует'));
  assert.strictEqual(await page.locator('#cueCanvas #guidance').count(),1,'invalid sidecar changed prior binding');
  await page.setInputFiles('#file',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await page.waitForFunction(()=>document.getElementById('error').textContent.includes('Invalid journal'));
  assert.strictEqual(await page.locator('#source').innerText(),'test.json.gz');
  const download=page.waitForEvent('download');await page.click('#save');const d=await download;await d.saveAs(path.join(temp,'export.json'));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(temp,'export.json'),'utf8')).frames.map(f=>f.state),expected);
  await page.selectOption('#speed','5');await page.click('#play');await page.waitForFunction(()=>document.getElementById('status').textContent==='stopped',{},{timeout:5000});
  const routes=require('../apps/foxdalas_dashboard/src/route_identity');
  const routeA={sessionID:1,routeHandle:2},routeB={sessionID:1,routeHandle:3};
  const lane={directionToFollow:'RIGHT',otherDirections:[],directionsToFollow:['RIGHT'],isHighlighted:true,additionalLaneInfo:'NONE'};
  const lanes={rows:[{uid:'2',unreliable:false,lanes:[lane],laneMarkers:['SOLID','SOLID'],recommendedCarPositionLaneIndex:0,bargraphProgress:50}],carPositionLaneIndex:0};
  const v2={version:2,dropped:3,events:[
   {type:'sample',at:0,sample:Object.assign({},log.events[0].sample,{routeWindow:routes.window(routeA,routeA),lanes})},
   {type:'sample',at:100,sample:Object.assign({},log.events[0].sample,{routeWindow:routes.window(routeA,routeB),lanes,maneuver:null})}
  ]};
  await page.setInputFiles('#file',{name:'v2.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(v2))});
  await page.waitForFunction(()=>document.getElementById('source').textContent.includes('v2.json'));
  assert.strictEqual(await page.locator('#cueCanvas svg').count(),0);
  assert((await page.locator('#source').innerText()).includes('пропущено 3'));
  const v2expected=session.replay(JSON.stringify(v2)).frames;
  assert(v2expected[0].lanes.value);assert.strictEqual(v2expected[1].lanes.value,null);
  assert.deepStrictEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(frames))),v2expected);
  await page.setInputFiles('#file',{name:'large.json.gz',mimeType:'application/gzip',buffer:zlib.gzipSync(Buffer.alloc(2*1024*1024+1,32))});
  await page.waitForFunction(()=>document.getElementById('error').textContent.includes('Распакованный архив больше'));
  assert((await page.locator('#source').innerText()).includes('v2.json'));
  await page.locator('#search').fill('NaviBBLaneGuiding');assert((await page.locator('#labels').innerText()).includes('NaviBBLaneGuiding'));
  await page.setViewportSize({width:390,height:844});
  if(previewNames.length)await page.selectOption('#scene',previewNames[0]);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile horizontal overflow');
  await page.screenshot({path:path.join(temp,'mobile.png'),fullPage:true});
  assert.deepStrictEqual(errors,[]);assert(requests.every(x=>x.startsWith('file:')||x.startsWith('blob:')||x.startsWith('data:image/bmp;base64,')||x.startsWith('data:font/ttf;base64,')),'unexpected network request');
  console.log('Replay parity, cue rendering/expiry, binding isolation and identity, v2 lanes/routes, gzip bounds, export, playback, '+previewCount+' static previews and mobile layout passed. Screenshots: '+temp);
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
