/* ============================================================
   1205.14 A1 守卫：退役评级重定标（c5）+ 分量披露（P5）
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 A1（退役评级饱和）。
   取证：tools/_probe-a1-120514.js —— 18 份真实整生涯
   （3 身份 × 6 seed，stable，26 季窗口）旧公式 18/18 全 S，
   score [1011,1297] vs S 门槛 260。根因：ca×3.5 + apps×0.4
   两项底分 ~980，「长寿」被当成「传奇」。
   owner 裁决：c5 —— caK1.0 / effK6 / goalK0.7(cap500) /
   tMul1.2 / sK20 / awK12 / repK0.5，门槛 S1000/A700/B450/C270。

   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · retire() 公式整体替换为 legacyScoreOf（c5 常量族）
     · legacy 新增 parts 字段（七分量，原始浮点）
     · showRetire 新增 #rt-parts 披露块（读 parts，不重算公式）
   held_constant：
     · 模拟流全部（retire 零 RNG，评级只在退役时算）
     · legacy.sSeasons 口径（isSGradeSeason，legend 成就依赖）
     · careerStats / history / trophies 的生成与归档
     · SAVE_VERSION 语义（只随版 bump，不改迁移逻辑）
   pass（主信号）：
     A1 18 真实样本分布锁：S5/A4/B7/C2/D0（≥3 档、S≤6）
     A2 构造样本锁：躺平/边缘 ≤B、中间 A/B、准传奇 A、传奇 S
     A3 边界余量：准传奇距 S ≥40 分、传奇超 S ≥100 分（不卡线）
     B1 公式锁：常量族逐字 + 冠军级别加权表 + 未知 kind 保底 4
     B2 同源锁：引擎 legacyScoreOf == 探针 scoreOf（18+5 样本全等）
     C1 stable 逐比特：新引擎 vs 旧公式引擎，整生涯 18/18 全等
        （对照引擎只把 retire 换回旧式，其余源码一字未动）
     C2 retire/legacyScoreOf 零 RNG（rnd 计数为 0）
     D1 UI 披露：parts 存在 → 七行 + 总分 + 门槛刻度；
        parts 缺失（老档）→ 整块隐藏，不伪造构成
     D2 UI 不重算公式（showRetire 段内无系数乘法字面量）
     D3 文案锁：五档结语保留、零 emoji、CSS 齐全
     E1 版本号 7 处一致 2026120519100 + SAVE_VERSION 同步
     E2 p6 已纳入全量清单（_runall）
   fail：A1/A2/B2/C1 红 → 公式抄错或碰了模拟流，先修手法不许放宽标准
   confounded：
     · 「18/18 全 S」是旧公式的测量结果，不是引擎模拟偏差 ——
       不能用它否证比赛引擎，也不能靠放宽门槛让它变绿。
     · 构造样本是伪造输入快照（retire 的输入就是这些字段），
       不经过模拟流；它们证的是公式边界，不是生涯可达性。
   stop：
     S1 legacyScoreOf / retire 出现 rnd/pick/ri → 停
     S2 UI 披露块出现公式系数乘法（自己抄一份公式）→ 停
     S3 legacy.sSeasons 口径被改（legend 成就依赖）→ 停
     S4 模拟流函数（simMatch/advanceSeason 结算段等）被改 → 停（C1 证红）
   rollback（v14 报告写死）：
     · 重定标后「真实顶级生涯」（6 冠 500 球英超）拿不到 S → 回滚整段
     · 本守卫 A2「传奇 S」即该触发器的常驻哨兵
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const eng=read('js/engine.js'),ui=read('js/ui.js'),
      html=read('index.html'),cssRaw=read('assets/style.css');
const css=cssRaw.replace(/\/\*[\s\S]*?\*\//g,'');
const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
const SRC={};FILES.forEach(f=>{SRC[f]=read('js/'+f);});
function mkCtx(engOverride){
  const local={};
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  c.localStorage={getItem:k=>local[k]||null,setItem:(k,v)=>{local[k]=String(v);},removeItem:k=>{delete local[k];}};
  /* mean 注入：引擎源码引用了它（v14 探针两次踩坑后沉淀的 harness 铁律） */
  vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',c);
  vm.runInContext(FILES.map(f=>(f==='engine.js'&&engOverride)?engOverride:SRC[f]).join('\n'),c);
  return c;
}
const C=mkCtx();
const run=s=>vm.runInContext(s,C);

