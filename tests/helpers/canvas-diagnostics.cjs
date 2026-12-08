'use strict';

// Run only after a slow measured frame. These extra draws diagnose native
// Canvas/layout stalls; they never replace the original measurements or gates.
async function canvasDiagnostics(page,viewName){
 try{return await page.evaluate(name=>{
  const restore=[],totals=new Map(),framesMs=[];
  let error=null;
  const dimensions=source=>{
   const width=source?.naturalWidth||source?.videoWidth||source?.width||0,
    height=source?.naturalHeight||source?.videoHeight||source?.height||0;
   return (Number.isFinite(width)?width:0)+'x'+(Number.isFinite(height)?height:0);
  };
  const imageLabel=source=>{
   const type=Object.prototype.toString.call(source).slice(8,-1),src=source?.currentSrc||source?.src;
   const svg=typeof src==='string'&&(src.startsWith('data:image/svg+xml')||/\.svg(?:[?#]|$)/i.test(src));
   return type+(svg?' SVG':'')+' '+dimensions(source);
  };
  function wrap(proto,method,label){
   const descriptor=proto&&Object.getOwnPropertyDescriptor(proto,method);
   if(typeof descriptor?.value!=='function')return;
   const native=descriptor.value;
   Object.defineProperty(proto,method,{...descriptor,value:function(...args){
    const key=label(this,args),start=performance.now();
    try{return native.apply(this,args);}
    finally{
     const elapsed=performance.now()-start,entry=totals.get(key)||{operation:key,calls:0,totalMs:0,maxMs:0};
     entry.calls++;entry.totalMs+=elapsed;entry.maxMs=Math.max(entry.maxMs,elapsed);totals.set(key,entry);
    }
   }});
   restore.push(()=>Object.defineProperty(proto,method,descriptor));
  }
  try{
   const methods=['drawImage','clearRect','fill','stroke','fillText','strokeText','save','restore','getTransform','setTransform'];
   const prototypes=new Set([
    window.CanvasRenderingContext2D?.prototype,
    window.OffscreenCanvasRenderingContext2D?.prototype
   ].filter(Boolean));
   for(const proto of prototypes)for(const method of methods)wrap(proto,method,(ctx,args)=>
    method+' target '+dimensions(ctx.canvas)+(method==='drawImage'?' source '+imageLabel(args[0]):''));
   wrap(window.Element?.prototype,'getBoundingClientRect',element=>
    'getBoundingClientRect '+element.tagName+(element.id?'#'+element.id:''));
   const view=window[name];
   if(typeof view?.drawGame!=='function')throw new Error('Missing diagnostic view');
   for(let i=0;i<3;i++){
    const start=performance.now();
    try{view.drawGame(i/30);}finally{framesMs.push(performance.now()-start);}
   }
  }catch(caught){error=caught?.name||'Error';}
  finally{
   for(const undo of restore.reverse())try{undo();}catch(caught){error=caught?.name||'RestoreError';}
  }
  const rounded=value=>Math.round(value*1000)/1000;
  return {framesMs:framesMs.map(rounded),top:[...totals.values()].sort((a,b)=>b.totalMs-a.totalMs).slice(0,8)
   .map(entry=>({...entry,totalMs:rounded(entry.totalMs),maxMs:rounded(entry.maxMs)})),...(error?{error}:{})};
 },viewName);}catch(error){return {error:error?.name||'DiagnosticError'};}
}

module.exports={canvasDiagnostics};
