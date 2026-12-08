'use strict';

// Playwright treats a Promise returned by waitForFunction as truthy before it
// resolves. Keep this predicate synchronous and poll explicit decode states.
function svgAssetsReady(viewName){
 const view=window[viewName];
 if(!view||!Array.isArray(view.players)||!Array.isArray(window.__svgImages))
  throw Error('Missing SVG readiness fixture '+viewName);
 const costumes=view.players.flatMap(player=>['top','front']
  .map(projection=>window.PartyCosmetics.imageFor(player,projection))).filter(Boolean);
 const states=window.__qaSvgDecodeStates||(window.__qaSvgDecodeStates=new WeakMap());
 // A failed external SVG can be evicted from the costume cache before the next
 // poll. Retain known SVG URLs and every previously observed costume image.
 const images=[...new Set([...window.__svgImages.filter(image=>
  image.src.startsWith('data:image/svg+xml')||/\.svg(?:[?#]|$)/i.test(image.src)||states.has(image)),...costumes])];
 let ready=true;
 for(const image of images){
  let state=states.get(image);
  if(!state||state.src!==image.src){
   state={src:image.src,decoded:false,error:null};states.set(image,state);
   if(image.src){
    const pending=state;
    Promise.resolve(image.decode()).then(()=>{pending.decoded=true;},error=>{
     pending.error=String(error?.message||error||'Image decode failed');
    });
   }
  }
  if(!image.src){ready=false;continue;}
  if(state.error)throw Error('SVG decode failed: '+state.error);
  if(!state.decoded||!image.complete||!image.naturalWidth)ready=false;
 }
 return ready;
}

async function waitForSvgAssets(page,viewName){
 const result=await page.waitForFunction(svgAssetsReady,viewName,{polling:50,timeout:5000});
 try{
  if(await result.jsonValue()!==true)throw Error('SVG readiness must resolve to true');
 }finally{await result.dispose();}
}

module.exports={svgAssetsReady,waitForSvgAssets};
