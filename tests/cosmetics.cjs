'use strict';
/* Wardrobe regression: real asset paths, color binding, render mounts and
 * one-press-per-change behavior without requiring a browser download. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
(async()=>{
const catalog=JSON.parse(read('assets/cosmetics/wardrobe-assets.json'));
class FakeImage{
 constructor(){this.complete=false;this.naturalWidth=0;}
 set src(value){this._src=value;this.complete=true;this.naturalWidth=64;}
 get src(){return this._src;}
}
const scope=vm.createContext({window:{},Image:FakeImage,Math,console});
vm.runInContext(read('cosmetic-system.js'),scope,{filename:'cosmetic-system.js'});
const C=scope.window.PartyCosmetics;
assert.deepEqual(Array.from(C.IDS),catalog.cycle,'catalog and runtime use the same order');
assert.equal(C.next('paper-bag-mask'),'none','wardrobe cycles back to no outfit');
assert.equal(C.next('none'),'white-rope-wrap');
assert.equal(C.next('bad-value'),'white-rope-wrap','invalid persisted values cannot load paths');
assert.equal(C.randomBot(()=>0),'white-rope-wrap');
assert.equal(C.randomBot(()=>.999999),'paper-bag-mask');
assert.ok(!Array.from({length:100},(_,i)=>C.randomBot(()=>i/100)).includes('none'),
 'every freshly spawned bot receives a random visible outfit');
const initialOutfits=[];
for(let seat=0;seat<12;seat++){
 const costume=C.randomAvailable(initialOutfits,()=>seat/12);
 assert.notEqual(costume,'none','every room seat starts dressed');
 assert.ok(!initialOutfits.includes(costume),'all 12 starting outfits must differ');
 initialOutfits.push(costume);
}
assert.equal(new Set(initialOutfits).size,12);
assert.equal(C.randomBot(()=>0,['white-rope-wrap']),'pirate-hat');
assert.equal(C.randomAvailable(['white-rope-wrap'],()=>0),'pirate-hat');
assert.equal(C.randomAvailable(C.IDS.slice(1),()=>0),'white-rope-wrap');
// Previously saved legacy colors remain valid; all are now recolored from masters.
const colors=[
 'c62222','36d9e5','215a94','d7b000','f53695','f57a00',
 '36d595','000094','009400','b800f5','008484','94004a'
];
const newPlayerColors=[
 'e6194b','3cb44b','4363d8','ffe119','f58231','911eb4',
 '42d4f4','f032e6','bfef45','9a6324','ffffff','222222'
];
// Verify the actual player palette and its non-random, distinguishable seat order.
const runtimeSource=read('src/app/core/runtime.js');
const start=runtimeSource.indexOf('const COLORS = '),end=runtimeSource.indexOf('// The legacy bridge',start);
assert.ok(start>=0&&end>start,'player colors are declared in the modular runtime');
const colorScope=vm.createContext({players:[]});
vm.runInContext(runtimeSource.slice(start,end)+
 '\nthis.palette=COLORS;this.legacy=LEGACY_COLORS;this.pick=pickUnusedColor;',colorScope);
assert.deepEqual(Array.from(colorScope.palette),newPlayerColors.map(x=>'#'+x),
 '12 player colors have the requested order');
for(let seat=0;seat<12;seat++){
 const expected='#'+newPlayerColors[seat];
 assert.equal(colorScope.pick(),expected,'seat '+(seat+1)+' receives correct color');
 colorScope.players.push({color:expected});
}
assert.equal(colorScope.pick(),null,'a 13th player cannot reuse an occupied color');
for(const c of colors)assert.ok(Array.from(colorScope.legacy).includes('#'+c),
 'saved previous player color can migrate: '+c);
const imageCalls=[];
const ctx={drawImage:(image,...args)=>imageCalls.push({src:image.src,args})};
for(const item of catalog.items.filter(x=>x.id!=='none')){
 const data=JSON.parse(read('assets/cosmetics/'+item.id+'/asset.json'));
 assert.equal(data.id,item.id);
 const spec=C.ASSETS[item.id];
 assert.ok(spec,'known runtime overlay for '+item.id);
 for(const [view,projection] of [['front',data.projections.front],['top',data.projections.topDown]]){
  const mainFile='assets/cosmetics/'+item.id+'/'+projection.file;
  assert.ok(fs.existsSync(path.join(__dirname,'..',mainFile)),mainFile);
  const svg=read(mainFile);
  assert.match(svg,/<svg\s/);
  assert.doesNotMatch(svg,/<script\s|<foreignObject\s|\bonload\s*=/i);
  if(spec.dynamic){
   assert.equal(spec.color,true,'player-colored costume uses a master SVG');
   assert.ok(svg.includes('currentColor'),'master SVG uses color-bound details');
   assert.ok(/<svg[^>]*color="#[0-9a-f]{6}"/i.test(svg),'master has a replaceable root color');
   assert.ok(!fs.existsSync(path.join(__dirname,'..','assets/cosmetics',item.id,'colors')),
    'per-color SVG copies are not stored: '+item.id);
   assert.ok(!svg.includes('<script'),'art SVG is inert');
   continue; // Runtime recolors the master before decoding it as an Image.
  }
  assert.equal(spec.color,false,'all color-bound outfits use the master-SVG pipeline');
  const p={cosmetic:item.id,color:'#36d9e5'};
  const before=imageCalls.length;
  if(view==='top')assert.equal(C.drawTop(ctx,p),true);
  else assert.equal(C.drawFront(ctx,p,200,100,96),true);
  assert.equal(imageCalls.length,before+1,'selected outfit rendered');
  const draw=imageCalls.at(-1);
  assert.equal(draw.args.length,4,'overlay uses authored padded viewBox');
  if(view==='front')assert.deepEqual(draw.args,
   [200+spec.front[0],100+spec.front[1],spec.front[2],spec.front[3]]);
  else assert.deepEqual(draw.args,Array.from(spec.top));
  assert.ok(draw.src.endsWith('/'+projection.file),'fixed-color outfit loads its canonical master');
 }
}
assert.equal(C.drawTop(ctx,{cosmetic:'none',color:'#c62222'}),false);
assert.equal(C.drawTop(ctx,{cosmetic:'../../../attack',color:'#c62222'}),false);
{
 const requests=[],draws=[],raster={kind:'pixel-copy'};
 const target={drawImage:(image,...rect)=>draws.push({image,rect})};
 scope.window.PartyPlayerAvatar={rasterFor:(context,image,w,h)=>{
  requests.push({context,image,w,h});return raster;
 }};
 const p={cosmetic:'shades-white-beard',color:'#36d9e5'},spec=C.ASSETS[p.cosmetic];
 const top=C.imageFor(p,'top'),front=C.imageFor(p,'front');
 assert.equal(C.drawTop(target,p),true);
 assert.equal(requests[0].context,target);assert.equal(requests[0].image,top);
 assert.deepEqual([requests[0].w,requests[0].h],Array.from(spec.top).slice(2));
 assert.equal(draws[0].image,raster);assert.deepEqual(draws[0].rect,Array.from(spec.top));
 assert.equal(C.drawFront(target,p,200,100,60),true);
 const scale=60/96;
 assert.equal(requests[1].image,front);
 assert.deepEqual([requests[1].w,requests[1].h],[spec.front[2]*scale,spec.front[3]*scale]);
 assert.equal(draws[1].image,raster);
 assert.deepEqual(draws[1].rect,[200+spec.front[0]*scale,100+spec.front[1]*scale,spec.front[2]*scale,spec.front[3]*scale]);
 assert.equal(C.imageFor(p,'top'),top,'raster drawing does not replace the public SVG image');
 assert.equal(C.imageFor(p,'front'),front);
 delete scope.window.PartyPlayerAvatar;
 C.drawTop(target,p);assert.equal(draws.at(-1).image,top,'standalone cosmetics retain their original SVG fallback');
}
vm.runInContext(read('player-avatar.js'),scope,{filename:'player-avatar.js'});
const calls=[];
const canvas=new Proxy({},{
 get(target,key){
  if(key==='drawImage')return(img,...rect)=>calls.push({src:img.src,rect});
  if(key==='createRadialGradient'||key==='createLinearGradient')return()=>({addColorStop(){}});
  return target[key]??(()=>{});
 },
 set(target,key,value){target[key]=value;return true;}
});
const player={id:'p1',name:'P1',cosmetic:'pirate-hat',color:'#36d9e5',
 x:100,y:200,dir:{x:0,y:-1},vx:0,vy:0};
let masterFetchAttempts=0;
scope.fetch=async url=>{
 masterFetchAttempts++;
 if(masterFetchAttempts===1)throw Error('simulated transient master-SVG fetch failure');
 return {ok:true,text:async()=>read(String(url).replace('./',''))};
};
const firstAttempt=C.imageFor({cosmetic:'pirate-hat',color:'#aa1111'},'front');
await new Promise(resolve=>setImmediate(resolve));
assert.ok(firstAttempt.src?.includes('pirate-hat'),
 'a failed color-master fetch still falls back to its original SVG');
const recoveredAttempt=C.imageFor({cosmetic:'pirate-hat',color:'#bb2222'},'front');
await new Promise(resolve=>setImmediate(resolve));
assert.equal(masterFetchAttempts,2,'a rejected master-SVG promise is evicted and retried for the next color');
assert.ok(recoveredAttempt.src?.startsWith('data:image/svg+xml;charset=utf-8,'),
 'the next color uses a recolored master instead of a permanently failed cache entry');
const cachedAttempt=C.imageFor({cosmetic:'pirate-hat',color:'#bb2222'},'front');
assert.equal(cachedAttempt,recoveredAttempt,'successful image remains cached');
recoveredAttempt.onerror();
const retriedImage=C.imageFor({cosmetic:'pirate-hat',color:'#bb2222'},'front');
assert.notEqual(retriedImage,recoveredAttempt,'a failed Image object is evicted from the per-color cache');
const isColoredMaster=(src,id,color)=>{
 if(!src?.startsWith('data:image/svg+xml;charset=utf-8,'))return false;
 const svg=decodeURIComponent(src.slice('data:image/svg+xml;charset=utf-8,'.length));
 return svg.includes('data-cosmetic="'+id+'"')&&
  svg.includes('color="#'+color+'"')&&svg.includes('currentColor');
};
const warmTop=C.preloadCycle(player,'top');
assert.equal(warmTop.length,C.IDS.length-1,'WARDROBE warms every wearable top-down image');
assert.ok(warmTop.every(img=>img instanceof FakeImage),
 'every top-down hat starts loading as soon as WARDROBE becomes available');
const warmFront=C.preloadCycle(player,'front');
await new Promise(resolve=>setImmediate(resolve));
assert.equal(warmFront.length,C.IDS.length-1,'optional front projection preloads the same outfit cycle');
scope.window.PartyPlayerAvatar.draw(canvas,player,{label:false});
assert.ok(calls.some(c=>isColoredMaster(c.src,'pirate-hat','36d9e5')),
 'overhead renderer composites the recolored master after the body');
calls.length=0;
scope.window.PartyPlayerAvatar.drawFront(canvas,player,120,90,60);
assert.ok(calls.some(c=>isColoredMaster(c.src,'pirate-hat','36d9e5')),
 'BOARD/lobby portrait renderer composites the same recolored master');
// The first portrait frame can render before the base SVG decodes.
// The fallback's local transform must not affect the accessory anchor.
const portraitImage=scope.window.PartyPlayerAvatar.imageForFront(player.color);
const wasReady=portraitImage.naturalWidth;portraitImage.naturalWidth=0;
let transformDepth=0,accessoryDepth=-1;
const saved=[];
const fallbackCanvas=new Proxy({}, {
 get(target,key){
  if(key==='save')return()=>saved.push(transformDepth);
  if(key==='restore')return()=>{transformDepth=saved.pop();};
  if(key==='translate'||key==='scale'||key==='rotate')return()=>{transformDepth++;};
  if(key==='drawImage')return image=>{
   if(isColoredMaster(image.src,'pirate-hat','36d9e5'))accessoryDepth=transformDepth;
  };
  if(key==='createRadialGradient'||key==='createLinearGradient')return()=>({addColorStop(){}});
  return target[key]??(()=>{});
 },set(target,key,value){target[key]=value;return true;}
});
scope.window.PartyPlayerAvatar.drawFront(fallbackCanvas,player,120,90,60);
assert.equal(accessoryDepth,0,'portrait fallback restores local transform before outfit overlay');
assert.equal(saved.length,0,'portrait fallback keeps canvas save/restore balanced');
portraitImage.naturalWidth=wasReady;
// The results medal clips only the body, and the actual wardrobe SVG is
// positioned above the circular border without changing the 1–12-card grid.
const resultSource=read('src/app/rounds/results.js');
const resultStart=resultSource.indexOf('function resultHatProjection(');
const resultEnd=resultSource.indexOf('function layoutFinalResults(',resultStart);
assert.ok(resultStart>=0&&resultEnd>resultStart,'results include hat projection and mount');
const fakeElement=()=>({dataset:{},style:{},children:[],setAttribute(){},
 replaceChildren(...items){this.children=items;},append(item){this.children.push(item);}});
const medalScope=vm.createContext({window:scope.window,
 document:{createElement:()=>fakeElement()}});
vm.runInContext(resultSource.slice(resultStart,resultEnd)+
 '\nthis.render=renderResultAvatar;this.projection=resultHatProjection;',medalScope);
const medal=fakeElement();
medalScope.render(player,medal);
assert.equal(medal.children.length,2,'dressed results portraits have face and hat layers');
assert.equal(medal.children[0].className,'result-avatar-face');
assert.match(medal.children[0].innerHTML,/<svg/,'canonical face is inside the ring');
assert.equal(medal.children[1].className,'result-avatar-hat');
assert.ok(isColoredMaster(medal.children[1].src,'pirate-hat','36d9e5'),
 'the results medal uses the same recolored master as the game');
assert.ok(parseFloat(medal.children[1].style.top)<0,
 'pirate hat crosses the circular frame');
const wrapMedal=fakeElement();
medalScope.render({...player,cosmetic:'white-rope-wrap'},wrapMedal);
assert.ok(parseFloat(wrapMedal.children[1].style.top)<0,
 'close-fitting hats also protrude above the frame');
const tall=medalScope.projection(C.ASSETS['wizard-hat'].front);
assert.ok(parseFloat(tall.top)<0&&parseFloat(tall.top)>=-35,
 'tall hats remain visible without flooding neighboring rows');
const bareMedal=fakeElement();
medalScope.render({...player,cosmetic:'none'},bareMedal);
assert.equal(bareMedal.children.length,1,'bare players have no costume overlay');
const medalCss=read('style.css');
assert.match(medalCss,/#game #resultList>\.result-player\{overflow:visible!important\}/,
 'the ranking row does not crop protruding hats');
assert.match(medalCss,/\.result-avatar-face\{[\s\S]*?overflow:hidden!important/,
 'only the face is clipped inside the circular medal');
assert.match(medalCss,/\.result-avatar-hat\{[\s\S]*?position:absolute/,
 'hat overlays do not modify the ranking layout');
const host=read('app.js'),plaza=read('src/lobby/party-plaza.js'),main=read('src/app/main.js');
assert.match(host,/p\.cosmetic=cosmetics\.next\(p\.cosmetic\)/);
assert.match(host,/randomAvailable\?\.\(players\.map\(p=>p\.cosmetic\)\)/,
 'bot and human seats share unique random costume allocation');
assert.match(host,/const reservedCosmetics=new Set/,
 'restore preserves saved visible outfits before migrating older seats');
assert.match(host,/claimedCosmetics\.add\(cosmetic\)/,
 'restoring a room repairs duplicate and bare outfits');
assert.match(host,/bp\.cosmetic=window\.PartyCosmetics/);
assert.match(plaza,/function pressB\(p\)/);
assert.match(plaza,/callbacks\.changeCosmetic\?\.\(p\)/);
assert.match(plaza,/callbacks\.preloadWardrobe\?\.\(p\)/);
assert.doesNotMatch(plaza,/plazaBPressed|if\(b&&/,
 'WARDROBE B is not sampled by the animation loop');
const roomSource=read('src/app/host/room.js');
assert.match(roomSource,/const wardrobeBPressed=!p\.input\.alt&&msg\.keys\?\.alt===true/);
assert.match(roomSource,/if\(wardrobeBPressed&&!round&&!gameSelection&&currentView==='hostLobby'\)[\s\S]*?PartyPlaza\?\.pressB/);
const plazaSandbox=vm.createContext({
 window:{addEventListener(){}},
 document:{addEventListener(){},getElementById(){return null;}},
 console,Math
});
vm.runInContext(plaza,plazaSandbox,{filename:'src/lobby/party-plaza.js'});
let wardrobeChanges=0,colorChanges=0,cancels=0;
plazaSandbox.window.PartyPlaza.configure({
 changeCosmetic(){wardrobeChanges++;return true;},
 changeColor(){colorChanges++;return true;},
 cancel(){cancels++;}
});
const wardrobePlayer={id:'wardrobe',isBot:false,conn:{open:true},plazaX:151,plazaY:190};
plazaSandbox.window.PartyPlaza.sync([wardrobePlayer]);
assert.equal(plazaSandbox.window.PartyPlaza.pressB(wardrobePlayer),true);
assert.equal(wardrobeChanges,1,'one physical B press applies exactly one outfit step');
const studioPlayer={id:'studio',isBot:false,conn:{open:true},plazaX:144,plazaY:437};
plazaSandbox.window.PartyPlaza.sync([studioPlayer]);
assert.equal(plazaSandbox.window.PartyPlaza.pressB(studioPlayer),true);
assert.equal(colorChanges,1,'B keeps its existing Color Studio action');
const lobbyPlayer={id:'lobby',isBot:false,conn:{open:true},plazaX:480,plazaY:327};
plazaSandbox.window.PartyPlaza.sync([lobbyPlayer]);
assert.equal(plazaSandbox.window.PartyPlaza.pressB(lobbyPlayer),true);
assert.equal(cancels,1,'B outside a station keeps its cancel action');
assert.equal(plazaSandbox.window.PartyPlaza.pressB({...wardrobePlayer,conn:{open:false}}),false,
 'a disconnected or stale player cannot trigger a wardrobe change');
assert.match(main,/preloadWardrobe\(p\)[\s\S]*preloadCycle/);
// Color-bound costumes use one master per view; player colors are decoded on demand.
// Exercise all 15 x 2 x 12 legacy/current-color combinations.

(async()=>{
 await new Promise(resolve=>setImmediate(resolve));
 assert.ok(warmTop.every(img=>img.complete&&img.naturalWidth>0),
  'top-down hat images are ready after their async SVG fetches resolve');
 assert.ok(warmFront.every(img=>img.complete&&img.naturalWidth>0),
  'front hat images are ready after their async SVG fetches resolve');
 const loaded=[];
 for(const item of catalog.items){
  const spec=C.ASSETS[item.id];
  if(!spec?.dynamic)continue;
  for(const view of ['top','front']){
   for(const color of colors){
    const im=C.imageFor({cosmetic:item.id,color:'#'+color},view);
    assert.ok(im,'new hat image is created');
    loaded.push({id:item.id,view,color,im});
   }
  }
 }
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(loaded.length,360,'exactly 15 colored costumes x 2 views x 12 legacy colors');
 for(const item of loaded){
  const uri=item.im.src;
  assert.ok(uri?.startsWith('data:image/svg+xml;charset=utf-8,'),
   'dynamic hat must decode recolored data URI: '+item.id+'/'+item.view+'/'+item.color);
  const svg=decodeURIComponent(uri.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.ok(svg.includes('color="#'+item.color+'"'),'root color must match wearer');
  assert.ok(svg.includes('currentColor'),'tint is restricted to color-bound paths');
 }
 const recolored=[];
 for(const item of catalog.items){
  const spec=C.ASSETS[item.id];
  if(!spec?.color)continue;
  for(const view of ['top','front'])for(const color of newPlayerColors){
   const im=C.imageFor({cosmetic:item.id,color:'#'+color},view);
   assert.ok(im,'new color loads on '+item.id+'/'+view);
   recolored.push({id:item.id,view,color,im});
  }
 }
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(recolored.length,360,'15 colored costumes x 2 views x 12 new player colors');
 for(const entry of recolored){
  const src=entry.im.src;
  assert.ok(src?.startsWith('data:image/svg+xml;charset=utf-8,'),
   'do not request missing static variants for '+entry.id+'/'+entry.view+'/'+entry.color);
  const svg=decodeURIComponent(src.slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.ok(svg.includes('color="#'+entry.color+'"'),'new color is correct for '+entry.id);
  assert.ok(svg.includes('currentColor'),'currentColor remains bound for '+entry.id);
 }
 console.log('COSMETICS PASS: 12 player colors, legacy migration, one master per projection, 360 legacy-color and 360 current-color renders');
})().catch(error=>{console.error(error);process.exitCode=1;});
})().catch(error=>{console.error(error);process.exitCode=1;});