/* ---------- 0. 公式结构锁（常量族逐字，防无声回退） ---------- */
console.log('\n== 0. 公式结构锁（c5 常量族）==');
ok('0.1 LEGACY 常量族逐字（owner 裁决 c5）',
  /const LEGACY_CA_K=1\.0;/.test(eng)&&/const LEGACY_EFF_K=6;/.test(eng)
  &&/const LEGACY_EFF_APPS=20;/.test(eng)&&/const LEGACY_GOAL_CAP=500;/.test(eng)
  &&/const LEGACY_GOAL_K=0\.7;/.test(eng)&&/const LEGACY_TROPHY_MUL=1\.2;/.test(eng)
  &&/const LEGACY_S_K=20;/.test(eng)&&/const LEGACY_AWARD_K=12;/.test(eng)
  &&/const LEGACY_REP_K=0\.5;/.test(eng)
  &&/const LEGACY_TH=\{S:1000,A:700,B:450,C:270\};/.test(eng));
ok('0.2 冠军级别加权表（英超30 ≫ 全国联赛4；杯赛 fa12/lc8/shield3）',
  /const LEGACY_LEAGUE_PTS=\{1:30,2:18,3:10,4:6,5:4\};/.test(eng)
  &&/const LEGACY_CUP_PTS=\{fa:12,lc:8,shield:3\};/.test(eng));
