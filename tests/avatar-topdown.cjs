'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
class FakeSvgImage {
 constructor(){this.complete=true;this.naturalWidth=64;}
 set src(src){this._src=src;}
 get src(){return this._src;}
}
const context=vm.createContext({window:{},Image:FakeSvgImage});
const avatarSource=fs.readFileSync('player-avatar.js','utf8');
const artSource=fs.readFileSync('src/shared/graveyard-art.js','utf8');
vm.runInContext(avatarSource,context,{filename:'player-avatar.js'});
vm.runInContext(artSource,context,{filename:'src/shared/graveyard-art.js'});
const Avatar=context.window.PartyPlayerAvatar,Art=context.window.GhostCemeteryArt;
const p={id:'one',name:'Tester',color:'#ff628c',x:420,y:285,
 dir:{x:0,y:-1},vx:0,vy:0};
function probe(){
 const calls=[];
 const ctx=new Proxy({},{
   get(_target,key){
     if(key==='globalAlpha')return 1;
     if(key==='createRadialGradient'||key==='createLinearGradient')return (...args)=>{calls.push([key,...args]);return{addColorStop(){}};};
     return (...values)=>{calls.push([key,...values]);};
   },
   set(){return true;}
 });
 return {ctx,calls};
}
const image=Avatar.svgFor(p.color,'idle');
assert.match(image,/viewBox="0 0 64 64"/);
assert.match(image,/data-view="top-down"/,'no front-facing sprite');
assert.doesNotMatch(image,/data-view="side"/);
assert.doesNotMatch(image,/M25 44 23 62/,'no old standing legs');
assert.doesNotMatch(image,/rx="3\.4" ry="3\.8"/,'no old frontal eyes');
assert.ok(Avatar.svgFor(p.color,'hold').includes('data-pose="hold"'));
assert.ok(Avatar.svgFor(p.color,'attack').includes('data-pose="attack"'));
assert.equal(Avatar.imageFor(p.color,'idle'),Avatar.imageFor(p.color,'idle'),
 'cache one SVG per color/pose');
