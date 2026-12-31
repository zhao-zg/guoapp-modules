const vm = require('node:vm'), fs=require('node:fs'), assert=require('node:assert/strict');
const basedir=require('node:path').resolve(__dirname, '..')+'/';
function load(id, response) {
 const calls=[];const c={};
 const host={utf8Encode:x=>Array.from(Buffer.from(x)),utf8Decode:x=>Buffer.from(x).toString(),base64Encode:x=>Buffer.from(x).toString("base64"),base64Decode:x=>Array.from(Buffer.from(x,"base64")),source:id,dramaId:x=>id+':'+x,fetch:r=>{calls.push(r.url);return response(r)},log:()=>{},cacheGet:k=>c[k]??'',cacheSet:(k,v)=>{c[k]=v},loadState:()=>null,saveState:()=>{},baseURL:()=>'',preferredSite:()=>'',rememberSite:()=>{}};
 const m={exports:{}};
 vm.runInNewContext(fs.readFileSync(basedir+id+'/main.js','utf8'),{module:m,exports:m.exports,host,console,Date},{filename:id});
 return {api:m.exports,calls};
}
const list=Array.from({length:20},(_,i)=>({vod_id:i+1,vod_name:'Synthetic '+i,vod_pic:'https://example.invalid/poster.jpg',vod_play_from:'fixture',vod_play_url:'Episode 1$https://example.invalid/fixture.m3u8',vod_remarks:'',vod_total:1,type_name:'fixture'}));
for(const id of ['cms-aggregate-video','cms-aggregate-adult']){
 const x=load(id,r=>({status:200,body:JSON.stringify({list,page:1,pagecount:3,limit:20,total:60}),headers:{},url:r.url}));
 const page=x.api.catalogPage(1,''); console.log(id,'items',page.items.length,'requests',x.calls.length);assert.equal(page.items.length,20); assert.equal(x.calls.length,1);assert(!x.calls.some(u=>u.includes('pz.v88.qzz.io')));
 const y=load(id,r=>({status:403,body:'Forbidden',headers:{},url:r.url}));
 try {y.api.catalogPage(1,'');} catch(e){}
 assert(!y.calls.some(u=>/1win|qzz\.io/.test(u)),'must not relay denied home requests');
 console.log(id,'denied requests',y.calls.length,'no relay');
}
for(const id of ['101movies','idj-anet88','idj-ffv1']){
 const x=load(id,r=>({status:403,body:'<html>Forbidden</html>',headers:{},url:r.url}));
 assert.throws(()=>x.api.catalogPage(1,''),/403/);console.log(id,'403 propagated');
}
const y=load('libvio',r=>({status:200,body:'<html><title>libvio - 影视资源站</title><a href="/app.apk">app</a></html>',headers:{},url:r.url}));
assert.throws(()=>y.api.catalogPage(1,''),/应用下载页/);console.log('libvio retired web page classified');
for(const id of ['baozimh','mycomic','manhuagui','sooplive']){
 const x=load(id,r=>{throw new Error('synthetic transport error')});
 assert.throws(()=>x.api.catalogPage(1,''),e=>/synthetic transport error/.test(String(e))&&!/沒有分類|没有分类/.test(String(e)));assert(x.calls.length>0);console.log(id,'default category calls transport');
}