ok('0.3 legacyScoreOf 纯函数存在且 retire 调它（单一来源）',
  /function legacyScoreOf\(s\)\{/.test(eng)
  &&/const r=legacyScoreOf\(\{/.test(eng)
  &&/G_\.legacy=\{score:r\.score,grade:LEGACY_GRADE_NAME\[r\.grade\],parts:r\.parts\};/.test(eng));
ok('0.4 sSeasons 口径未动（isSGradeSeason，legend 成就依赖）',
  /G_\.legacy\.sSeasons=sSeasons;/.test(eng)
  &&/const sSeasons=G_\.history\.filter\(h=>isSGradeSeason\(h\)\)\.length;/.test(eng)
  &&/if\(G\.retired && \(G\.sSeasons>=5\|\|G\.legacy&&G\.legacy\.sSeasons>=5\)\) add\('legend'\);/.test(eng));
ok('0.5 旧公式残留清零（ca×3.5 / apps×0.4 / 门槛260 不得再生效）',
  !/score\+=ca\*3\.5;/.test(eng)&&!/score\+=G_\.careerStats\.apps\*0\.4;/.test(eng)
  &&!/if\(score>=260\) grade=/.test(eng));
{
  const pts=JSON.parse(run(`JSON.stringify([
    legacyTrophyPts({kind:'league',tier:1}),legacyTrophyPts({kind:'league',tier:2}),
    legacyTrophyPts({kind:'league',tier:3}),legacyTrophyPts({kind:'league',tier:4}),
    legacyTrophyPts({kind:'league',tier:5}),legacyTrophyPts({kind:'cup',cup:'fa'}),
    legacyTrophyPts({kind:'cup',cup:'lc'}),legacyTrophyPts({kind:'cup',cup:'shield'}),
    legacyTrophyPts({kind:'other'}),legacyTrophyPts(null)])`));
  ok('0.6 冠军加权行为：30/18/10/6/4 + 12/8/3 + other保底4 + null=0',
    pts.join(',')==='30,18,10,6,4,12,8,3,4,0', pts.join(','));
}

/* ---------- A. 18 真实样本 + 5 构造样本（定标探针导出，同源复用） ---------- */
console.log('\n== A. 样本分布锁（18 真实 + 5 构造）==');
const SAMPLES=JSON.parse(read('tools/_a1-samples-120514.json'));
/* 探针 scoreOf 的 JS 侧复刻（只用于 B2 同源对照，生产不引用） */
function trophyPtsProbe(t){
  if(t.kind==='league') return ({1:30,2:18,3:10,4:6,5:4})[t.tier]||4;
  return ({fa:12,lc:8,shield:3})[t.cup]||6;
}
function scoreProbe(s){
  const ca=Math.min(s.ca,s.peakCA);
  const eff=s.hist.filter(h=>h.apps>=20).length;
  const trophies=s.trophies.reduce((a,t)=>a+trophyPtsProbe(t)*1.2,0);
  return ca*1.0 + eff*6 + Math.min(s.goals,500)*0.7
    + trophies + s.sSeasons*20 + s.awards*12 + s.rep*0.5;
}
function gradeProbe(x){ return x>=1000?'S':x>=700?'A':x>=450?'B':x>=270?'C':'D'; }
const realOut=SAMPLES.samples.map(s=>{
  const r=JSON.parse(run(`JSON.stringify(legacyScoreOf(${JSON.stringify(s)}))`));
  return {s,r};
});
const dist={S:0,A:0,B:0,C:0,D:0};
realOut.forEach(o=>dist[o.r.grade]++);
ok('A1 18 真实样本分布锁 S5/A4/B7/C2/D0（定标时写死）',
  dist.S===5&&dist.A===4&&dist.B===7&&dist.C===2&&dist.D===0,
  `S${dist.S} A${dist.A} B${dist.B} C${dist.C} D${dist.D}`);
ok('A1b 分布 ≥3 档且 S≤6（v14 采纳门槛）',
  Object.values(dist).filter(v=>v>0).length>=3&&dist.S<=6);
const consOut=SAMPLES.constructed.map(s=>{
  const r=JSON.parse(run(`JSON.stringify(legacyScoreOf(${JSON.stringify(s)}))`));
  return {name:s.name,r};
});
const byName=n=>consOut.find(c=>c.name.startsWith(n));
const lie=byName('躺平'),edge=byName('边缘'),mid=byName('中间'),
      legend=byName('传奇'),quasi=byName('准传奇');
ok('A2 躺平（18季低产无冠）≤B —— 长寿不再白拿传奇',
  'BCD'.includes(lie.r.grade), `${lie.r.score} ${lie.r.grade}`);
ok('A2b 边缘（英超20季低产无冠）≤B',
  'BCD'.includes(edge.r.grade), `${edge.r.score} ${edge.r.grade}`);
ok('A2c 中间档（1冠250球）落在 A/B',
  'AB'.includes(mid.r.grade), `${mid.r.score} ${mid.r.grade}`);
ok('A2d 传奇（6冠含4英超500球）必 S —— rollback 触发器常驻哨兵',
  legend.r.grade==='S', `${legend.r.score} ${legend.r.grade}`);
ok('A2e 准传奇（5冠400球S×6）必 A 不越 S',
  quasi.r.grade==='A', `${quasi.r.score} ${quasi.r.grade}`);
ok('A3 边界余量：准传奇距 S ≥40 分、传奇超 S ≥100 分（不卡线）',
  (1000-quasi.r.score)>=40&&(legend.r.score-1000)>=100,
  `准传奇余量 ${1000-quasi.r.score} / 传奇超出 ${legend.r.score-1000}`);
/* B2 同源：引擎纯函数 == 探针公式（含 parts 求和口径） */
const mism=[];
realOut.forEach(o=>{ if(o.r.score!==Math.round(scoreProbe(o.s))) mism.push(o.s.origin+'/'+o.s.seed); });
consOut.forEach(o=>{
  const s=SAMPLES.constructed.find(x=>x.name===o.name);
  if(o.r.score!==Math.round(scoreProbe(s))) mism.push(o.name);
});
ok('B2 同源锁：引擎 legacyScoreOf == 探针 scoreOf（23 样本全等）',
  mism.length===0, mism.join(',')||'23/23');
/* parts 求和 == score（披露层不能与总分两张皮） */
const partsBad=realOut.concat(consOut).filter(o=>{
  const p=o.r.parts;
  return Math.round(p.ca+p.eff+p.goals+p.trophies+p.s+p.awards+p.rep)!==o.r.score;
});
ok('B2b parts 七分量求和 == score（披露与总分同源）',
  partsBad.length===0, partsBad.map(o=>o.name||'').join(',')||'23/23');

/* ---------- C. stable 逐比特 + 零 RNG ---------- */
console.log('\n== C. 模拟流零影响（stable 逐比特）==');
/* 对照引擎：只把 retire 换回旧公式，其余源码一字未动。
   retire 零 RNG → 若新实现也不耗 RNG，整生涯必须逐比特一致。 */
const oldRetire=`function retire(G_){
  G_.retired=true;
  G_.careerStats.seasons=G_.history.length;
  const ca=calcCA(G_);
  let score=0;
  score+=G_.trophies.length*12;
  score+=Math.min(G_.careerStats.goals,200)*0.5;
  score+=G_.careerStats.apps*0.4;
  score+=ca*3.5;
  score+=G_.rep*0.8;
  let grade;
  if(score>=260) grade='S 传奇巨星';
  else if(score>=190) grade='A 金球候选';
  else if(score>=130) grade='B 知名球星';
  else if(score>=80) grade='C 主力球员';
  else grade='D 平凡生涯';
  G_.legacy={score:Math.round(score),grade};
  G_.legacy.sSeasons=G_.history.filter(h=>isSGradeSeason(h)).length;
}`;
const newBlock=(()=>{
  const a=eng.indexOf('function retire(G_){');
  const b=eng.indexOf('\n}\n',a);
  if(a<0||b<0) throw new Error('retire 区块定位失败');
  return eng.slice(a,b+3);
})();
if(eng.split(newBlock).length-1!==1) throw new Error('retire 区块锚点不唯一');
const C0=mkCtx(eng.replace(newBlock,oldRetire));
/* 生涯循环与 voice-1204 PA_CAREER / 定标探针同源（stable，26 季窗口）。
   结束时带出全量指纹：rngState/属性/生涯数据/逐季 history/legacy。
   legacy 单独比：新旧公式分数必然不同，比的是「除 legacy 外全等」。 */
const CAREER=`(function(origin,seed,seasons){
  newGame('A1守卫','前锋',origin,'tech','poacher','none',seed,'stable');
  const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
  for(let s=0;s<seasons&&!G.retired;s++){
    fixtures=genFixture(G); viewRound=0;
    let guard=0;
    while(viewRound<fixtures.length&&guard++<80){
      const shieldWk=shieldPending(G);
      let days=0;
      if(!weekTrained(G)){
        const line=simTrainLine(plan,viewRound);
        days=simTrainDays(plan,line);
        if(days>0) doTraining(line,'basic',days,[]);
        G.trainPlan={line,nature:'basic',days,picks:[]};
        G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
        G.planRound=viewRound;
      }else days=G.trainDays||0;
      if(cupWeekPreview(G)) cupPlayWeek(null,G);
      if(shieldWk) continue;
      prepareMatchFitness();
      const fx=fixtures[viewRound]; if(!fx) break;
      const m=simMatchWithPlan(plan,fx.opp,fx.home);
      viewRound++;
      applyWeekResult(m,days);
      updateValue(G);
      checkAchievements({match:m,season:true});
      if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
      takeRoleTalk(G);
    }
    const r=advanceSeason(); if(r.retired) break;
    if(G.offers.length&&G.offers[0].kind==='renew') acceptOffer(0);
    G.offers=[]; G.fitness=fitMax(G);
  }
  const fp={rng:G.rngState,attr:G.attr,xp:G.xp,cs:G.careerStats,
    rep:G.rep,age:G.age,season:G.season,tier:G.clubTier,
    hist:G.history,trophies:G.trophies,awards:G.awards,
    achievements:G.achievements,value:G.marketValue,salary:G.salary};
  return JSON.stringify({fp,legacy:G.legacy});
})`;
vm.runInContext('var CAREER='+CAREER+';',C);
vm.runInContext('var CAREER='+CAREER+';',C0);
const SEEDS=[20261203,777,424242,1077,555,60221];
const ORIGINS=['genius','youth','hometown'];
let bitEq=0,bitTotal=0,gradeChanged=0;
const fpDiff=[];
ORIGINS.forEach(o=>SEEDS.forEach(s=>{
  bitTotal++;
  const a=JSON.parse(vm.runInContext(`CAREER('${o}',${s},26)`,C));
  const b=JSON.parse(vm.runInContext(`CAREER('${o}',${s},26)`,C0));
  if(JSON.stringify(a.fp)===JSON.stringify(b.fp)) bitEq++;
  else fpDiff.push(o+'/'+s);
  if(a.legacy&&b.legacy&&a.legacy.grade!==b.legacy.grade) gradeChanged++;
}));
ok('C1 stable 逐比特：新引擎 vs 旧公式引擎整生涯 18/18（除 legacy 外全等）',
  bitEq===bitTotal, `${bitEq}/${bitTotal}`+(fpDiff.length?' 分叉:'+fpDiff.join(','):''));
ok('C1b 评级确实变了（重定标不是空转）：≥12/18 样本档位变化',
  gradeChanged>=12, `${gradeChanged}/18 档位变化（旧公式全 S）`);
ok('C1c 旧公式引擎 18/18 全 S（饱和病因复现，证红基线）',
  ORIGINS.every(o=>SEEDS.every(s=>{
    const b=JSON.parse(vm.runInContext(`CAREER('${o}',${s},26)`,C0));
    return b.legacy&&b.legacy.grade.charAt(0)==='S';
  })));
ok('C2 retire + legacyScoreOf 零 RNG（rnd 计数为 0）',
  run(`(function(){
    newGame('零RNG','前锋','genius','tech','poacher','none',777,'stable');
    G.history=[{apps:30,ca:200},{apps:25,ca:210}];
    G.careerStats.goals=120; G.rep=40; G.trophies=[{kind:'league',tier:1}];
    G.awards=[{id:'topScorer'}];
    const old=rnd; let n=0; rnd=function(){n++;return old();};
    legacyScoreOf({ca:200,peakCA:210,goals:120,rep:40,trophies:G.trophies,
      sSeasons:2,awards:1,hist:G.history});
    retire(G);
    rnd=old;
    return n===0;
  })()`)===true);

/* ---------- D. UI 披露（DOM 桩实调，与 phase-d 同款最小实现） ---------- */
console.log('\n== D. 退役报告分量披露（P5）==');
const U=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
  setInterval,clearInterval,requestAnimationFrame:f=>f()});
function mkEl(id){
  const el={
    id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},
    style:{setProperty:()=>{},removeProperty:()=>{},getPropertyValue:()=>''},
    children:[],disabled:false,onclick:null,
    get textContent(){return this._text;},
    set textContent(v){this._text=String(v);},
    get innerHTML(){return this._html;},
    set innerHTML(v){
      this._html=String(v);
      this.children.length=0;
      if(this._html==='') return;
      const re=/<(div|span)\b[^>]*class="([^"]+)"/g;
      let m;
      while((m=re.exec(this._html))){
        const c=mkEl('');
        m[2].split(/\s+/).filter(Boolean).forEach(x=>c._cls.add(x));
        this.children.push(c);
      }
    },
    get className(){return [...this._cls].join(' ');},
    set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
    classList:{
      add:(...c)=>c.forEach(x=>el._cls.add(x)),
      remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
      contains:c=>el._cls.has(c),
      toggle:(c,on)=>{ if(on===undefined)on=!el._cls.has(c); on?el._cls.add(c):el._cls.delete(c); return on; }
    },
    appendChild:c=>{el.children.push(c);return c;},
    removeChild:c=>{const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
    querySelector:sel=>{
      if(!sel) return null;
      if(sel[0]==='#') return els[sel.slice(1)]||null;
      el._tags=el._tags||{};
      if(!el._tags[sel]) el._tags[sel]=mkEl(el.id+'>'+sel);
      return el._tags[sel];
    },
    querySelectorAll:sel=>{
      if(sel&&sel[0]==='.'){
        const c=sel.slice(1);
        const re=new RegExp('class="[^"]*\\b'+c+'\\b[^"]*"','g');
        const n=(this._html.match(re)||[]).length;
        return Array.from({length:n},()=>mkEl(''));
      }
      return [];
    },
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el.dataset[k]=String(v);},
    getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,
    removeAttribute:k=>{delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{if(el.onclick)el.onclick({target:el});},
    closest:()=>null,scrollTop:0,scrollIntoView:()=>{},
    getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{
  els[id]=mkEl(id);
});
U.document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{},
  body:mkEl('body')
};
U.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
U.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
U.location={reload:()=>{}};
vm.runInContext(FILES.map(f=>SRC[f]).join('\n')+'\n'+read('js/ui.js'),U);
const urun=s=>vm.runInContext(s,U);
ok('D0 index.html 有 #rt-parts 容器（披露载体存在）', html.includes('id="rt-parts"'));
/* 实调：构造一份传奇生涯，retire 真算，showRetire 真渲染 */
urun(`
  newGame('披露测','前锋','genius','tech','poacher','none',20261203,'stable');
  G.clubTier=1; G.clubIdx=8;
  G.careerStats={apps:700,goals:500,assists:200,ratings:[7.0,7.2,6.8],seasons:20};
  G.rep=95;
  G.history=[];
  for(let i=0;i<20;i++) G.history.push({season:i+1,club:'利物浦',apps:35,goals:25,
    standing:1,tier:1,ca:225,impact:50,avgRating:7.4,position:'前锋'});
  G.trophies=[{year:2026,name:'Premier League冠军',kind:'league',tier:1},
              {year:2027,name:'Premier League冠军',kind:'league',tier:1},
              {year:2028,name:'Premier League冠军',kind:'league',tier:1},
              {year:2029,name:'Premier League冠军',kind:'league',tier:1},
              {year:2030,name:'Championship冠军',kind:'league',tier:2},
              {year:2031,name:'足总杯冠军',kind:'cup',cup:'fa'}];
  G.awards=[{id:'topScorer',season:2},{id:'topScorer',season:3},
            {id:'topScorer',season:4},{id:'topScorer',season:5}];
  retire(G);
`);
const lgScore=urun('G.legacy.score'),lgGrade=urun('G.legacy.grade');
let rtErr=null;
try{ urun('showRetire([])'); }catch(e){ rtErr=e.message; }
ok('D1 showRetire 无异常（retire 真算 + 披露真渲染）', !rtErr, rtErr||'');
const partsHtml=els['rt-parts']?els['rt-parts'].innerHTML:'';
ok('D1b 披露块七行分量 + 总分 + 门槛刻度',
  (partsHtml.match(/rt-p-row/g)||[]).length===7
  &&partsHtml.includes('评级构成 · '+lgScore+' 分')
  &&partsHtml.includes('S≥1000')&&partsHtml.includes('A≥700')
  &&partsHtml.includes('B≥450')&&partsHtml.includes('C≥270'),
  `${(partsHtml.match(/rt-p-row/g)||[]).length} 行 / ${lgScore} 分`);
