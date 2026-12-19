// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';

// Adapter around the attributed, pinned upstream semantic locator. Profiles
// describe presentation separately from capture. The default retains AVB,
// requests map-only content, and leaves BMW guidance to its native producer.
var upstream = require('../third_party/idrive-apps/native/waze-on-cluster/patch/carplay_locate');
var plans = require('./plan');
var elf = require('./elf');
var crypto = require('crypto');
var REFERENCE = { width:1088, height:480, mmWidth:138, mmHeight:61,
  safe:{x:286,y:72,width:504,height:368} };
function geometry(g) {
  g = g || REFERENCE;
  ['width','height','mmWidth','mmHeight'].forEach(function(k) {
    if (!Number.isInteger(g[k]) || g[k] <= 0 || g[k] > 65535) throw new Error('invalid geometry '+k);
  });
  if (g.width % 2 || g.height % 2 || g.width > 1088 || g.height > 480)
    throw new Error('renderer supports even dimensions up to 1088x480');
  var s=g.safe;
  if (!s || !['x','y','width','height'].every(function(k){return Number.isInteger(s[k]) && s[k]>=0;} ) ||
      !s.width || !s.height || s.x+s.width>g.width || s.y+s.height>g.height)
    throw new Error('safe rectangle must lie within the frame');
  return JSON.parse(JSON.stringify(g));
}
function pair(a,b) { var buf=Buffer.alloc(8);buf.writeUInt32LE(a,0);buf.writeUInt32LE(b,4);return buf; }
function probe(image) { elf.parse(image); return upstream.locate(image); }
function create(image, options) {
  options=options || {};
  if (String(options.coding) !== '7') throw new Error('activation currently requires explicit coding 7');
  if (options.panel && options.panel !== 'high') throw new Error('only high is implemented');
  var presentation=options.presentation || 'renderer';
  if (['renderer','stock'].indexOf(presentation)<0) throw new Error('presentation must be renderer or stock');
  var g=geometry(options.geometry), loc=probe(image), missing=[];
  ['variant','sink','selfstart','res','mapurl','showui','fps'].forEach(function(k){
    if(!loc[k] || !loc[k].ok) missing.push(k+': '+(loc[k] && loc[k].reason));
  });
  // Free-drive/map-only/native guidance is one coherent profile. Never silently
  // omit URL edits and end up with two maneuver cards or route-only video.
  if(missing.length) throw new Error('activation unsupported:\n'+missing.join('\n'));
  if(options.backport !== undefined && ['on-ramp-defaults','on-ramp-036'].indexOf(options.backport)<0)
    throw new Error('unsupported backport');
  var backport=options.backport ? require(options.backport === 'on-ramp-036' ?
    './backports/on_ramp' : './backports/on_ramp_defaults') : null;
  var edits=backport ? backport.edits(image) : [];
  function put(name,offset,to,stockHex) {
    var from=Buffer.from(image.slice(offset,offset+to.length));
    if(stockHex && !from.equals(Buffer.from(stockHex,'hex'))) throw new Error(name+': not stock');
    if(from.length!==to.length || from.equals(to)) throw new Error(name+': invalid or already patched');
    edits.push(plans.edit(name,offset,from,to));
  }
  var v=Buffer.alloc(4);v.writeUInt32LE(loc.variant.high,0);
  var orig=Buffer.alloc(4);orig.writeUInt32LE(loc.variant.original,0);
  put('variant',loc.variant.slot,v,orig.toString('hex'));
  put('selfstart',loc.selfstart.offset,Buffer.from(loc.selfstart.patched,'hex'),loc.selfstart.original);
  // Native-renderer experiments retain the stock geometry until observed.
  if(presentation==='renderer') {
    // Reject a previous geometry patch masquerading as a fresh reference.
    if(image.readUInt32LE(loc.res.mm)===138 && image.readUInt32LE(loc.res.mm+4)===61)
      throw new Error('geometry already carries the capture profile');
    put('res-mm',loc.res.mm,pair(g.mmWidth,g.mmHeight));
    put('res-px',loc.res.px,pair(g.width,g.height));
    put('res-safe1',loc.res.safe1,pair(0,g.safe.width));
    var last=pair(g.safe.height,0);last.writeUInt16LE(g.safe.x,4);last.writeUInt16LE(g.safe.y,6);
    put('res-safe2',loc.res.safe2,last);
  }
  if(loc.mapurl.slotIs!=='stock' || loc.mapurl.leaIs!=='stock' || loc.showui.strIs!=='stock' || loc.showui.callIs!=='stock' || loc.fps.is!=='stock')
    throw new Error('URL/FPS sites must be stock');
  put('mapurl-data',loc.mapurl.slot,Buffer.from(loc.mapurl.slotBytes,'hex'));
  put('mapurl-load',loc.mapurl.lea,Buffer.from(loc.mapurl.leaBytes,'hex'));
  put('showui-data',loc.showui.str,Buffer.from(loc.showui.strBytes,'hex'));
  put('showui-load',loc.showui.call,Buffer.from(loc.showui.callBytes,'hex'),loc.showui.callStock);
  put('fps',loc.fps.site,Buffer.from(loc.fps.patchedBytes,'hex'),loc.fps.stockBytes);
  var p=plans.assemble(edits,{buildId:loc.buildId,panel:'high',target:options.target});
  p.purpose='carplay-activation';p.presentation=presentation;p.transport='stock-avb';p.coding=7;
  p.geometry=presentation==='renderer'?g:null;
  p.backports=options.backport ? [options.backport] : [];
  p.guidance='native';p.mapOnly=true;p.freeDrive=true;p.maxFPS=30;
  p.imageSha256=crypto.createHash('sha256').update(image).digest('hex');
  // Startup guards verify the untouched stock transport and converter context
  // along with changed regions, before the loader writes anything.
  p.guards=[{name:'stock-sink',offset:loc.sink.offset,
    bytes:image.slice(loc.sink.offset,loc.sink.offset+loc.sink.len+1).toString('hex')}];
  if(backport && backport.guards) p.guards=p.guards.concat(backport.guards(image));
  return p;
}
function preload(image,p) {
  if(plans.verify(image,p)!=='original' || !p.buildId) throw new Error('preload export requires original identified image');
  var e=elf.parse(image), entries=p.edits.slice();
  (p.guards || []).forEach(function(g){
    if(typeof g.bytes!=='string' || !/^(?:[0-9a-f]{2})+$/.test(g.bytes) || !Number.isSafeInteger(g.offset) || g.offset<0)
      throw new Error('invalid preload guard');
    entries.push({name:g.name,offset:g.offset,from:g.bytes,to:g.bytes});
  });
  plans.validate({version:1,edits:entries});
  if(entries.length>32 || p.buildId.length>128) throw new Error('preload limits exceeded');
  var lines=['wocplan 1','build-id '+p.buildId];
  entries.forEach(function(x){
    var n=x.from.length/2,s=e.loadAtOffset(x.offset);
    if(!/^[a-z0-9-]{1,31}$/.test(x.name) || n>128 || !s || x.offset+n>s.offset+s.filesz)
      throw new Error('invalid preload region '+x.name);
    if(!image.slice(x.offset,x.offset+n).equals(Buffer.from(x.from,'hex'))) throw new Error('preload region not stock');
    var va=e.vaddrOf(x.offset);
    e.segments.forEach(function(seg){
      if(seg.type===0x6474e552 && va<seg.vaddr+seg.memsz && va+n>seg.vaddr) throw new Error('preload edit overlaps RELRO');
    });
    lines.push('edit '+x.name+' '+va.toString(16)+' '+x.from+' '+x.to);
  });
  lines.push('end '+entries.length);
  var text=lines.join('\n')+'\n';
  if(Buffer.byteLength(text)>=32768) throw new Error('preload plan too large');
  return text;
}
module.exports={create:create,probe:probe,preload:preload,geometry:geometry,REFERENCE:REFERENCE};
