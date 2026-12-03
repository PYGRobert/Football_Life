/* ============================================================
   1203.9：对手难度六级冒烟验证
   ------------------------------------------------------------
   玩家口径：「应该是 6 级，旗鼓相当也分主客场。颜色绿到红的过渡，
   中间应该是黄色和橙色。」
   验证三件事：
     1) DIFF_LEVELS 六档齐全，色相走 绿→黄绿→黄→橙→红→深红
     2) fixtureDifficulty 极端档成立：强队+客场=6、弱队+主场=1；
        旗鼓相当按主客分 3/4；强队主场仍 5、弱队客场仍 2（只推一档）
     3) 刻度条 6 格；主客场氛围描写已移除（1203.10）
   运行：node tools/diff-levels-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
  setTimeout,clearTimeout,setInterval,clearInterval,Promise,requestAnimationFrame:f=>f()});
/* 最小 DOM 桩：ui.js 加载时只摸 document/window，不真渲染 */
const mkEl=()=>({style:{setProperty:()=>{}},classList:{add:()=>{},remove:()=>{},toggle:()=>{},contains:()=>false},
  addEventListener:()=>{},setAttribute:()=>{},getAttribute:()=>null,appendChild:()=>{},
  querySelector:()=>null,querySelectorAll:()=>[],innerHTML:'',textContent:'',dataset:{}});
ctx.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],
  createElement:()=>mkEl(),addEventListener:()=>{},body:mkEl()};
ctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400};
ctx.location={reload:()=>{}};
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};

/* ---------- 1. 六档色板 ---------- */
const lv=run(`(function(){
  return DIFF_LEVELS.slice(1).map(d=>({label:d.label,color:d.color}));
})()`);
ok('DIFF_LEVELS 共 6 档', lv.length===6, lv.map(d=>d.label).join(' / '));
function hex(h){h=h.replace('#','');return [0,2,4].map(i=>parseInt(h.substr(i,2),16));}
function hue(h){const [r,g,b]=hex(h).map(v=>v/255);const mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;
  if(!d)return 0;let hh;if(mx===r)hh=((g-b)/d)%6;else if(mx===g)hh=(b-r)/d+2;else hh=(r-g)/d+4;return (hh*60+360)%360;}
const hues=lv.map(d=>hue(d.color));
/* 1~4 档色相必须单调递减（绿 147 → 黄绿 76 → 黄 46 → 橙 27），
   5~6 档落在红区（>340 或 <15）且 6 比 5 深（明度更低） */
ok('1→4 档色相单调走 绿→黄→橙', hues[0]>hues[1]&&hues[1]>hues[2]&&hues[2]>hues[3],
  hues.slice(0,4).map(h=>h.toFixed(0)).join('→'));
ok('5~6 档是红区', hues[4]>340&&hues[5]>340, hues.slice(4).map(h=>h.toFixed(0)).join(' / '));
function lum(h){const s=hex(h).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});return .2126*s[0]+.7152*s[1]+.0722*s[2];}
ok('6 档比 5 档更深（地狱客场压底）', lum(lv[5].color)<lum(lv[4].color));
ok('旗鼓相当拆成主客两词', lv[2].label==='主场之利'&&lv[3].label==='客场硬仗',
  lv[2].label+' / '+lv[3].label);

/* ---------- 2. 分档逻辑：构造可控联赛 ---------- */
const probe=run(`(function(){
  newGame('难度探针','前锋','genius','tech','poacher','taker',20261203);
  const L=G.league;
  /* 把 20 队 strength 摆成等差数列，名次完全可控。
     玩家队 idx=L.clubIdx，设其 strength 居中（第 10 名）。 */
  const me=L.teams.find(t=>t.idx===L.clubIdx);
  const others=L.teams.filter(t=>t!==me);
  me.strength=100;
  /* 9 队比我强（190~110），10 队比我弱（90~0）。
     用整数避免浮点误差让名次在边界上漂移。 */
  others.forEach((t,i)=>{ t.strength = i<9 ? 190-i*10 : 90-(i-9)*10; });
  const strong=others[0];      /* 第 1 名，gap=-9 → 强敌（基础 5） */
  const midStrong=others[4];   /* 第 5 名，gap=-5 → 偏强（基础 4），客场推 5 */
  const near=others[8];        /* 第 9 名，gap=-1 → 旗鼓相当 */
  const weak=others[17];       /* 第 18 名，gap=+8 → 弱旅（基础 1） */
  const midWeak=others[10];    /* 第 11 名，gap=+1 → 旗鼓相当 */
  const softWeak=others[13];   /* 第 14 名，gap=+4 → 偏弱（基础 2），客场保持 2 */
  const f=(t,home)=>({opp:t.name,home,oppIdx:t.idx});
  return {
    strongAway:fixtureDifficulty(f(strong,false)),
    strongHome:fixtureDifficulty(f(strong,true)),
    nearHome:fixtureDifficulty(f(near,true)),
    nearAway:fixtureDifficulty(f(near,false)),
    midStrongAway:fixtureDifficulty(f(midStrong,false)),
    midWeakHome:fixtureDifficulty(f(midWeak,true)),
    weakHome:fixtureDifficulty(f(weak,true)),
    weakAway:fixtureDifficulty(f(weak,false)),
    softWeakAway:fixtureDifficulty(f(softWeak,false))
  };
})()`);
ok('强队+客场 = 6 级地狱客场', probe.strongAway.level===6, probe.strongAway.label);
ok('强队+主场 = 5 级硬仗（只推一档）', probe.strongHome.level===5, probe.strongHome.label);
ok('旗鼓相当+主场 = 3 级主场之利', probe.nearHome.level===3&&probe.midWeakHome.level===3,
  probe.nearHome.label+' / '+probe.midWeakHome.label);
ok('旗鼓相当+客场 = 4 级客场硬仗', probe.nearAway.level===4,
  probe.nearAway.label);
ok('偏强+客场 = 5 级硬仗（基础 4 推一档）', probe.midStrongAway.level===5,
  probe.midStrongAway.label);
ok('弱队+主场 = 1 级稳拿三分', probe.weakHome.level===1, probe.weakHome.label);
ok('弱旅+客场 = 1 级（弱旅不推档，再弱也是稳拿）', probe.weakAway.level===1, probe.weakAway.label);
ok('偏弱+客场 = 2 级胜算不小（只推一档）', probe.softWeakAway.level===2, probe.softWeakAway.label);

/* ---------- 3. 刻度条 6 格 + 主客场描写已移除（静态检查 ui.js） ---------- */
const ui=fs.readFileSync(path.join(ROOT,'js','ui.js'),'utf8');
ok('刻度条生成 6 格', ui.includes('[1,2,3,4,5,6].map'));
/* 1203.10：玩家要求去掉两处主客场描写 —— 函数与渲染节点都不应再存在 */
ok('赛前氛围句函数已移除', !ui.includes('function venueSceneText')&&!ui.includes('VENUE_SCENE_TEXTS'));
ok('赛程面板主客场描写节点已移除', !ui.includes('fxn-venue'));
ok('转播开球氛围卡已移除', !ui.includes('venue-scene'));

console.log(`\n== diff-levels: ${fail?fail+' failed':'all passed'} (${pass} passed) ==`);
process.exit(fail?1:0);