ok('D1c 七项分量名齐全（巅峰能力/有效赛季/进球/冠军/S赛季/荣誉/声望）',
  ['巅峰能力','有效赛季','生涯进球','冠军（按级别）','S 级赛季','个人荣誉','生涯声望']
    .every(l=>partsHtml.includes(l)));
ok('D1d 披露分数与 legacy.parts 逐项一致（UI 不重算）',
  urun(`(function(){
    const p=G.legacy.parts;
    const want=[p.ca,p.eff,p.goals,p.trophies,p.s,p.awards,p.rep].map(Math.round);
    const got=[...document.getElementById('rt-parts').innerHTML.matchAll(/<b>(\\d+)<\\/b>/g)].map(m=>+m[1]);
    return JSON.stringify(want)===JSON.stringify(got);
  })()`)===true);
ok('D1e 评级砸章仍是传奇 S（真实顶级生涯拿得到 S）',
  els['rt-grade']&&els['rt-grade'].textContent==='S 传奇巨星'&&lgGrade==='S 传奇巨星',
  `${lgGrade} / ${lgScore}`);
/* 老档兜底：legacy 无 parts → 整块隐藏，不伪造构成 */
urun(`G.legacy={score:280,grade:'S 传奇巨星',sSeasons:6}; showRetire([]);`);
ok('D1f 老档无 parts → 披露块隐藏且不渲染构成（不伪造）',
  els['rt-parts']&&els['rt-parts'].innerHTML===''&&els['rt-parts'].style.display==='none');
