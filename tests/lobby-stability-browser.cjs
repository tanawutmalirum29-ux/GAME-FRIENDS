/* Party Plaza lobby regression: 0..12 bot slots and overlays never resize or
 * reposition the full-screen 960x540 world in Chromium or WebKit. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const { [process.env.BOARD_BROWSER||'chromium']: browserType }=require('playwright');
const engine=process.env.BOARD_BROWSER||'chromium';
const root=path.resolve(__dirname,'..');
const out='/tmp/game-friends-board/lobby-stability';
const server=http.createServer((req,res)=>{
 const target=path.resolve(root,'.'+(new URL(req.url,'http://localhost').pathname==='/'?'/index.html':new URL(req.url,'http://localhost').pathname));
 if(!target.startsWith(root+path.sep)||!fs.existsSync(target)){res.writeHead(404).end();return;}
 const ext=path.extname(target),types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.b64':'text/plain','.png':'image/png'};
 res.writeHead(200,{'content-type':types[ext]||'application/octet-stream'});res.end(fs.readFileSync(target));
});
function closeEnough(a,b,label){
 for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<=1,
  label+': geometry shifted at dimension '+i+' from '+a[i]+' to '+b[i]);
}
async function geometry(page){
 return page.evaluate(()=>{
  const rect=id=>{const e=document.getElementById(id),r=e.getBoundingClientRect();
   return [r.left,r.top,r.width,r.height].map(n=>Math.round(n*4)/4);};
  return {
   host:rect('hostLobby'),canvas:rect('plazaCanvas'),bar:rect('plazaRosterToggle'),
   slots:document.querySelectorAll('#roster .roster-item').length,
   bots:document.querySelectorAll('#roster .roster-item:not(.roster-empty)').length,
   loaded:document.getElementById('hostLobby').classList.contains('plaza-loaded'),
   code:document.getElementById('roomCode').textContent,
   scroll:document.documentElement.scrollHeight>innerHeight+1||document.documentElement.scrollWidth>innerWidth+1
  };
 });
}
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await browserType.launch({headless:true,
  executablePath:engine==='chromium'?(process.env.CHROME_PATH||'/usr/bin/chromium'):undefined,
  args:engine==='chromium'?['--no-sandbox']:[]});
 try{
  fs.mkdirSync(out,{recursive:true});
  for(const viewport of [{width:1473,height:1024},{width:844,height:390},{width:390,height:780}]){
   const context=await browser.newContext({viewport,deviceScaleFactor:2});
   await context.route('https://**/*',r=>r.fulfill({body:'',contentType:'text/javascript'}));
   // Freeze the game during deterministic manual ticks. Keep native rAF so
   // WebKit can present the final frame to Playwright's screenshot compositor.
   await context.addInitScript(()=>{
    const nativeRAF=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=()=>0;
    window.__qaRestoreRAF=()=>{window.requestAnimationFrame=nativeRAF;};
   });
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:'+server.address().port+'/?host=1');
   await page.locator('#offlineBtn').click();
   assert.equal(await page.locator('#plazaCanvas').isVisible(),true,'scene visible');
   assert.equal(await page.locator('#plazaRoomToggle').isVisible(),false,
    'old header QR / room action has been removed');
   assert.equal(await page.locator('#plazaRoomPanel').isVisible(),false,
    'old room panel is no longer used');
   await page.locator('#plazaRosterToggle').click();
   assert.equal(await page.locator('#roster').isVisible(),true,
    JSON.stringify(await page.evaluate(()=>{
     const h=document.getElementById('hostLobby'),r=document.getElementById('plazaRosterPanel'),
      roster=document.getElementById('roster'),btn=document.getElementById('plazaRosterToggle');
     const dump=x=>({style:getComputedStyle(x).display,visibility:getComputedStyle(x).visibility,
      rect:[x.getBoundingClientRect().width,x.getBoundingClientRect().height],
      classes:x.className,inline:x.getAttribute('style')});
     return {hostClasses:h.className,button:btn.getAttribute('aria-expanded'),
      panel:dump(r),roster:dump(roster)};
    })));
   assert.equal(await page.locator('#plazaRoomPanel').isVisible(),false,
    'opening roster closes the QR popup instead of layering both');
   assert.equal(await page.locator('#plazaRosterToggle').getAttribute('aria-expanded'),'true');
   assert.equal(await page.locator('#plazaCanvas').evaluate(e=>[e.width,e.height].every(n=>n>=540)),true,'DPR-backed canvas');
   // Remove offline demo bots via their original, preserved DOM actions.
   while(await page.locator('#roster .roster-item:not(.roster-empty)').count())
    await page.locator('#roster .roster-item:not(.roster-empty) button[aria-label^="เอา"]').last().click();
   const baseline=await geometry(page);
   assert.equal(baseline.loaded,true);assert.equal(baseline.bots,0);assert.equal(baseline.slots,12);
   // Exercise real host-authoritative lobby walking, Arcade wall collision,
   // and zone targeting: the old static roster never covered these mechanics.
   const walking=await page.evaluate(()=>{
    const api=window.PartyPlaza;
    const player={id:'walk-qa',name:'Walk QA',color:'#ef507b',isBot:false,
     conn:{open:true},input:{axisX:1,axisY:0,action:false,alt:false}};
    api.sync([player]);
    const x0=player.plazaX;
    api.tick(.1,[player]);
    const x1=player.plazaX;
    player.plazaX=400;player.plazaY=154;
    player.input.axisX=0;player.input.axisY=-1;
    api.tick(.1,[player]);
    const yWall=player.plazaY;
    player.plazaX=480;player.plazaY=457;
    const zone=api.zoneAt(player)?.id;
    player.plazaX=144;player.plazaY=437;
    const colorZone=api.zoneAt(player)?.id;
    const shop=api.getLayout().obstacles.find(o=>o.id==='color-studio-shop');
    player.plazaX=144;player.plazaY=420;
    player.input.axisX=0;player.input.axisY=-1;
    api.tick(.35,[player]);
    const shopWallY=player.plazaY;
    player.plazaX=144;player.plazaY=437;
    const stillReachable=api.zoneAt(player)?.id==='color_studio';
    api.sync([]);
    return {x0,x1,yWall,zone,colorZone,hasShop:!!shop,shopWallY,stillReachable};
   });
   assert.ok(walking.x1>walking.x0+5,'connected phone joystick moves the lobby avatar');
   assert.ok(walking.yWall>=153,'avatar cannot walk through the real Arcade wall');
   assert.ok(walking.zone==null,'READY zone is removed from canonical geometry');
   assert.equal(walking.colorZone,'color_studio','unused left-bottom PLAY CORNER becomes B color zone');
   assert.ok(walking.hasShop,'Color Studio is now a physical building zone');
   assert.ok(walking.shopWallY>=410,'player cannot walk through the Color Studio storefront');
   assert.equal(walking.stillReachable,true,'the B-button color zone remains accessible in front of the shop');
   // Exercise the central QR's original copyInvite handler without PeerJS.
   const copied=await page.evaluate(async()=>{
    const button=document.getElementById('plazaCenterQrBtn'),
      input=document.getElementById('roomUrl');
    input.value='https://example.test/?join=ABC234';
    button.disabled=false;
    window.__copyResult=null;
    Object.defineProperty(navigator,'clipboard',{configurable:true,
      value:{writeText:async value=>{window.__copyResult=value;}}});
    button.click();
    await new Promise(resolve=>setTimeout(resolve,0));
    const result=window.__copyResult;
    button.disabled=true;input.value='';
    return {value:result,hasCaption:!!document.getElementById('plazaCenterQrLabel')};
   });
   assert.equal(copied.value,'https://example.test/?join=ABC234',
    'tapping the central QR copies the exact room invite link');
   assert.equal(copied.hasCaption,false,'no instructional caption appears under the QR');
   const stable=async label=>{
    const now=await geometry(page);
    assert.equal(now.slots,12,label+' 12 reserved slots');
    assert.equal(now.scroll,false,label+' document scrolling');
    closeEnough(baseline.host,now.host,label+' host');
    closeEnough(baseline.canvas,now.canvas,label+' scene');
    closeEnough(baseline.bar,now.bar,label+' header');
   };
   for(let i=1;i<=12;i++){
    // Open Settings, click the actual bot button, close Settings. Its overlay
    // does not relayout the map or move the visible player/QR panels.
    await page.locator('#plazaSettingsToggle').click();
    await page.locator('#addLocalBtn').click();
    await page.locator('#plazaSettingsToggle').click();
    assert.equal((await geometry(page)).bots,i);
    await stable(i+' bots');
   }
   const center=await page.evaluate(()=>{
    const qr=document.getElementById('plazaCenterQrBtn'),
      canvas=document.getElementById('plazaCanvas'),
      r=qr.getBoundingClientRect(),area=canvas.getBoundingClientRect();
    return {size:[r.width,r.height],visible:getComputedStyle(qr).display!=='none',
      relativeCenter:[r.left+r.width/2-area.left,r.top+r.height/2-area.top],
      canvas:[area.width,area.height],
      inline:[parseFloat(qr.style.left),parseFloat(qr.style.top),parseFloat(qr.style.width)],
      expected:(()=>{
       const w=canvas.clientWidth,h=canvas.clientHeight,k=Math.min(w/960,h/540);
       return [(w-960*k)/2+480*k,(h-540*k)/2+330*k,.65*(264*k-26)];
      })()};
   });
   assert.ok(center.visible&&center.size[0]>60,'central QR replaces READY visually');
   assert.ok(Math.abs(center.size[0]-center.size[1])<1,'QR hit area stays square');
   assert.ok(Math.abs(center.size[0]-center.expected[2])<2,
    'QR hit area matches the visible QR square without covering surrounding Plaza art');
   for(let i=0;i<3;i++)
    assert.ok(Math.abs(center.inline[i]-center.expected[i])<2,
      'QR follows the canvas object-fit world coordinates even on rotated displays: '+
      JSON.stringify(center));
   const art=await page.evaluate(async()=>{
    const uri=await window.PartyPlazaArt.sceneUrl();
    const svg=decodeURIComponent(uri.slice(uri.indexOf(',')+1));
    return {hasSmallReady:svg.includes('id="ready-platform"'),
      mainPlaza:svg.includes('cx="480" cy="330"'),
      nativeSvg:svg.includes('viewBox="0 0 960 540"')};
   });
   assert.equal(art.hasSmallReady,false,'small READY SVG disc is removed from art, not merely covered');
   assert.ok(art.mainPlaza&&art.nativeSvg,'original large Plaza and 960×540 SVG survive');
   assert.equal(await page.locator('#plazaCenterQrBtn').isDisabled(),true,
    'offline demo has no invite to copy');
   await stable('central QR geometry');
   await page.locator('#plazaRosterToggle').click();await stable('hide roster');
   await page.locator('#plazaRosterToggle').click();await stable('restore roster');
   for(const mode of ['endless','board','queue']){
    await page.locator('#plazaSettingsToggle').click();
    await page.locator('[data-session-mode="'+mode+'"]').click();
    await page.locator('#plazaSettingsToggle').click();
    await stable('mode '+mode);
   }
   // Only one Plaza popup stays open. Restore the roster after the mode
   // settings loop before clicking per-player remove buttons.
   await page.locator('#plazaRosterToggle').click();
   assert.equal(await page.locator('#roster').isVisible(),true,
    'bot removal actions must be visible inside the restored roster popup');
   while(await page.locator('#roster .roster-item:not(.roster-empty)').count()){
    await page.locator('#roster .roster-item:not(.roster-empty) button[aria-label^="เอา"]').last().click();
    await stable('remove bot');
   }
   // Post-UI host-authoritative B-zone probe. A disconnected or out-of-zone
   // controller never receives a stale action, and reconnect resends it.
   const bActions=await page.evaluate(()=>{
    const api=window.PartyPlaza,actions=[];
    api.configure({
      zoneBAction:(p,z)=>['wardrobe','color_studio'].includes(z?.id)?z.id:null,
      notifyZoneB:(p,action)=>actions.push(action)
    });
    const p={id:'b-zone-probe',name:'Probe',isBot:false,color:'#3cb44b',
      conn:{open:true},input:{axisX:0,axisY:0,action:false,alt:false},
      plazaX:480,plazaY:300};
    const visit=(x,y)=>{p.plazaX=x;p.plazaY=y;api.tick(.016,[p]);};
    visit(480,300);visit(151,190);visit(151,190);
    visit(144,437);visit(480,300);
    p.conn={open:true};visit(144,437);
    api.sync([]);
    return actions;
   });
   assert.deepEqual(bActions,[null,'wardrobe','color_studio',null,'color_studio'],
    'host sends B actions only on true zone transitions and reconnects');
   const inputs=await page.evaluate(async()=>{
    const api=window.PartyPlaza,actions=[];
    const sceneUrl=await window.PartyPlazaArt.sceneUrl(),canvas=document.getElementById('plazaCanvas'),
     c=canvas.getContext('2d'),drawImage=c.drawImage,sources=new Set();
    let sceneSvgDraws=0,rasterBlits=0,directBlits=true;
    c.drawImage=function(source,...args){
     if(source?.src===sceneUrl)sceneSvgDraws++;
     else if(source?.width===canvas.width&&source?.height===canvas.height){
      sources.add(source);rasterBlits++;
      directBlits=directBlits&&args.length===2&&args[0]===0&&args[1]===0;
     }
     return drawImage.call(this,source,...args);
    };
    api.configure({interact:p=>actions.push(p.id)});
    const bot={id:'bot',isBot:true},phone={id:'phone',conn:{open:true},input:{action:true}};
    const players=[bot,phone],tick=()=>api.tick(.05,players);
    const key=(type,code,target=document,repeat=false)=>
     target.dispatchEvent(new KeyboardEvent(type,{code,repeat,bubbles:true,cancelable:true}));
    tick();key('keydown','Space');key('keydown','Space',document,true);
    key('keyup','Space');tick();
    phone.input.action=false;tick();phone.input.action=true;tick();
    key('keydown','ArrowRight');key('keydown','KeyD');key('keyup','ArrowRight');tick();
    const manual=bot.plazaVX;
    key('keyup','KeyD',document.getElementById('plazaRosterToggle'));tick();
    const released=bot.plazaVX;
    // A solo bot in the open plaza should stroll, rest, then set off again.
    players.pop();bot.plazaX=480;bot.plazaY=327;
    const walking=[];
    for(let i=0;i<150;i++){
     tick();
     const moving=Math.hypot(bot.plazaVX,bot.plazaVY)>0;
     if(moving!==walking.at(-1))walking.push(moving);
    }
    api.sync([]);
    c.drawImage=drawImage;
    return {actions,manual,released,walking,sceneSvgDraws,rasterBlits,directBlits,rasterSources:sources.size};
   });
   assert.deepEqual(inputs.actions,['phone','bot','phone'],
    'one interaction per physical press even when Space overlaps a held phone A');
   assert.equal(inputs.manual,112,'releasing one of two right keys keeps manual movement');
   assert.ok(Math.abs(inputs.released)<inputs.manual,'keyup in a focused menu releases manual steering');
   assert.ok(inputs.walking.join(',').includes('true,false,true'),'bot pauses between strolls');
   assert.equal(inputs.sceneSvgDraws,0,'steady lobby ticks reuse the authored scene raster');
   assert.ok(inputs.rasterBlits>=150,'all walking frames draw the full backing-resolution scene');
   assert.equal(inputs.rasterSources,1,'walking reuses one scene raster without per-frame surfaces');
   assert.equal(inputs.directBlits,true,'cached scene pixels are copied 1:1 without scaling');
   // The game loop was never scheduled; restoring native rAF does not restart
   // it, but allows browser-side presentation callbacks to finish normally.
   await page.evaluate(()=>window.__qaRestoreRAF());
   await page.screenshot({path:path.join(out,engine+'-'+viewport.width+'x'+viewport.height+'.png'),animations:'disabled'});
   assert.deepEqual(errors,[],'zero JavaScript errors');
   await context.close();
  }
  console.log('PARTY PLAZA LOBBY '+engine+': world and overlays stable for 0–12 joins, mode changes and two panel states');
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
