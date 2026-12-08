'use strict';
// A standalone test from a fresh checkout restores only missing/stale outputs.
require('../scripts/build-board-assets.cjs');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const ctx=vm.createContext({window:{},console,Math,Date});
for(const file of ['src/board-party/runtime/board-map.js','src/board-party/runtime/board-design.js','src/board-party/runtime/board-scenery.js','src/board-party/runtime/board-branch-naming.js','src/board-party/runtime/board-layout.js']){
 vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
}
const {BoardMap:M,BOARD_DESIGN:D,BOARD_SCENERY:A}=ctx.window;
assert.equal(M.MAP_ID,'winter-expedition');
assert.equal(D.islands.length,17);
assert.equal(D.newNodes.length,89);
assert.equal(D.bridges.length,15);
assert.equal(Object.keys(D.allNodePositions).length,302);
const expected=JSON.stringify(Object.entries(M.create(0).nodes).map(([id,n])=>[id,n.type]).sort());
for(const seed of [0,1,25,9987]){
 const map=M.create(seed),ids=Object.keys(map.nodes);
 assert.equal(map.id,M.MAP_ID);
 assert.equal(ids.length,302);
 assert.equal(map.islands.length,17);
 assert.equal(map.bridgeRoutes.length,30);
 assert.equal(M.validate(map),true);
 assert.equal(new Set(ids).size,302);
 assert.equal(JSON.stringify(Object.entries(map.nodes).map(([id,n])=>[id,n.type]).sort()),expected,
  'tile-type assignment must not change between runs');
 for(const n of Object.values(map.nodes)){
  assert.ok(Number.isFinite(n.remainingSteps)&&n.remainingSteps>=0,'distance to finish exists');
  assert.ok(map.nodes[n.id],'real node');
  if(n.type==='sword')assert.ok(map.territories[n.territoryId]?.nodeIds.includes(n.id),
   'every sword tile resolves to a territory');
 }
 for(let i=0;i<152;i++)assert.ok(map.nodes['n'+i].nextNodes.includes('n'+(i+1)),
   'the authored main route is preserved');
 assert.equal(map.nodes.n152.type,'finish');
}
const map=M.create(0),seen=new Set(),todo=['n152'];
while(todo.length){const id=todo.pop();if(seen.has(id))continue;seen.add(id);todo.push(...map.nodes[id].previousNodes);}
assert.equal(seen.size,302,'all nodes lead to the existing finish');
for(const route of D.bridges)for(let i=1;i<route.nodeIds.length;i++){
 const from=route.nodeIds[i-1],to=route.nodeIds[i],key=from+'>'+to;
 assert.ok(map.nodes[from].nextNodes.includes(to),'canonical bridge is traversable');
 assert.ok(map.bridges.some(([a,b])=>a===from&&b===to),'bridge surface exists');
 assert.equal(map.bridgeStyles[key],route.style);
}
const allNodeTypes=new Map(Object.entries(map.nodes).map(([id,n])=>[id,n.type]));
assert.equal(allNodeTypes.get('n42'),'lucky');
assert.equal(allNodeTypes.get('n43'),'sword');
assert.equal(allNodeTypes.get('n44'),'sword');
for(const [id,type] of Object.entries({xmw_7:'movement',h4:'lucky',xacb_1:'movement',s5:'healing',m4:'healing'})){
 assert.equal(map.nodes[id].type,type);
 assert.equal(D.newNodes.find(n=>n.id===id).type,type,'painted and playable tile agree');
 assert.equal(map.luckyTileIds.includes(id),type==='lucky');
}
for(const n of Object.values(map.nodes)){
 if(n.type==='healing')assert.equal(n.effects.hp,20,'inspector shows real healing at '+n.id);
 if(n.type==='danger')assert.equal(n.effects.hp,-35,'inspector shows real damage at '+n.id);
 if(n.type==='lucky'){
  assert.equal(n.effects.item,true);
  assert.ok(n.nextNodes.every(id=>map.nodes[id].type!=='lucky'),'consecutive stars at '+n.id);
 }
}
// Verify the actual canonical scene renderer can draw its 17 island layers on a
// canvas-like host without affecting the map graph or the game simulation.
let saves=0,restores=0;
const gradient={addColorStop(){}},g=new Proxy({},{
 get(_,name){
  if(name==='save')return()=>{saves++};
  if(name==='restore')return()=>{restores++};
  if(name==='createLinearGradient'||name==='createRadialGradient')return()=>gradient;
  if(name==='measureText')return text=>({width:String(text).length*11});
  return()=>{};
 },set(){return true;}
});
assert.equal(typeof A.render,'function');
const originalGraph=JSON.stringify(map);
const painted=A.render(g,D,{layers:{nodes:0,labels:0}});
assert.equal(saves,restores,'board art must restore Canvas state');
assert.ok(painted.islands>=17,'all authored islands rendered');
assert.ok(painted.bridges>=15,'canonical bridges have visual representation');
assert.equal(JSON.stringify(map),originalGraph,'art must not mutate gameplay world');
assert.equal(typeof A.createEffects,'function');
const effects=A.createEffects(D,1);
assert.equal(typeof effects.draw,'function');
effects.draw(g,{x:0,y:0,w:7350,h:5800,zoom:.2},10);
assert.equal(saves,restores,'FX layer must restore Canvas state');
assert.equal(M.validate(map),true);
// Use the assembled 302-node map, including its bridges, rather than only
// driving the base graph. Feed a completed minigame ranking between rounds.
for(const file of ['board-dice','board-items','board-bots','board-minigame','board-party'])
 vm.runInContext(fs.readFileSync('src/board-party/runtime/'+file+'.js','utf8'),ctx);
const party=ctx.window.BoardParty;
for(const count of [1,6,7,12]){
 const roster=Array.from({length:count},(_,i)=>({id:'p'+i,name:'Bot '+i,isBot:true}));
 const session=party.create(roster,{seed:73129,rng:M.random(73129)});
 assert.equal(Object.keys(session.map.nodes).length,302);
 for(let i=0;i<100000&&session.phase!=='finished';i++){
  party.update(session,.1);
  if(session.phase==='minigame_pending'){
   party.minigameStarted(session,'fruit_memory');
   party.minigameEnded(session,session.players.map((p,i)=>({id:p.id,rank:i+1})));
  }
 }
 assert.equal(session.phase,'finished','expedition finishes with '+count+' bots');
 assert.equal(session.players.find(p=>p.id===session.winnerIds[0]).currentNodeId,map.finishId);
}
console.log('BOARD canonical PASS: 302 nodes, 17 islands, 15 new bridges, canonical main and tile types preserved, loops and Phase 5 renderer');