/* 文案锁：五档结语保留（砸章动画后写入） */
const noteSeg=ui.slice(ui.indexOf('function showRetire'),ui.indexOf('/* ---------- 赛季开始'));
ok('D3 五档结语保留（S/A/B/C/D 各有文案）',
  noteSeg.includes('传奇巨星。你的名字会被写进这家俱乐部的历史。')
  &&noteSeg.includes('金球候选。差一点就摸到最高的那层天。')
  &&noteSeg.includes('知名球星。球迷会记得你最好的那些夜晚。')
  &&noteSeg.includes('主力球员。一支球队记得住的名字。')
  &&noteSeg.includes('平凡生涯。但每一场都是真的踢过。'));
ok('D3b showRetire 段零 emoji', !/\p{Emoji_Presentation}/u.test(noteSeg));
ok('D3c CSS 齐全（.rt-parts / .rt-p-row / .rt-p-th）',
  css.includes('.rt-parts{')&&css.includes('.rt-p-row{')&&css.includes('.rt-p-th{'));
/* D2 同源铁律：UI 不得自己抄公式（系数乘法字面量）。
   披露只读 parts + 读引擎常量做口径说明，不做任何「分量×系数」计算。 */
ok('D2 UI 不重算公式（showRetire 段无系数乘法字面量）',
  !/\*\s*1\.0|\*\s*0\.7|\*\s*1\.2|\*\s*0\.5|\*\s*20\b|\*\s*12\b|\*\s*6\b/.test(noteSeg)
  &&/lg\.parts/.test(noteSeg));

/* ---------- E. 版本号与清单纳入 ---------- */
console.log('\n== E. 版本号与全量清单 ==');
ok('E1 版本号 7 处一致且已 bump 到 2026120519100（1205.14 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120513100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('E1b SAVE_VERSION 同步', /const SAVE_VERSION=2026120519100;/.test(eng));
ok('E2 p6-120514 已纳入全量清单（不许守卫游离在清单外）',
  /p6-120514\.js/.test(read('tools/_runall-12056.js')));

console.log(`\n==== p6-120514: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);