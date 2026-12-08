/* GAME-FRIENDS outfit overlays: one canonical SVG master per projection.
 * Every player-colored costume binds player.color to root SVG color/currentColor.
 * Costumes remain visual-only and never alter hitboxes, movement, or timing. */
(() => {
'use strict';
const IDS=Object.freeze([
 'none','white-rope-wrap','pirate-hat','golden-crown',
 'shades-white-beard','pharaoh-nemes','plumed-turban',
 'viking-helmet','wizard-hat','samurai-kabuto','chef-hat','cowboy-hat','knight-helmet','devil-hat','astronaut-helmet','mining-helmet','jester-hat','paper-bag-mask'
]);
const ASSETS=Object.freeze({
 'white-rope-wrap': {prefix:'hat',color:true,dynamic:true,top:[-26,-26,52,52],front:[-48,-48,96,96]},
 'pirate-hat': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-68,120,116]},
 'golden-crown': {prefix:'hat',color:true,dynamic:true,top:[-26,-26,52,52],front:[-48,-68,96,116]},
 'shades-white-beard': {prefix:'accessory',color:false,top:[-32.5,-39,65,65],front:[-48,-48,96,116]},
 'pharaoh-nemes': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-72,-88,144,144]},
 'plumed-turban': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,78],front:[-60,-112,120,168]},
 /* All other color-bound costumes use this same master-SVG recoloring path. */
 'viking-helmet': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-84,120,132]},
 'wizard-hat': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-138,120,186]},
 'samurai-kabuto': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-110,120,158]},
 'chef-hat': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-132,120,180]},
 'cowboy-hat': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-76,120,124]},
 'knight-helmet': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-116,120,164]},
 'devil-hat': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-100,120,148]},
 'astronaut-helmet': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-68,120,116]},
 'mining-helmet': {prefix:'hat',color:true,dynamic:true,top:[-32.5,-32.5,65,65],front:[-60,-68,120,116]},
 'jester-hat': {prefix:'hat',color:true,dynamic:true,top:[-45.5,-32.5,91,65],front:[-72,-88,144,120]},
 'paper-bag-mask': {prefix:'mask',color:false,top:[-26,-26,52,52],front:[-48,-52,96,104]}
});
const cache=new Map(),fallbackSources=new Map();
const normalize=id=>IDS.includes(id)?id:'none';
const next=id=>IDS[(Math.max(0,IDS.indexOf(normalize(id)))+1)%IDS.length];
// Draw a visible costume not yet worn by another participant in this room.
function randomAvailable(occupied=[],random=Math.random){
 const taken=new Set(occupied);
 const unused=IDS.filter(id=>id!=='none'&&!taken.has(id));
 // There are 17 visible outfits and at most 12 room participants.
 const choices=unused.length?unused:IDS.slice(1);
 const value=Number(random());
 const i=Math.max(0,Math.min(choices.length-1,Math.floor((Number.isFinite(value)?value:0)*choices.length)));
 return choices[i];
}
function randomBot(random=Math.random,occupied=[]){return randomAvailable(occupied,random);}
const safeColor=value=>/^#[0-9a-f]{6}$/i.test(String(value||''))?String(value).slice(1).toLowerCase():'e6194b';
function assetPath(id,view){
 const spec=ASSETS[id],prefix='./assets/cosmetics/'+id+'/';
 return prefix+spec.prefix+'-'+(view==='top'?'top':'front')+'.svg';
}
function imageFor(player,view){
 const id=normalize(player?.cosmetic),spec=ASSETS[id];
 if(!spec||typeof Image==='undefined')return null;
 const color=spec.color?safeColor(player?.color):'fixed';
 const key=id+'/'+view+'/'+color;
 if(cache.has(key))return cache.get(key);
 const img=new Image();img.decoding='async';
  img.onerror=()=>{if(cache.get(key)===img)cache.delete(key);};
  cache.set(key,img);
 const url=assetPath(id,view);
 // Both current and previously saved player colors use the same master SVG.
 // Only currentColor artwork is affected; fixed cloth, metal and shading stay intact.
 if(spec.color&&typeof fetch==='function'){
  const sourceKey=id+'/'+view;
  let source=fallbackSources.get(sourceKey);
  if(!source){
   source=fetch(url,{cache:'force-cache'}).then(r=>{
    if(!r.ok)throw Error('Missing cosmetic SVG '+id);
    return r.text();
   });
   fallbackSources.set(sourceKey,source);
  }
  source.then(svg=>{
   const colored=svg.replace(/(<svg\b[^>]*\bcolor=")#[0-9a-f]{6}(")/i,'$1#'+color+'$2');
   img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(colored);
  }).catch(()=>{
    if(fallbackSources.get(sourceKey)===source)fallbackSources.delete(sourceKey);
    img.src=url;
   });
 }else img.src=url;
 return img;
}
function preload(player){
 imageFor(player,'top');imageFor(player,'front');
}
function preloadCycle(player,view='top'){
 const projection=view==='front'?'front':'top';
 return IDS.slice(1).map(cosmetic=>imageFor({...player,cosmetic},projection)).filter(Boolean);
}
function drawTop(ctx,player){
 const spec=ASSETS[normalize(player?.cosmetic)],img=imageFor(player,'top');
 if(!spec||!img?.complete||!img.naturalWidth)return false;
 const source=window.PartyPlayerAvatar?.rasterFor?.(ctx,img,spec.top[2],spec.top[3])||img;
 ctx.drawImage(source,...spec.top);
 return true;
}
function drawFront(ctx,player,x,y,size=60){
 const spec=ASSETS[normalize(player?.cosmetic)],img=imageFor(player,'front');
 if(!spec||!img?.complete||!img.naturalWidth)return false;
 const scale=size/96,[dx,dy,w,h]=spec.front;
 const source=window.PartyPlayerAvatar?.rasterFor?.(ctx,img,w*scale,h*scale)||img;
 ctx.drawImage(source,x+dx*scale,y+dy*scale,w*scale,h*scale);
 return true;
}
window.PartyCosmetics=Object.freeze({IDS,ASSETS,normalize,next,randomAvailable,randomBot,preload,preloadCycle,drawTop,drawFront,imageFor});
})();
