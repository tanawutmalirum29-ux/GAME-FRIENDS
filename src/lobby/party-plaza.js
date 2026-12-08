/* PARTY PLAZA: independent lobby simulation and renderer; no minigame rules. */
(() => {
'use strict';
const WORLD={width:960,height:540},R=15,SPEED=112;
const FALLBACK={
 world:WORLD,walkableBounds:{type:'rect',x:20,y:42,width:920,height:480},
 zones:[
  {id:'wardrobe',label:'WARDROBE',center:{x:151,y:190},interactionRadiusPx:49,priority:60},
  {id:'game_arcade',label:'GAME ARCADE',center:{x:480,y:181},interactionRadiusPx:53,priority:70},
  {id:'board_portal',label:'BOARD PARTY',center:{x:809,y:187},interactionRadiusPx:52,priority:65},
  {id:'main_plaza',label:'MAIN PLAZA',center:{x:480,y:327},interactionRadiusPx:0,priority:0},
  {id:'color_studio',label:'COLOR STUDIO',center:{x:144,y:437},interactionRadiusPx:49,priority:45}
 ],
 obstacles:[
  {id:'wardrobe-building',type:'rect',x:68,y:52,width:167,height:100},
  {id:'arcade-building',type:'rect',x:367,y:38,width:226,height:100},
  {id:'board-portal',type:'rect',x:742,y:47,width:143,height:104},
  {id:'color-studio-shop',type:'rect',x:69,y:342,width:150,height:53},
  {id:'room-booth',type:'rect',x:762,y:372,width:111,height:41},
  {id:'play-prop-a',type:'circle',cx:110,cy:405,r:13},
  {id:'play-prop-b',type:'circle',cx:189,cy:410,r:13},
  {id:'neon-pool',type:'circle',cx:62,cy:300,r:34},
  ...[[318,214],[642,214],[314,330],[646,330],[398,502],[562,502]].map(([cx,cy],i)=>({id:'lamp-'+i,type:'circle',cx,cy,r:5})),
  ...[[732,160],[898,166],[716,60]].map(([cx,cy],i)=>({id:'light-tower-'+i,type:'circle',cx,cy,r:8})),
  ...[[30,28],[300,24],[336,34],[640,26],[690,36],[930,34],[934,150],[938,300],[936,372],[934,486],[26,110],[24,232],[26,498],[214,522],[334,524],[630,524],[760,522],[880,520],[922,236],[236,200]].map(([cx,cy],i)=>({id:'edge-prop-'+i,type:'circle',cx,cy,r:10}))
 ],
 spawnPoints:Array.from({length:12},(_,i)=>({slot:i+1,x:Math.round(480+85*Math.cos(-Math.PI/2+i*Math.PI/6)),y:Math.round(327+85*Math.sin(-Math.PI/2+i*Math.PI/6))}))
};
let layout=FALLBACK,canvas=null,ctx=null,image=null,active=false,callbacks={},clock=0,loaded=false,loading=null,playerCache=[],debug=false;
let sceneAttempts=0,sceneRetryTimer=null;
let sceneRaster=null;
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function initialize(){
 if(canvas)return;
 canvas=$('plazaCanvas');if(!canvas)return;
 ctx=canvas.getContext('2d',{alpha:false});
 if(!ctx)return;
 const dpr=Math.max(window.devicePixelRatio||1,1);
 canvas.width=Math.round(WORLD.width*dpr);canvas.height=Math.round(WORLD.height*dpr);
 canvas.style.aspectRatio='16 / 9';
 $('hostLobby')?.classList.add('plaza-loaded');
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(positionCenterQr);
  observer.observe(canvas);
 }
 window.addEventListener('resize',positionCenterQr);
 window.addEventListener('orientationchange',positionCenterQr);
 positionCenterQr();
 void loadScene();
}
// The lobby is ready ONLY after the authored SVG has decoded into the canvas.
// Zone JSON failure may use the existing fallback geometry; art failure may not
// expose the diagnostic grid or radius circles as a visible temporary map.
function loadScene(){
 if(loaded||loading)return loading||Promise.resolve();
 const zoneLoad=fetch('./src/lobby/lobby-zones.json',{cache:'force-cache'}).then(r=>{
  if(!r.ok)throw Error('Party Plaza layout '+r.status);
  return r.json();
 }).then(data=>{
  if(data?.world?.width===960&&data?.world?.height===540&&
     Array.isArray(data.obstacles)&&Array.isArray(data.zones)&&Array.isArray(data.spawnPoints))layout=data;
 }).catch(error=>console.warn('Party Plaza using bundled collision geometry',error));
 loading=Promise.all([zoneLoad,loadArt()]).then(()=>{
  if(!image||!image.naturalWidth)throw Error('Party Plaza scene did not decode');
  loaded=true;sceneAttempts=0;
  // A round may already have replaced the lobby while its SVG was decoding.
  // Defer that hidden scene's raster work until the lobby is shown again.
  if(active)paint(); // Paint the finished map BEFORE removing the transition curtain.
  callbacks.ready?.();
 }).catch(error=>{
  loaded=false;image=null;
  console.warn('Party Plaza SVG load failed',error);
  window.PartyPlazaArt?.reset?.();
  if(!active)return;
  sceneAttempts++;
  if(sceneAttempts<=2){
   callbacks.progress?.('กำลังลองโหลดฉากอีกครั้ง ('+sceneAttempts+'/2)...');
   sceneRetryTimer=setTimeout(()=>{sceneRetryTimer=null;void loadScene();},900*sceneAttempts);
  }else callbacks.error?.(error);
 }).finally(()=>{loading=null;});
 return loading;
}
async function loadArt(){
 const uri=await window.PartyPlazaArt?.sceneUrl?.();
 if(!uri)throw Error('Party Plaza scene URL unavailable');
 const next=new Image();next.decoding='async';
 await new Promise((resolve,reject)=>{next.onload=resolve;next.onerror=()=>reject(Error('Party Plaza SVG image load failed'));next.src=uri;});
 if(typeof next.decode==='function')try{await next.decode();}
 catch(error){if(!next.naturalWidth)throw error;} // WebKit may reject decode after onload.
 image=next;
}
// Match the QR button to the original READY disc in 960×540 world space.
// The canvas uses object-fit:contain, including on virtually rotated phones.
function positionCenterQr(){
 const button=$('plazaCenterQrBtn');if(!button||!canvas)return;
 const w=canvas.clientWidth,h=canvas.clientHeight;
 if(w<=0||h<=0)return;
 const scale=Math.min(w/WORLD.width,h/WORLD.height);
 // Keep the hit target exactly around the visible QR square; do not cover
 // the surrounding central Plaza artwork with an oversized circular button.
 const left=(w-WORLD.width*scale)/2+480*scale;
 const top=(h-WORLD.height*scale)/2+330*scale;
 // Preserve the exact old QR face size: 65% of the previous button's
 // content box after its 9px padding and 4px border on each side.
 const size=.65*(264*scale-26);
 Object.assign(button.style,{
  left:left+'px',top:top+'px',width:size+'px',height:size+'px',
  fontSize:Math.max(10,13*scale)+'px'
 });
}
function retry(){
 if(sceneRetryTimer!==null){clearTimeout(sceneRetryTimer);sceneRetryTimer=null;}
 if(loaded){callbacks.ready?.();return Promise.resolve();}
 sceneAttempts=0;callbacks.progress?.('กำลังโหลดภาพล็อบบี้ใหม่...');
 return loadScene();
}
// Render the compressed SVG only while a live host lobby is visible.
 // Preloading it on every game/controller entry caused WebKit to report
 // blocked blob loads if an unrelated host test immediately reloaded.
 function configure(hooks){callbacks=hooks||{};if(active)initialize();}
function setActive(value){
 active=!!value;
 if(!active){
  hostKeys.clear();
  for(const p of playerCache){p.plazaBActionConn=null;p.plazaBAction=null;}
 }
 if(active){
  initialize();
  positionCenterQr();
  if(loaded)paint();
  else if(!loading&&sceneRetryTimer===null)void loadScene();
 }else if(sceneRetryTimer!==null){clearTimeout(sceneRetryTimer);sceneRetryTimer=null;}
}
function getSpawn(slot){return layout.spawnPoints[(slot%layout.spawnPoints.length+layout.spawnPoints.length)%layout.spawnPoints.length]||{x:480,y:327};}
function isFree(x,y,exclude){
 const b=layout.walkableBounds;
 if(x<R+b.x||x>b.x+b.width-R||y<R+b.y||y>b.y+b.height-R)return false;
 if(layout.obstacles.some(o=>overlap(x,y,o)))return false;
 if(exclude&&playerCache.some(p=>p!==exclude&&Number.isFinite(p.plazaX)&&Math.hypot(x-p.plazaX,y-p.plazaY)<R*2+.4))return false;
 return true;
}
function nearEdge(x,y,ax,ay,bx,by){
 const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy,t=len?clamp(((x-ax)*dx+(y-ay)*dy)/len,0,1):0;
 return Math.hypot(x-(ax+t*dx),y-(ay+t*dy));
}
function inPoly(x,y,pts){
 let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){
  const a=pts[i],b=pts[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }
 return inside;
}
function overlap(x,y,o){
 if(o.type==='rect'){
  const nx=clamp(x,o.x,o.x+o.width),ny=clamp(y,o.y,o.y+o.height);
  return Math.hypot(x-nx,y-ny)<R || (x>=o.x&&x<=o.x+o.width&&y>=o.y&&y<=o.y+o.height);
 }
 if(o.type==='circle')return Math.hypot(x-o.cx,y-o.cy)<R+o.r;
 if(o.type==='polygon'&&Array.isArray(o.points)){
  if(inPoly(x,y,o.points))return true;
  return o.points.some((p,i)=>{
   const q=o.points[(i+1)%o.points.length];
   return nearEdge(x,y,p[0],p[1],q[0],q[1])<R;
  });
 }
 return false;
}
function sync(players){
 playerCache=players||[];
 for(let i=0;i<playerCache.length;i++){
  const p=playerCache[i];
  if(Number.isFinite(p.plazaX)&&Number.isFinite(p.plazaY))continue;
  const occupied=new Set(playerCache.filter(q=>Number.isInteger(q.plazaSlot)).map(q=>q.plazaSlot));
  let slot=i;while(occupied.has(slot)&&slot<12)slot++;
  if(slot>=12)slot=[...Array(12).keys()].find(s=>!occupied.has(s))??i%12;
  const spot=getSpawn(slot);
  p.plazaSlot=slot;p.plazaX=spot.x;p.plazaY=spot.y;p.plazaVX=0;p.plazaVY=0;p.plazaHeading={x:0,y:-1};
  p.plazaAPressed=false;p.plazaWalkClock=0;
 }
}
function zoneAt(p){
 if(!p||!Number.isFinite(p.plazaX))return null;
 return layout.zones.filter(z=>z.interactionRadiusPx>0&&Math.hypot(p.plazaX-z.center.x,p.plazaY-z.center.y)<=z.interactionRadiusPx).sort((a,b)=>b.priority-a.priority||Math.hypot(p.plazaX-a.center.x,p.plazaY-a.center.y)-Math.hypot(p.plazaX-b.center.x,p.plazaY-b.center.y))[0]||null;
}
function inZone(p,id){return zoneAt(p)?.id===id;}
function pressB(p){
 if(!playerCache.includes(p)||p.isBot||!p.conn?.open)return false;
 const zone=zoneAt(p);
 if(zone?.id==='wardrobe')return callbacks.changeCosmetic?.(p)===true;
 if(zone?.id==='color_studio')return callbacks.changeColor?.(p)===true;
 callbacks.cancel?.(p);return true;
}
const hostKeys=new Set();
const walkKeys=new Set(['ArrowUp','KeyW','ArrowDown','KeyS','ArrowLeft','KeyA','ArrowRight','KeyD']);
function keyEvent(e,pressed){
 // A key can be released after focus has moved into a menu.
 if(!pressed){hostKeys.delete(e.code);return;}
 if(!active||e.target?.matches?.('input,textarea,select,button,[contenteditable]'))return;
 if(walkKeys.has(e.code)){e.preventDefault();hostKeys.add(e.code);}
 if(e.code==='Space'){
  // Keyboard A belongs to the first bot only; never impersonate a phone player.
  const p=playerCache.find(q=>q.isBot);
  if(p){
   e.preventDefault();
   if(!hostKeys.has('Space')&&!e.repeat){
    hostKeys.add('Space');callbacks.interact?.(p,zoneAt(p));
   }
  }
 }
}
document.addEventListener('keydown',e=>keyEvent(e,true));
document.addEventListener('keyup',e=>keyEvent(e,false));
window.addEventListener('blur',()=>hostKeys.clear());
function move(p,dx,dy,dt){
 const speed=Math.hypot(dx,dy);
 if(speed>.02){dx/=Math.max(1,speed);dy/=Math.max(1,speed);}else{dx=0;dy=0;}
 p.plazaVX=dx*SPEED;p.plazaVY=dy*SPEED;
 if(dx||dy){p.plazaHeading={x:dx,y:dy};p.plazaWalkClock+=dt;}
 const steps=Math.max(1,Math.ceil(SPEED*dt/7));
 for(let i=0;i<steps;i++){
  const nx=p.plazaX+p.plazaVX*dt/steps,ny=p.plazaY+p.plazaVY*dt/steps;
  if(isFree(nx,p.plazaY))p.plazaX=nx;
  if(isFree(p.plazaX,ny))p.plazaY=ny;
 }
}
function botInput(p){
 const last=p.plazaBotPlan;
 if(last&&clock<last.until)return last;
 const plan={x:0,y:0,until:clock+.35+Math.random()*.9};
 if(!last||(!last.x&&!last.y)){
  const facing=p.plazaHeading||{x:0,y:-1};
  const angle=Math.atan2(facing.y,facing.x)+(Math.random()-.5)*Math.PI*(last?1:2);
  const side=Math.random()<.5?1:-1;
  // Pick an open direction once per stroll. Check nearby props and people
  // with the same collision radius used by walking.
  for(const turn of [0,1,-1,2,-2,3,-3,4]){
   const a=angle+side*turn*Math.PI/4,dx=Math.cos(a),dy=Math.sin(a);
   if(!isFree(p.plazaX+dx*R*1.5,p.plazaY+dy*R*1.5,p)||
      !isFree(p.plazaX+dx*R*3,p.plazaY+dy*R*3,p))continue;
   const pace=.38+Math.random()*.28;
   plan.x=dx*pace;plan.y=dy*pace;plan.until=clock+1+Math.random()*1.8;
   break;
  }
 }
 p.plazaBotPlan=plan;
 return plan;
}
function tick(dt,players){
 if(!active||!canvas||!ctx)return;
 clock+=dt;sync(players);
 const p0=playerCache.find(p=>p.isBot);
 const hostAxisX=Number(hostKeys.has('ArrowRight')||hostKeys.has('KeyD'))-Number(hostKeys.has('ArrowLeft')||hostKeys.has('KeyA'));
 const hostAxisY=Number(hostKeys.has('ArrowDown')||hostKeys.has('KeyS'))-Number(hostKeys.has('ArrowUp')||hostKeys.has('KeyW'));
 for(let i=0;i<playerCache.length;i++){
  const p=playerCache[i];let vx=0,vy=0;
  const hostSteering=p===p0&&(hostAxisX||hostAxisY);
  if(hostSteering){vx=hostAxisX;vy=hostAxisY;}
  else if(p.isBot){const b=botInput(p);vx=b.x;vy=b.y;}
  else if(p.conn?.open){
   const k=p.input||{};
   vx=Number.isFinite(k.axisX)?k.axisX:Number(!!k.right)-Number(!!k.left);
   vy=Number.isFinite(k.axisY)?k.axisY:Number(!!k.down)-Number(!!k.jump);
  }
  const oldX=p.plazaX,oldY=p.plazaY;
  move(p,vx,vy,dt);
  if(p.isBot&&!hostSteering&&(vx||vy)&&
     Math.hypot(p.plazaX-oldX,p.plazaY-oldY)<SPEED*dt*Math.hypot(vx,vy)*.25)
   p.plazaBotPlan.until=clock;
  // A remains frame-polled. B is dispatched directly by the Host when its
  // authenticated input packet changes from released to pressed, so a quick
  // tap cannot disappear between two animation frames.
  if(!p.isBot&&p.conn?.open){
   const a=!!p.input.action;
   if(a&&!p.plazaAPressed)callbacks.interact?.(p,zoneAt(p));
   p.plazaAPressed=a;
  }
 }
 for(let iter=0;iter<3;iter++)for(let i=0;i<playerCache.length;i++)for(let j=i+1;j<playerCache.length;j++){
  const a=playerCache[i],b=playerCache[j],dx=b.plazaX-a.plazaX,dy=b.plazaY-a.plazaY,d=Math.hypot(dx,dy);
  if(d>=R*2||!Number.isFinite(d))continue;
  const ux=d>0?dx/d:1,uy=d>0?dy/d:0,shift=(R*2-d)*.5;
  const ax=a.plazaX-ux*shift,ay=a.plazaY-uy*shift,bx=b.plazaX+ux*shift,by=b.plazaY+uy*shift;
  if(isFree(ax,ay)) {a.plazaX=ax;a.plazaY=ay;}
  if(isFree(bx,by)) {b.plazaX=bx;b.plazaY=by;}
 }
 // Only send a controller hint when this player's actual zone/availability
 // changes, including reconnects. No per-frame network spam or spoofable inputs.
 for(const p of playerCache){
  if(p.isBot||!p.conn?.open)continue;
  const action=callbacks.zoneBAction?.(p,zoneAt(p))||null;
  if(p.plazaBActionConn===p.conn&&p.plazaBAction===action)continue;
  p.plazaBActionConn=p.conn;p.plazaBAction=action;
  if(action==='wardrobe')callbacks.preloadWardrobe?.(p);
  callbacks.notifyZoneB?.(p,action);
 }
 paint();
}
function backgroundFallback(c){
 c.fillStyle='#10132c';c.fillRect(0,0,960,540);
 c.strokeStyle='#293d75';c.lineWidth=1;for(let x=0;x<960;x+=24){c.beginPath();c.moveTo(x,0);c.lineTo(x,540);c.stroke();}
 for(let y=0;y<540;y+=24){c.beginPath();c.moveTo(0,y);c.lineTo(960,y);c.stroke();}
 for(const z of layout.zones){
  if(!z.interactionRadiusPx)continue;
  c.beginPath();c.arc(z.center.x,z.center.y,z.interactionRadiusPx,0,Math.PI*2);
  c.fillStyle='#2c1d5280';c.fill();c.strokeStyle='#68dffa';c.lineWidth=3;c.stroke();
  c.fillStyle='#f0d6ff';c.font='bold 14px sans-serif';c.textAlign='center';c.fillText(z.label,z.center.x,z.center.y);
 }
}
function paintColorStudio(c){
 const zone=layout.zones.find(z=>z.id==='color_studio');
 if(!zone)return;
 const {x,y}=zone.center,colors=callbacks.colorPalette?.()||[];
 c.save();
 // An actual storefront with a forecourt, not an empty UI rectangle.
 // All geometry is 960x540 vector art; collision wall is in lobby-zones.json.
 c.fillStyle='#08172f9e';c.fillRect(x-83,y-89,166,65);
 c.beginPath();
 c.moveTo(x-43,y-48);c.lineTo(x+43,y-48);
 c.lineTo(x+93,y+43);c.lineTo(x-93,y+43);c.closePath();
 c.fillStyle='#244568';c.fill();
 c.strokeStyle='#6bbcca';c.lineWidth=3;c.stroke();
 c.beginPath();
 c.moveTo(x-32,y-37);c.lineTo(x+32,y-37);
 c.lineTo(x+71,y+34);c.lineTo(x-71,y+34);c.closePath();
 c.fillStyle='#2e6174';c.fill();
 // Light up the interaction area where a player can actually stand.
 c.beginPath();c.arc(x,y,zone.interactionRadiusPx,0,Math.PI*2);
 c.strokeStyle='#7ce9e9a8';c.lineWidth=2;c.stroke();
 c.beginPath();c.arc(x,y,zone.interactionRadiusPx-8,0,Math.PI*2);
 c.strokeStyle='#bdeff255';c.lineWidth=1;c.stroke();
 // Building foundation, walls and a dimensional sloped roof.
 c.fillStyle='#07172c';c.fillRect(x-83,y-88,166,60);
 c.fillStyle='#39617b';c.fillRect(x-76,y-94,152,52);
 c.fillStyle='#6687a1';c.fillRect(x-79,y-98,158,9);
 c.beginPath();
 c.moveTo(x-89,y-98);c.lineTo(x-70,y-122);
 c.lineTo(x+71,y-122);c.lineTo(x+89,y-98);c.closePath();
 c.fillStyle='#1b3e5f';c.fill();
 c.strokeStyle='#89e5ec';c.lineWidth=2;c.stroke();
 c.fillStyle='#315c78';c.fillRect(x-66,y-119,132,13);
 c.fillStyle='#0c2641';c.fillRect(x-64,y-117,128,24);
 c.strokeStyle='#e4d799';c.lineWidth=1.6;c.strokeRect(x-64,y-117,128,24);
 c.textAlign='center';c.textBaseline='middle';
 c.font='bold 14px sans-serif';c.fillStyle='#fafff3';
 c.fillText('COLOR STUDIO',x,y-105);
 // Glowing roof accents, two display windows and a striped awning.
 for(let i=0;i<11;i++){
  c.fillStyle=i%2?'#5de5f1':'#ffd27a';
  c.fillRect(x-65+i*13,y-92,8,3);
 }
 for(const side of [-1,1]){
  const sx=x+side*49-20;
  c.fillStyle='#071b34';c.fillRect(sx,y-79,40,30);
  c.fillStyle='#1f5367';c.fillRect(sx+3,y-76,34,24);
  c.strokeStyle='#9feeff';c.lineWidth=2;c.strokeRect(sx+2,y-77,36,26);
 }
 c.fillStyle='#132c46';c.fillRect(x-23,y-79,46,40);
 c.fillStyle='#34849a';c.fillRect(x-20,y-77,40,37);
 c.strokeStyle='#b0f6ed';c.lineWidth=2;c.strokeRect(x-20,y-77,40,37);
 c.fillStyle='#f8d58b';c.fillRect(x+12,y-56,3,3);
 const count=Math.min(12,colors.length);
 for(let i=0;i<count;i++){
  const cx=x+(i%6-2.5)*17,cy=y-73+Math.floor(i/6)*14;
  c.beginPath();c.arc(cx,cy,5,0,Math.PI*2);
  c.fillStyle=colors[i];c.fill();
  c.strokeStyle='#fff9';c.lineWidth=1;c.stroke();
 }
 c.fillStyle='#f2c984';c.fillRect(x-82,y-48,164,7);
 for(let i=0;i<10;i++){
  c.fillStyle=i%2?'#66def0':'#f8e6af';
  c.fillRect(x-80+i*16,y-47,16,11);
 }
 c.fillStyle='#08243c';c.fillRect(x-73,y-29,146,7);
 c.restore();
}
function backdrop(){
 const width=canvas.width,height=canvas.height;
 if(sceneRaster?.image===image&&sceneRaster.width===width&&sceneRaster.height===height)return sceneRaster.source;
 sceneRaster?.source?.close?.();
 sceneRaster={image,width,height,source:null};
 try{
  const surface=typeof OffscreenCanvas==='function'?new OffscreenCanvas(width,height):document.createElement('canvas');
  surface.width=width;surface.height=height;
  const c=surface.getContext('2d',{alpha:false});if(!c)return null;
  c.setTransform(width/960,0,0,height/540,0,0);
  c.drawImage(image,0,0,960,540);
  let source=surface;
  // Resolve the original vectors once at every backing pixel. WebKit can
  // otherwise replay the large SVG display list on every lobby simulation tick.
  try{
   if(typeof surface.transferToImageBitmap==='function')source=surface.transferToImageBitmap();
   else{
    const pixels=c.getImageData(0,0,width,height),flat=document.createElement('canvas');
    flat.width=width;flat.height=height;
    const flatContext=flat.getContext('2d',{alpha:false});
    if(flatContext){flatContext.putImageData(pixels,0,0);source=flat;}
   }
  }catch(_){/* The painted surface remains usable if pixel transfer fails. */}
  sceneRaster.source=source;
 }catch(_){/* Keep the original SVG rendering path if allocation fails. */}
 return sceneRaster.source;
}
function paint(){
 const c=ctx;if(!c)return;
 c.setTransform(1,0,0,1,0,0);
 if(image){
  const source=backdrop();
  if(source)c.drawImage(source,0,0);
  else{c.clearRect(0,0,canvas.width,canvas.height);c.drawImage(image,0,0,canvas.width,canvas.height);}
 }else{c.fillStyle='#0c1030';c.fillRect(0,0,canvas.width,canvas.height);} // Never flash zone circles or grid.
 const t=canvas.width/960;c.setTransform(t,0,0,canvas.height/540,0,0);
 paintColorStudio(c);
 const avatar=window.PartyPlayerAvatar;
 window.PartyCharacters?.beginNameFrame?.(c);
 for(const p of [...playerCache].sort((a,b)=>a.plazaY-b.plazaY)){
  const state={x:p.plazaX,y:p.plazaY,vx:p.plazaVX,vy:p.plazaVY,dir:p.plazaHeading,color:p.color,name:p.name,cosmetic:p.cosmetic};
  if(avatar?.draw)avatar.draw(c,state,{time:clock,scale:1,label:true});
  else{
   c.beginPath();c.arc(p.plazaX,p.plazaY,18,0,Math.PI*2);
   c.fillStyle=p.color||'#82e4f2';c.fill();
   c.fillStyle='#fff';c.textAlign='center';c.font='bold 12px sans-serif';c.fillText(p.name||'',p.plazaX,p.plazaY-29);
  }
 }
 if(debug){
  for(const z of layout.zones)if(z.interactionRadiusPx){
   c.strokeStyle='#76eeeb';c.lineWidth=1;c.beginPath();c.arc(z.center.x,z.center.y,z.interactionRadiusPx,0,Math.PI*2);c.stroke();
  }
 }
 // Contextual A/B actions are displayed on the owner's controller only.
}
window.PartyPlaza=Object.freeze({configure,setActive,sync,tick,inZone,zoneAt,pressB,retry,getLayout:()=>layout,getPlayers:()=>playerCache,isReady:()=>loaded,positionCenterQr,debug:v=>{debug=!!v;}});
})();
