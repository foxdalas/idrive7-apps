'use strict';
// Compile the actual vendored parser in a host-only harness. The generated
// program contains no dlopen constructor, process attachment or memory patch.
var fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process'),assert=require('assert');
var a=require('../patch/activation'),fixture=require('../third_party/idrive-apps/native/waze-on-cluster/patch/test/synthetic_carplay');
var source=fs.readFileSync('third_party/idrive-apps/native/waze-on-cluster/preload/wocpatch.c','utf8');
function between(first,last) {var start=source.indexOf(first),end=source.indexOf(last,start);assert(start>=0&&end>start);return source.slice(start,end);}
var harness='#include <stdint.h>\n#include <stddef.h>\n#include <stdio.h>\n#include <stdarg.h>\n#include <string.h>\n#include <stdlib.h>\n'+
 between('#define PLAN_MAX','/* The redirects in force:')+
 between('struct page {','static size_t __attribute__')+
 between('static int hexval','static int read_file')+
 '\nint main(void) { struct scratch s={0}; size_t n=fread(s.text,1,sizeof s.text,stdin); if(parse_plan(&s,s.text,n)<0) {fprintf(stderr,"%s\\n",s.why);return 1;} printf("%d\\n",s.plan.n);return 0;}\n';
var dir=fs.mkdtempSync(path.join(os.tmpdir(),'preload-parser-')),file=path.join(dir,'parser.c'),bin=path.join(dir,'parser');
try {
 fs.writeFileSync(file,harness);
 var r=cp.spawnSync(process.env.CC || 'cc',['-std=gnu99','-Wall','-Wextra','-Werror',file,'-o',bin],{encoding:'utf8'});
 assert.strictEqual(r.status,0,r.stderr);
 var b=fixture.build().buf,p=a.create(b,{coding:7}),text=a.preload(b,p);
 r=cp.spawnSync(bin,[],{input:text,encoding:'utf8'});assert.strictEqual(r.status,0,r.stderr);assert.strictEqual(r.stdout,'12\n');
 [text.slice(0,-1),text.replace('end 12','end 11'),text+'garbage\n',text.replace('wocplan 1','wocplan 2'),text.replace('edit variant','unknown variant')].forEach(function(bad){
  var r=cp.spawnSync(bin,[],{input:bad,encoding:'utf8'});assert.strictEqual(r.status,1,bad);
 });
 console.log('Actual preload C parser accepts exported plan and rejects truncation, count mismatch and unsupported records; no loader executed');
} finally {fs.readdirSync(dir).forEach(function(n){fs.unlinkSync(path.join(dir,n));});fs.rmdirSync(dir);}