for(const [dir,angle] of [
 [{x:0,y:-1},0],[{x:1,y:0},Math.PI/2],
 [{x:0,y:1},Math.PI],[{x:-1,y:0},3*Math.PI/2]
]){
 p.dir=dir;
 const {ctx,calls}=probe();
 Avatar.draw(ctx,p,{time:1});
 const translations=calls.filter(x=>x[0]==='translate');
 assert.equal(translations.length,1,'avatar must use one shared physics origin');
 assert.equal(translations[0][1],p.x);
 assert.equal(translations[0][2],p.y);
 const rotation=calls.find(x=>x[0]==='rotate');
 assert.ok(rotation&&Math.abs(rotation[1]-angle)<1e-9,
   'overhead sprite must rotate with the joystick');
 const body=calls.find(x=>x[0]==='drawImage');
 assert.ok(body,'cached SVG must be used');
 assert.deepEqual(body.slice(2),[-26,-26,52,52],
   'avatar is centered around the origin, not placed above/below it');
 const shadow=calls.find(x=>x[0]==='ellipse');
 assert.equal(shadow[1],0);assert.equal(shadow[2],0);
 const label=calls.find(x=>x[0]==='fillText'&&x[1]===p.name);
 assert.equal(label[2],p.x);
 assert.equal(label[3],p.y-30);
 assert.ok(calls.findIndex(x=>x[0]==='restore')<
   calls.findIndex(x=>x[0]==='fillText'),'name remains horizontal outside rotation');
}
{
 const {ctx,calls}=probe();Avatar.draw(ctx,p,{local:true,label:false});
 assert.ok(calls.some(x=>x[0]==='translate'&&x[1]===0&&x[2]===0));
 assert.ok(!calls.some(x=>x[0]==='fillText'));
}
for(const theme of ['graveyard','egypt']){
 const ghostSvg=Art.actorSVG(true,p.color,'float0',theme);
 assert.match(ghostSvg,/data-view="top-down"/,
   'Ghost Attack '+theme+' spirit is also overhead');
 if(theme==='egypt'){
   assert.match(ghostSvg,/data-actor="pharaoh-ghost"/);
   assert.match(ghostSvg,/url\(#nemes\)/);
 }
 const {ctx,calls}=probe();
 Art.drawActor(ctx,p,p.color,true,0,theme);
 assert.ok(calls.some(x=>x[0]==='translate'&&x[1]===p.x&&x[2]===p.y),
   'ghost and player share identical world-space origin');
 assert.ok(calls.some(x=>x[0]==='drawImage'&&x[2]===-27&&x[3]===-27&&
   x[4]===54&&x[5]===54),'ghost sprites must be centered top-down');
}
const shared=fs.readFileSync('character-system.js','utf8');
assert.match(shared,/PartyPlayerAvatar\?\.draw/,
 'PartyCharacters must delegate to the canonical overhead avatar');
for(const game of ['src/games/ghost-attack/ghost-attack.js','src/games/chickens/chickens.js','src/games/fruit-memory/fruit-memory.js','src/games/shockwave/shockwave.js']){
 const src=fs.readFileSync(game,'utf8');
 const viaShared=game==='src/games/chickens/chickens.js'||game==='src/games/fruit-memory/fruit-memory.js';
 assert.match(src,viaShared?/PartyCharacters\.draw/:/PartyPlayerAvatar\.draw/,
   game+' uses the same overhead avatar directly or through PartyCharacters');
}
const shock=fs.readFileSync('src/games/shockwave/shockwave.js','utf8');
assert.doesNotMatch(shock,/footAnchor:true/,'old side-view foot offset is removed');
assert.match(shock,/ctx\.arc\(p\.x,p\.y,C\.avatarRadius/,
 'displayed full-body blast marker uses exact physics centre');
console.log('TOP-DOWN AVATAR PASS: overhead SVG, four directions, centred foot anchor, theme ghosts, renderer reuse');

function rasterHarness(options={}){
 const surfaces=[],bitmaps=[],closed=[];let attempts=0,livePixels=0,peakPixels=0;
 class LoadedImage {
  constructor(){this.complete=true;this.naturalWidth=64;this.naturalHeight=64;}
  set src(value){
   this._src=value;
   if(value.startsWith('data:image/svg+xml')){
    const svg=decodeURIComponent(value.slice(value.indexOf(',')+1));
    this.naturalWidth=Number(svg.match(/\bwidth="(\d+)"/)?.[1]||64);
    this.naturalHeight=Number(svg.match(/\bheight="(\d+)"/)?.[1]||64);
   }
  }
  get src(){return this._src;}
 }
 class Surface {
  constructor(w=0,h=0){
   attempts++;if(options.fail==='allocation')throw Error('allocation failed');
   this.width=w;this.height=h;this.painted=false;surfaces.push(this);
   if(options.transfer!==false)this.transferToImageBitmap=()=>{
    if(options.fail==='transfer')throw Error('transfer failed');
    assert.equal(this.painted,true,'bitmap contains the successful pixel copy');
    const width=this.width,height=this.height;
    const bitmap={width,height,closed:false,close(){
     assert.equal(this.closed,false,'bitmap closed once');this.closed=true;closed.push(this);livePixels-=width*height;
    }};
    bitmaps.push(bitmap);livePixels+=width*height;peakPixels=Math.max(peakPixels,livePixels);this.painted=false;return bitmap;
   };
  }
  getContext(){
   if(options.fail==='context')return null;
   return {drawImage:()=>{this.painted=true;},
    getImageData:()=>{if(options.fail==='read')throw Error('readback failed');assert.equal(this.painted,true);return {pixels:true};},
    putImageData:()=>{if(options.fail==='write')throw Error('pixel copy failed');this.painted=true;}};
  }
 }
 const sandbox={window:{},Image:LoadedImage};
 if(options.document)sandbox.document={createElement:()=>new Surface()};else sandbox.OffscreenCanvas=Surface;
 vm.runInNewContext(avatarSource,sandbox,{filename:'player-avatar.js'});
 const svg=(id,w=64,h=64)=>({src:'./qa-'+id+'.svg',complete:true,naturalWidth:w,naturalHeight:h});
 return {avatar:sandbox.window.PartyPlayerAvatar,sandbox,svg,surfaces,bitmaps,closed,
  get attempts(){return attempts;},get livePixels(){return livePixels;},get peakPixels(){return peakPixels;}};
}
{
 const h=rasterHarness(),img=h.svg('turning'),mat={a:3,b:0,c:0,d:3},g={getTransform:()=>mat};
 h.avatar.preload([{color:'#ff628c'}]);assert.equal(h.attempts,0,'preloading unused poses never rasterizes them');
 const small=h.avatar.rasterFor(g,img,64,64);
 assert.deepEqual([small.width,small.height],[256,256],'small sprites retain at least 4x authored detail');
 mat.a=mat.d=8;
 const sharp=h.avatar.rasterFor(g,img,64,64);
 assert.deepEqual([sharp.width,sharp.height],[512,512],'higher Host DPR increases backing detail');
 assert.equal(small.closed,true,'lower density bitmap released after upgrade');
 const warm=h.attempts;
 for(const angle of [0,.1,.7,1.2,Math.PI,5.9]){
  Object.assign(mat,{a:8*Math.cos(angle),b:8*Math.sin(angle),c:-8*Math.sin(angle),d:8*Math.cos(angle)});
  assert.equal(h.avatar.rasterFor(g,img,64,64),sharp,'rotation reuses the full-density bitmap');
 }
 Object.assign(mat,{a:1,b:0,c:0,d:1});
 assert.equal(h.avatar.rasterFor(g,img,64,64),sharp,'a lower-density view reuses the sharper entry');
 assert.equal(h.attempts,warm,'steady turns and scale changes allocate nothing');
 img.src='./qa-recolored.svg';const recolored=h.avatar.rasterFor(g,img,64,64);
 assert.notEqual(recolored,sharp);assert.equal(sharp.closed,true,'changed source URL invalidates the old color');
 const tall=h.svg('portrait',64,128);Object.assign(mat,{a:1,b:0,c:0,d:12});
 const narrow=h.avatar.rasterFor(g,tall,64,16);
 assert.deepEqual([narrow.width,narrow.height],[256,512],'destination width and height enter the density calculation separately');
 Object.assign(mat,{a:4,b:0,c:4,d:4});
 const sheared=h.avatar.rasterFor(g,h.svg('shear'),64,64);
 assert.deepEqual([sheared.width,sheared.height],[512,512],'singular scale protects skewed sprites beyond either column norm');
}
{
 const h=rasterHarness(),g={getTransform:()=>({a:1,b:0,c:0,d:1})},images=[];
 for(let i=0;i<128;i++){const img=h.svg('tiny-'+i,1,1);images.push(img);h.avatar.rasterFor(g,img,1,1);}
 const first=h.bitmaps[0],second=h.bitmaps[1];h.avatar.rasterFor(g,images[0],1,1);
 h.avatar.rasterFor(g,h.svg('tiny-128',1,1),1,1);
 assert.equal(first.closed,false,'recently used entries stay cached');assert.equal(second.closed,true,'least recently used entry evicted at 128');
 assert.equal(h.bitmaps.filter(b=>!b.closed).length,128);
 const pixels=rasterHarness();
 for(let i=0;i<9;i++)pixels.avatar.rasterFor(g,pixels.svg('large-'+i,256,256),256,256);
 assert.equal(pixels.livePixels,8*1024*1024);assert.ok(pixels.peakPixels<=8*1024*1024,'retained pixels remain bounded during eviction');
 assert.equal(pixels.closed.length,1,'pixel budget evicts before count budget');
}
for(const failure of ['allocation','context','read','write']){
 const options={fail:failure},h=rasterHarness(options),img=h.svg(failure),g={getTransform:()=>({a:3,b:0,c:0,d:3})};
 assert.equal(h.avatar.rasterFor(g,img,52,52),img,'failed raster keeps original SVG');
 const tried=h.attempts;
 for(let i=0;i<20;i++)assert.equal(h.avatar.rasterFor(g,img,52,52),img);
 assert.equal(h.attempts,tried,'failed source is not retried on every frame');
 if(failure==='write')assert.equal(h.surfaces[0].painted,true,'failed copy never clears the painted source');
 options.fail=null;img.src='./qa-retry-'+failure+'.svg';
 assert.notEqual(h.avatar.rasterFor(g,img,52,52),img,'new source can recover');
}
for(const options of [{fail:'transfer'},{transfer:false,document:true}]){
 const h=rasterHarness(options),img=h.svg('canvas-fallback'),g={getTransform:()=>({a:3,b:0,c:0,d:3})};
 const result=h.avatar.rasterFor(g,img,52,52);
 assert.equal(result,h.surfaces[1],'pixel-only Canvas is the bitmap fallback');assert.equal(result.painted,true);
 assert.equal(h.avatar.rasterFor(g,img,52,52),result);assert.equal(h.attempts,2);
}
{
 const h=rasterHarness(),island=h.svg('island',512,512),mat={a:3,b:0,c:0,d:3},g={getTransform:()=>mat};
 const bitmap=h.avatar.rasterFor(g,island,512,512);
 assert.deepEqual([bitmap.width,bitmap.height],[2048,2048],'512px SVG retains four-times detail at full Host DPR');
 const warm=h.attempts;
 for(const size of [480,360,128,32])assert.equal(h.avatar.rasterFor(g,island,size,size),bitmap,'shrinking art reuses its original sharp pixels');
 assert.equal(h.attempts,warm,'shrinking never allocates another texture');
 mat.a=mat.d=8;
 for(let i=0;i<10;i++)assert.equal(h.avatar.rasterFor(g,island,512,512),island,'higher DPR beyond the pixel budget keeps the original vector');
 assert.equal(h.attempts,warm,'oversized 512px source is not retried or downsampled');
 mat.a=mat.d=3;assert.equal(h.avatar.rasterFor(g,island,512,512),bitmap);
 const overLimit=h.svg('unbounded',513,512);
 assert.equal(h.avatar.rasterFor(g,overLimit,513,512),overLimit,'larger artwork remains SVG');
 assert.equal(h.attempts,warm);
}
{
 const h=rasterHarness(),img=h.svg('oversized',256,256),mat={a:32,b:0,c:0,d:32},g={getTransform:()=>mat};
 for(let i=0;i<20;i++)assert.equal(h.avatar.rasterFor(g,img,256,256),img);
 assert.equal(h.attempts,0,'oversized textures always keep SVG without allocation attempts');
 mat.a=mat.d=1;assert.notEqual(h.avatar.rasterFor(g,img,256,256),img,'a later affordable scale can be cached');
 const count=h.attempts,atlas=h.svg('punch-atlas',1536,112);
 assert.equal(h.avatar.rasterFor(g,atlas,78,91),atlas);assert.equal(h.attempts,count,'large/cropped atlas stays native SVG');
}
console.log('AVATAR RASTER PASS: full DPR, rotation reuse, source invalidation, pixel/count LRU bounds and safe failure fallbacks');

// A genuinely loaded punch atlas retains its original source crop and world
// rectangle; it never enters the small-sprite raster cache.
(async()=>{
 const h=rasterHarness();h.sandbox.fetch=async()=>({ok:true,text:async()=>fs.readFileSync('assets/animations/punch-v2/punch-strip.svg','utf8')});
 await h.avatar.loadPunchAtlas();
 const {ctx,calls}=probe(),actor={...p,attackRemaining:.29,attackFacing:{x:1,y:0}};
 h.avatar.draw(ctx,actor,{label:false});
 const body=calls.find(c=>c[0]==='drawImage');
 assert.deepEqual(body.slice(2),[7*96,0,96,112,-39,-52,78,91],'loaded atlas preserves the nine-argument crop');
 assert.equal(body[1],h.avatar.punchImageFor(p.color));assert.equal(h.attempts,0);
 console.log('PUNCH RASTER ISOLATION PASS: decoded atlas retains its original cropped SVG draw');
})().catch(error=>{console.error(error);process.exitCode=1;});

// Every seat and every legacy costume resolves to the same clean mask, no hats.
for(let id=1;id<=12;id++){
 const player={id:'p'+id,color:'#ff628c',costume:'pharaoh'};
 assert.equal(Avatar.costumeFor(player),'standard');
 assert.equal(Avatar.costumeFor({...player,color:'#ffe86b'}),'standard');
}
assert.equal(Avatar.COSTUMES.length,1);
for(const pose of ['idle','walk','walk2','hold','attack']){
 const sprite=Avatar.svgFor('#3fe4ef',pose,'fox');
 assert.match(sprite,/data-view="top-down"/);
 assert.match(sprite,/data-costume="standard"/);
 assert.doesNotMatch(sprite,/crown|headdress|fox|pharaoh|scout|chicken|hat/i);
 assert.equal(Avatar.imageFor('#3fe4ef',pose,'fox'),Avatar.imageFor('#3fe4ef',pose,'chicken'));
}
assert.notEqual(Avatar.svgFor('#3fe4ef','walk'),Avatar.svgFor('#3fe4ef','walk2'));
const front=Avatar.svgForFront('#ff628c');
assert.match(front,/data-view="front"/);
assert.match(front,/viewBox="0 0 96 96"/,'front portrait keeps its own aspect and projection');
assert.match(front,/fill="#fff"/);
assert.doesNotMatch(front,/crown|ears|hat|headdress/i);
assert.notEqual(front,Avatar.svgFor('#ff628c','idle'));
assert.notEqual(Avatar.svgForFront('#ff628c'),Avatar.svgForFront('#3fe4ef'),
 'every color has its own banner identity');
assert.equal(Avatar.imageForFront('#ff628c'),Avatar.imageForFront('#ff628c'));
assert.match(Art.actorSVG(false,'#ff628c','walk0'),/data-view="top-down"/,
 'legacy human entry point must not resurrect a front-facing actor');
assert.doesNotMatch(Avatar.svgFor('\" onload=\"alert(1)','idle','<script>'),/onload|<script>/);
// Loading without Image still produces a centred, rotated overhead fallback.
const noImages=vm.createContext({window:{}});
vm.runInContext(avatarSource,noImages);
{
 const {ctx,calls}=probe();noImages.window.PartyPlayerAvatar.draw(ctx,p,{label:false});
 assert.ok(calls.some(c=>c[0]==='ellipse'&&c[1]===32&&c[2]===30),'fallback draws the same overhead head');
 assert.ok(!calls.some(c=>c[0]==='drawImage'));
 assert.ok(calls.some(c=>c[0]==='translate'&&c[1]===p.x&&c[2]===p.y));
}
console.log('HATLESS AVATAR PASS: same mask, 12 colored identities, front/top projections and no-image fallback');

// The portrait is a camera projection, not an overhead sprite forced to face up.
{
 const before=JSON.stringify(p),{ctx,calls}=probe();
 Avatar.drawFront(ctx,p,123,246,72);
 assert.ok(!calls.some(c=>c[0]==='rotate'),'front portraits ignore world heading');
 const image=calls.find(c=>c[0]==='drawImage');
 assert.deepEqual(image.slice(2),[87,210,72,72],'portrait stays inside its requested UI box');
 assert.equal(JSON.stringify(p),before,'rendering never mutates gameplay state');
}
for(const dir of [{x:0,y:0},{x:NaN,y:1},{x:1,y:Infinity}]){
 assert.equal(Avatar.heading({dir}),0,'missing/invalid direction has a finite canonical heading');
}
for(let i=0;i<8;i++){
 const angle=i*Math.PI/4,dir={x:Math.sin(angle),y:-Math.cos(angle)};
 const heading=Avatar.heading({dir});
 assert.ok(Math.abs(Math.sin(heading)-Math.sin(angle))<1e-8);
 assert.ok(Math.abs(Math.cos(heading)-Math.cos(angle))<1e-8);
}
// All action poses use the same fixed physics anchor and sprite bounds.
for(const opts of [{time:.1},{time:.4},{holding:true},{attacking:true}]){
 const moving={...p,vx:120,vy:-30},before=JSON.stringify(moving),{ctx,calls}=probe();
 Avatar.draw(ctx,moving,{...opts,label:false});
 const image=calls.find(c=>c[0]==='drawImage');
 assert.deepEqual(image.slice(2),[-26,-26,52,52]);
 assert.equal(JSON.stringify(moving),before);
}
const noFront=probe();noImages.window.PartyPlayerAvatar.drawFront(noFront.ctx,p,70,80,60);
assert.ok(!noFront.calls.some(c=>c[0]==='rotate'),'front fallback also uses the front projection');
assert.ok(!noFront.calls.some(c=>c[0]==='drawImage'));
console.log('PROJECTION CONTRACT PASS: eight headings, separate portrait, stable action bounds and no gameplay mutation');

// Gradient URLs are scoped per color/projection when many SVG portraits share a DOM.
const redIds=[...Avatar.svgForFront('#ff0000').matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
const blueIds=[...Avatar.svgForFront('#0000ff').matchAll(/id="([^"]+)"/g)].map(m=>m[1]);
assert.ok(redIds.length>0&&redIds.every(id=>!blueIds.includes(id)));

/* PUNCH-V2 TIMING: artwork is sampled from combat state, never drives damage. */
{
 const frame=ms=>Avatar.punchFrameFor({attackRemaining:.48-ms/1000});
 for(const [ms,index] of [
  [0,0],[24,0],[25,1],[139,4],[140,5],
  [179,6],[180,7],[209,7],[210,8],[279,9],
  [280,10],[454,14],[455,15],[479,15]
 ])assert.equal(frame(ms),index,'punch atlas frame at '+ms+'ms');
 assert.equal(Avatar.punchFrameFor({attackRemaining:0}),-1,'no frame after attack is canceled');
 assert.equal(Avatar.punchFrameFor({attackRemaining:-.1}),-1);
 assert.equal(Avatar.punchFrameFor(null),-1);
 const locked={dir:{x:0,y:-1},attackFacing:{x:1,y:0}};
 assert.ok(Math.abs(Avatar.punchHeading(locked)-Math.PI/2)<1e-9,'attack direction is locked independently of movement');
 const fixed={x:42,y:43,color:'#36d9e5',dir:{x:0,y:-1},attackFacing:{x:1,y:0},
  attackRemaining:.48-.19,name:'Punch',vx:0,vy:0};
 const {ctx,calls}=probe();
 Avatar.draw(ctx,fixed,{time:.2,label:false});
 assert.ok(calls.find(c=>c[0]==='translate'&&c[1]===42&&c[2]===43),'punch keeps physics origin');
 assert.ok(calls.find(c=>c[0]==='rotate'&&Math.abs(c[1]-Math.PI/2)<1e-9),'punch uses locked heading');
 assert.equal(Avatar.consumePunchDrawn(fixed),true,'legacy line must not double-draw');
 assert.equal(Avatar.consumePunchDrawn(fixed),false,'draw marker may only be consumed once');
 const timing=JSON.parse(fs.readFileSync('assets/animations/punch-v2/timing.json','utf8'));
 assert.equal(timing.durationsMs.total,480);
 assert.equal(timing.frames.length,16);
 assert.deepEqual(timing.viewBox,[-16,-32,96,112]);
 for(let i=0;i<16;i++){
  const item=timing.frames[i],text=fs.readFileSync('assets/animations/punch-v2/'+item.file,'utf8');
  assert.match(text,/viewBox="-16 -32 96 112"/,'each frame retains transparent padding, not hitbox');
  assert.match(text,/data-part="head"/);
  assert.equal(item.endMs,(i===15?480:timing.frames[i+1].startMs));
 }
 console.log('PUNCH-V2 TIMING PASS: sixteen original SVG frames, locked orientation, 480ms, no double VFX');
}

/* Every hand-punching minigame shares the actual colored punch-v2 atlas;
   custom COUNTDOWN DROP combat timing is mapped visually, not rewritten. */
{
 const expected=[[0,0],[24.99,0],[25,1],[140,5],[179,6],
  [180,7],[210,8],[280,10],[455,15],[479.9,15],[480,-1],[-1,-1]];
 for(const [time,frame] of expected)
  assert.equal(Avatar.punchFrameAtMs(time),frame,'shared punch frame at '+time+'ms');
 const local={x:92,y:79,color:'#ffd45b',dir:{x:0,y:-1},name:'COUNTDOWN'};
 const {ctx,calls}=probe();
 Avatar.draw(ctx,local,{punchElapsedMs:190,punchFacing:{x:1,y:0},attacking:true,label:false});
 assert.ok(calls.some(c=>c[0]==='rotate'&&Math.abs(c[1]-Math.PI/2)<1e-9),
  'COUNTDOWN custom punch is anchored to original character and locked heading');
 assert.ok(calls.some(c=>c[0]==='translate'&&c[1]===92&&c[2]===79));
 assert.equal(Avatar.consumePunchDrawn(local),true);
 const code={
  chicken:fs.readFileSync('src/games/chickens/chickens.js','utf8'),
  switch:fs.readFileSync('src/games/color-switch/color-switch.js','utf8'),
  fruit:fs.readFileSync('src/games/fruit-memory/fruit-memory.js','utf8'),
  ghost:fs.readFileSync('src/games/ghost-attack/ghost-attack.js','utf8'),
  countdown:fs.readFileSync('src/games/countdown-drop/countdown-drop.js','utf8'),
  countdownArt:fs.readFileSync('src/games/countdown-drop/countdown-drop-art.js','utf8')
 };
 for(const slug of ['chicken','switch','fruit']){
  assert.match(code[slug],/PartyCharacters\.draw\(/,slug+' draws shared character');
  assert.match(code[slug],/PartyCharacters\.(?:startPunch|punchFriends)\(/,
   slug+' uses shared physical punch');
 }
 assert.match(code.ghost,/PartyPlayerAvatar\.draw\(/);
 assert.match(code.ghost,/PartyCharacters\.punchFriends\(/);
 assert.match(code.countdown,/punchElapsedMs:visualMs,punchFacing:pn\.dir/,
  'custom game calls shared punch-v2 visual sampler');
 assert.match(code.countdown,/wind:\.12,active:\.1,recovery:\.18,cooldown:\.65/,
  'custom faster attack/cooldown unchanged');
 assert.match(code.countdown,/stun:1\.4/,'custom stun unchanged');
 assert.doesNotMatch(code.countdown,/a\.drawFist\(/,
  'old independent fist art must not display over SVG punch');
 assert.doesNotMatch(code.countdownArt,/function drawFist\(/);
 console.log('PUNCH MAP AUDIT PASS: CHICKENS, COLOR SWITCH, FRUIT MEMORY, GHOST ATTACK, COUNTDOWN DROP all share punch-v2 art');
}
