/* ============================================================
   1205.0 P2 · 戏剧性档（drama）回归
   ------------------------------------------------------------
   P2 给 drama 落地三件事：班底漂移 / 球队伤病 / 冬季转会窗。
   本套件锁五件事：
     A 结构锁：drama enabled、desc 不承诺未实装玩法、三模块函数与常量齐全、
               UI 入口（宽幅磁贴 + 面板 + 伤停块 + 过场行）与 CSS 齐全
     B stable 零影响：漂移全 0、伤停表恒空、预览零 RNG、开档/整季逐比特一致
     C drama 真实生效：漂移在动且有界、伤病按预算走、玩家队与玩家本人不受影响
     D 冬窗规则：轮次区间、只够办一件事、只受理补强/加薪、双键隔离、
               冬窗补强不抹积分榜、冬窗转会给新东家补「没有你」的前半程
     E 存档兼容：老档无字段 → 兜底；stable 老档不留伤停；win 缺失回落 summer
   运行：node tools/drama-1205.js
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
const html=read('index.html'),ui=read('js/ui.js'),css=read('assets/style.css'),
      eng=read('js/engine.js'),lgs=read('js/leagues.js'),lg=read('js/league.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('-- A 结构锁 --');
ok('drama 已解锁（enabled:true）',
  /id:'drama', name:'戏剧性', tag:'[^']+', enabled:true,/.test(eng));
ok('stable 仍为推荐档，brutal 仍未实装',
  /id:'stable', name:'稳定发挥', tag:'推荐', enabled:true,/.test(eng)
  &&/id:'brutal', name:'残酷挑战', tag:'即将开放', enabled:false,/.test(eng));
ok('drama 描述只承诺已落地的玩法（不提教练）',
  (function(){
    const s=eng.indexOf("id:'drama'"), e=eng.indexOf("id:'brutal'");
    const seg=eng.slice(s,e);
    return /伤停/.test(seg)&&/班底/.test(seg)&&/冬季转会窗/.test(seg)&&!/教练会更迭/.test(seg);
  })());
ok('drama 的 coachSystem 仍为 false（教练体系留 P3，不做空承诺）',
  (function(){
    const s=eng.indexOf("id:'drama'"), e=eng.indexOf("id:'brutal'");
    return /coachSystem:false, injuryEvents:true, squadDrift:true,/.test(eng.slice(s,e));
  })());
ok('UI 置灰完全由 enabled 驱动（不写死档位名）',
  /const cls='opt-box'\+\(id===wiz\.narrative\?' active':''\)\+\(n\.enabled\?'':' locked'\);/.test(ui));

/* --- P2a 班底漂移 --- */
ok('漂移四常量齐全（每点 0.6% / 回归 0.35 / 步长 6 / 上限 14）',
  /const SQUAD_DRIFT_PER_PT = 0\.006;/.test(lgs)
  &&/const SQUAD_DRIFT_REVERT = 0\.35;/.test(lgs)
  &&/const SQUAD_DRIFT_STEP   = 6;/.test(lgs)
  &&/const SQUAD_DRIFT_CAP    = 14;/.test(lgs));
ok('leagueStrength / createLeague 第 9 参 squadShift',
  /function leagueStrength\(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost, squadShift\)\{/.test(lgs)
  &&/function createLeague\(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost, squadShift\)\{/.test(lg)
  &&/clubBoost\|\|0, squadShift\|\|null\)/.test(lg));
ok('漂移只作用于非玩家队，且钳在 ±CAP 内',
  /const shiftPt = \(squadShift && i!==\+playerIdx\)/.test(lgs)
  &&/clamp\(Math\.round\(squadShift\[i\]\|\|0\), -SQUAD_DRIFT_CAP, SQUAD_DRIFT_CAP\)/.test(lgs));
ok('Raw 锚点含漂移（clubBoost 才是额外增量）',
  /const rawAtk = teamAtk, rawDef = teamDef;/.test(lgs));
ok('advanceSquadDrift / resetSquadShift / squadShiftOf 存在',
  /function advanceSquadDrift\(g\)\{/.test(eng)
  &&/function resetSquadShift\(g\)\{/.test(eng)
  &&/function squadShiftOf\(g\)\{/.test(eng));
ok('stable 档整段跳过漂移（一次 rnd 都不消耗）',
  /if\(!narrativeCfg\(gg\)\.squadDrift\)\{[\s\S]{0,140}for\(let i=0;i<20;i\+\+\) arr\[i\]=0;\s*\n\s*return arr;/.test(eng));
ok('advanceSeason：升降级清零，否则推进漂移',
  /if\(seasonSummary\.promoted\|\|seasonSummary\.relegated\) resetSquadShift\(G_\);\s*\n\s*else advanceSquadDrift\(G_\);/.test(eng));

/* --- P2b 伤病 --- */
ok('伤病常量齐全（预算 6 / 2~6 周 / 攻 −10% 守 +8% / 核心 45%）',
  /const INJURY_BUDGET_BASE = 6;/.test(eng)
  &&/const INJURY_WEEKS_MIN   = 2;/.test(eng)
  &&/const INJURY_WEEKS_MAX   = 6;/.test(eng)
  &&/const INJURY_ATK_HIT     = 0\.10;/.test(eng)
  &&/const INJURY_DEF_HIT     = 0\.08;/.test(eng)
  &&/const INJURY_CORE_RATE   = 0\.45;/.test(eng));
ok('医疗中心减灾参数（周数 ×0.7 / 幅度 ×0.8）',
  /const INJURY_MED_WEEKS   = 0\.7;/.test(eng)
  &&/const INJURY_MED_HIT     = 0\.8;/.test(eng));
ok('applyInjuries 从 Raw 重算（幂等，读档反复调不叠乘）',
  /function applyInjuries\(g\)\{/.test(eng)
  &&/baseAtkRaw/.test(eng.slice(eng.indexOf('function applyInjuries'),eng.indexOf('function advanceInjuries'))));
ok('advanceInjuries 预算制：概率 = 剩余预算 / 剩余周数',
  /const p=clamp\(gg\.injuryBudget\[i\]\/left,0,1\);/.test(eng)
  &&/if\(gg\.injuryBudget\[i\]<=0\) continue;/.test(eng));
ok('已在伤停的队不叠加新伤',
  /if\(list\[i\]&&list\[i\]\.weeks>0\) continue;/.test(eng));
ok('伤停只改球队基本盘，玩家 plAtk/plDef 不动',
  (function(){
    const s=eng.indexOf('function applyInjuries'), e=eng.indexOf('function advanceInjuries');
    const seg=eng.slice(s,e);
    return !/plAtk\s*=/.test(seg)&&!/plDef\s*=/.test(seg);
  })());
ok('stable 档伤停表清空并返回空数组',
  /if\(!narrativeCfg\(gg\)\.injuryEvents\)\{\s*\n\s*\/\*[^*]*\*\/\s*\n\s*gg\.injuries=\{\};\s*\n\s*return \[\];/.test(eng));
ok('applyWeekResult 在联赛结算之后推进伤停',
  (function(){
    const s=eng.indexOf('function applyWeekResult');
    const seg=eng.slice(s,s+4200);
    const a=seg.indexOf('leaguePlayRound'), b=seg.indexOf('advanceInjuries');
    return a>=0&&b>a;
  })());

/* --- P2c 冬窗 --- */
ok('冬窗常量：19 轮开 / 23 轮关 / 示好 1 次 / 要求 1 个 / 只受理补强加薪',
  /const WINTER_OPEN_ROUND  = 19;/.test(eng)
  &&/const WINTER_CLOSE_ROUND = 23;/.test(eng)
  &&/const APPROACHES_PER_WINTER = 1;/.test(eng)
  &&/const VOICE_BUDGET_WINTER   = 1;/.test(eng)
  &&/const WINTER_DEMAND_KINDS   = \['reinforce','payrise'\];/.test(eng));
ok('窗口口径读全局 viewRound（G.viewRound 只是存档快照）',
  /function marketRound\(g\)\{[\s\S]{0,220}if\(typeof viewRound==='number'\) return viewRound;/.test(eng));
ok('advanceSeason 开头把轮次指针归零（休赛期一定是夏窗）',
  (function(){
    const s=eng.indexOf('function advanceSeason');
    return /viewRound=0;\s*G_\.viewRound=0;/.test(eng.slice(s,s+900));
  })());
ok('recWindow 老档回落 summer', /function recWindow\(r\)\{ return \(r&&r\.win\)\|\|'summer'; \}/.test(eng));
ok('窗口判定全部升级为 (season, win) 双键',
  (eng.match(/r\.season===season&&recWindow\(r\)===win/g)||[]).length>=4
  &&/t\.season===season&&recWindow\(t\)===win/.test(eng));
ok('approachClub 冬窗准入拦截在掷骰之前',
  (function(){
    const s=eng.indexOf('function approachClub');
    const seg=eng.slice(s,s+1400);
    const a=seg.indexOf("reason:'windowClosed'"), b=seg.indexOf('rnd()');
    return a>=0&&(b<0||a<b);
  })());
ok('canDemand 冬窗只受理补强/加薪且在窗口期内',
  /if\(WINTER_DEMAND_KINDS\.indexOf\(kind\)<0\) return \{ok:false,reason:'winterKind'\};/.test(eng)
  &&/if\(!winterWindowOpen\(gg\)\) return \{ok:false,reason:'windowClosed'\};/.test(eng));
ok('冬窗办完事即关窗（示好两条返回路径 + 提要求）',
  (eng.match(/closeWinterWindow\(/g)||[]).length>=4);
ok('refreshClubStrength 赛季中段就地更新（不抹积分榜）',
  /if\(\(L\.round\|\|0\)>0\)\{/.test(eng)
  &&/me\.baseAtk=me\.baseAtkRaw\*\(1\+rb\);/.test(eng));
ok('冬窗转会补新东家「没有你」的前半程（临时摘掉球员份额）',
  /me\.plAtk=null; me\.plDef=null; me\.wTeam=1; me\.wPlayer=0;/.test(eng)
  &&/for\(let r=0;r<playedRounds&&r<G\.league\.schedule\.length;r\+\+\)\s*\n\s*leaguePlayRound\(G\.league,r,null\);/.test(eng)
  &&/Object\.assign\(me,keep\);/.test(eng));

/* --- UI / CSS 入口 --- */
ok('主界面冬窗宽幅磁贴（默认隐藏）',
  /id="tile-market" data-panel="ov-market" style="display:none"/.test(html)
  &&/class="tile t-market t-wide"/.test(html));
ok('冬窗面板 DOM 齐全',
  ['ov-market','mk-state','mk-note','mk-why','mk-choices','mk-log'].every(id=>html.includes('id="'+id+'"')));
ok('现状面板伤停块（默认隐藏）',
  /id="st-injury" style="display:none"/.test(html)
  &&html.includes('id="st-inj-count"')&&html.includes('id="st-inj-list"'));
ok('renderMarketTile / renderMarket / renderInjuryBlock 存在且已接线',
  /function renderMarketTile\(\)\{/.test(ui)&&/function renderMarket\(\)\{/.test(ui)
  &&/function renderInjuryBlock\(\)\{/.test(ui)
  &&/renderMarketTile\(\);/.test(ui)&&/renderInjuryBlock\(\);/.test(ui)
  &&/id==='ov-market'\) renderMarket\(\)/.test(ui));
ok('伤停播报：过场行 + 自动模拟 toast + 普通周 toast',
  /function injuryNewsBrief\(g\)\{/.test(ui)
  &&/simCineRow\('inj'/.test(ui)
  &&/const SIM_T_INJURY=700;/.test(ui));
ok('injuryNewsBrief 零 RNG（只读 injuryNews + 纯排序）',
  (function(){
    const s=ui.indexOf('function injuryNewsBrief'), e=ui.indexOf('function settleMatchWith');
    const seg=ui.slice(s,e);
    return !/rnd\(\)|ri\(|pick\(/.test(seg)&&/narrativeCfg\(gg\)\.injuryEvents/.test(seg);
  })());
ok('CSS 新类齐全（磁贴 / 面板 / 伤停块 / 过场行）',
  ['.tile.t-market','.mk-cover','.mk-badge','.mk-txt','.mk-head','.mk-state','.mk-note',
   '.mk-why','.mk-choices','.mk-choice','.mk-tag','.mk-log','.mk-log-title','.mk-log-row',
   '.mk-res','.st-injury','.st-inj-head','.st-inj-list','.st-inj-row','.st-inj-note',
   '.sim-row.inj'].every(c=>css.includes(c)));
ok('冬窗磁贴沿用宽幅格范式（横贯整行 + aspect-ratio:auto）',
  /\.tile\.t-wide\{grid-column:1\/-1;aspect-ratio:auto/.test(css));
ok('P2 新增文案零 emoji',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
    eng.slice(eng.indexOf('1205.0 P2a'),eng.indexOf('function newGame'))));

/* ---------- 引擎沙箱 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};
ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

/* 开一季（真实路径：训练 + 比赛 + 周结算），停在第 stopAt 轮。
   narr 传 null 表示不传第 8 参。返回 JSON 字符串。 */
const SEASON=`(function(narr,seed,stopAt,tier,idx){
  newGame('D','前锋','genius','tech','poacher','none',seed,narr);
  G.clubTier=tier==null?1:tier; G.clubIdx=idx==null?8:idx; G.roleId='key';
  G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
  fixtures=genFixture(G); viewRound=0;
  const stop=stopAt==null?38:stopAt;
  for(let r=0;r<stop;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    G.fitness=fitMax(G);
  }
  updateValue(G);
  return JSON.stringify({rng:G.rngState,ca:calcCA(G),round:viewRound,
    shift:G.squadShift,inj:Object.keys(G.injuries||{}).length,
    news:(G.injuryNews||[]).length});
})`;

/* ---------- B 章 · stable 零影响 ---------- */
console.log('\n-- B stable 零影响 --');
{
  const a=JSON.parse(run(`${SEASON}(null,20260407,38,1,8)`));
  const b=JSON.parse(run(`${SEASON}('stable',20260407,38,1,8)`));
  ok('stable 与不传参数整季逐比特一致（含训练+比赛+周结算）',
    JSON.stringify(a)===JSON.stringify(b), `rng ${a.rng} / ${b.rng}`);
  ok('stable 整季班底偏移恒为全 0',
    a.shift.every(v=>v===0), JSON.stringify(a.shift.slice(0,6)));
  ok('stable 整季伤停表恒空、无伤停播报',
    a.inj===0&&a.news===0, `inj ${a.inj} / news ${a.news}`);
}
ok('stable 档 advanceSquadDrift 不消耗 RNG',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState; advanceSquadDrift(G);
    return G.rngState===r0 && G.squadShift.every(v=>v===0);
  })()`)===true);
ok('stable 档 advanceInjuries 不消耗 RNG 且返回空',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState; const f=advanceInjuries(G,38);
    return G.rngState===r0 && f.length===0 && Object.keys(G.injuries).length===0;
  })()`)===true);
ok('stable 档 applyInjuries 幂等且不改任何队的攻防',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const before=G.league.teams.map(t=>t.atk+'/'+t.def).join(',');
    applyInjuries(G); applyInjuries(G); applyInjuries(G);
    return G.league.teams.map(t=>t.atk+'/'+t.def).join(',')===before;
  })()`)===true);
ok('stable 档 injuryReport 恒空（现状面板整块隐藏）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    advanceInjuries(G,20); return injuryReport(G).length;
  })()`)===0);
ok('不传 squadShift 建表与 1204.x 逐比特一致（第 9 参向后兼容）',
  run(`(function(){
    const a=leagueStrength(1,null,null,null,false,null,null,0);
    const b=leagueStrength(1,null,null,null,false,null,null,0,null);
    return JSON.stringify(a)===JSON.stringify(b);
  })()`)===true);
ok('stable 档冬窗预览零 RNG（winterInfo / canDemand / approachesLeftOf）',
  run(`(function(){
    ${SEASON}('stable',20260407,20,1,8);
    const r0=G.rngState;
    winterInfo(G); canDemand(G,'reinforce'); canDemand(G,'payrise');
    approachesLeftOf(G); demandCapOf(G); demandTriedOf(G);
    return G.rngState===r0;
  })()`)===true);

/* ---------- C 章 · drama 真实生效 ---------- */
console.log('\n-- C drama 真实生效 --');
{
  const d=JSON.parse(run(`${SEASON}('drama',20260407,38,1,8)`));
  ok('drama 开档不再回落 stable',
    run(`(function(){newGame('D','前锋','genius','tech','poacher','none',7,'drama');return G.narrative;})()`)==='drama');
  ok('drama 整季确实产生伤停（预算制 6 次/队/季）',
    d.inj>0||d.news>0, `季末在伤 ${d.inj} 队`);
}
ok('drama 班底漂移推进后非零、有界、玩家队恒 0',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',2026,'drama');
    G.clubIdx=8;
    for(let s=0;s<6;s++) advanceSquadDrift(G);
    const arr=G.squadShift;
    return arr[8]===0
      && arr.some((v,i)=>i!==8&&v!==0)
      && arr.every(v=>Math.abs(v)<=SQUAD_DRIFT_CAP);
  })()`)===true);
{
  const st=JSON.parse(run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',31337,'drama');
    G.clubIdx=8;
    let sum=0,n=0,mx=0;
    for(let s=0;s<30;s++){
      advanceSquadDrift(G);
      G.squadShift.forEach((v,i)=>{ if(i!==8){ sum+=Math.abs(v); n++; mx=Math.max(mx,Math.abs(v)); } });
    }
    return JSON.stringify({avg:+(sum/n).toFixed(2),max:mx});
  })()`));
  ok('漂移稳态均值 ≤7 CA（约 ±4.2%，半个集团档以内）', st.avg<=7, `avg ${st.avg} / max ${st.max}`);
  ok('漂移 30 季极值不超硬上限 14', st.max<=14, String(st.max));
}
{
  const dr=JSON.parse(run(`(function(){
    const base=leagueStrength(1,null,null,null,false,null,null,0,null);
    const shifted=leagueStrength(1,null,null,null,false,null,null,0,new Array(20).fill(SQUAD_DRIFT_CAP));
    let worst=0;
    for(let i=0;i<base.length;i++) worst=Math.max(worst,Math.abs(shifted[i].atk/base[i].atk-1));
    return JSON.stringify({worst:+(worst*100).toFixed(2)});
  })()`));
  ok('满幅漂移的攻防变动 ≤9%', dr.worst<=9, dr.worst+'%');
}
ok('伤停确实削弱球队进攻、抬高失球（atk<1 / def>1）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',555,'drama');
    G.injuries={3:{weeks:4,core:true,atk:0.10,def:0.08,name:'X',week:1}};
    const m=injuryMulOf(G,3);
    return m.atk<1 && m.def>1;
  })()`)===true);
ok('核心伤停幅度是轮换的两倍',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',555,'drama');
    G.injuries={3:{weeks:4,core:true,atk:0.10,def:0.08},4:{weeks:4,core:false,atk:0.05,def:0.04}};
    const a=injuryMulOf(G,3), b=injuryMulOf(G,4);
    return Math.abs((1-a.atk)-(1-b.atk)*2)<1e-9;
  })()`)===true);
{
  const med=JSON.parse(run(`(function(){
    function trial(med){
      newGame('D','前锋','genius','tech','poacher','none',808,'drama');
      G.clubIdx=8; G.medicalTier=med;
      let wk=0,hit=0,n=0;
      for(let w=0;w<38;w++){
        const f=advanceInjuries(G,38-w);
        f.forEach(r=>{ if(r.idx===8){ wk+=r.weeks; hit+=r.atk; n++; } });
      }
      return n?{wk:+(wk/n).toFixed(2),hit:+(hit/n).toFixed(4),n}:{wk:0,hit:0,n:0};
    }
    return JSON.stringify({noMed:trial(0),med:trial(1)});
  })()`));
  ok('医疗中心确实降低本队伤停周数与幅度',
    med.noMed.n>0&&med.med.n>0&&med.med.wk<med.noMed.wk&&med.med.hit<med.noMed.hit,
    `无医疗 ${med.noMed.wk}周/${med.noMed.hit} → 有医疗 ${med.med.wk}周/${med.med.hit}`);
}
{
  const bud=JSON.parse(run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',1234,'drama');
    let total=0, late=0;
    for(let w=0;w<38;w++){
      const f=advanceInjuries(G,38-w);
      total+=f.length; if(w>=32) late+=f.length;
    }
    return JSON.stringify({total,late});
  })()`));
  ok('整季伤停总量在预算量级（20 队 × 6 = 120 上限）',
    bud.total>0&&bud.total<=120, `${bud.total} 次`);
  ok('最后 6 周伤停占比 ≤25%（预算制不尾部爆发）',
    bud.total===0||bud.late/bud.total<=0.25, `末段 ${bud.late}/${bud.total}`);
}
/* 预算制的真实不变量：**新增伤停次数 + 剩余预算 = 初始预算**（每队守恒）。
   注意预算不会被 100% 用完 —— 「已在伤停的队不叠加」这条规则会让
   末段仍在伤的队跳过掷骰，留下一点未用预算。这是设计意图（同一支队
   不该同时躺两个伤员），不是缺陷。守恒式才是该锁的东西。 */
{
  const cons=JSON.parse(run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',1234,'drama');
    const used={};
    for(let w=0;w<38;w++) advanceInjuries(G,38-w).forEach(r=>{ used[r.idx]=(used[r.idx]||0)+1; });
    let bad=0, leftover=0, over=0;
    for(let i=0;i<20;i++){
      const u=used[i]||0, left=G.injuryBudget[i]||0;
      if(u+left!==INJURY_BUDGET_BASE) bad++;
      if(u>INJURY_BUDGET_BASE) over++;
      leftover+=left;
    }
    return JSON.stringify({bad,leftover,over});
  })()`));
  ok('20 队全部守恒（无超支、无凭空伤停）', cons.bad===0&&cons.over===0, JSON.stringify(cons));
  ok('未用预算量级合理（≤20，即平均每队 ≤1 次因在伤跳过）',
    cons.leftover<=20, `残留 ${cons.leftover}`);
}
ok('玩家本人永不伤停：伤停不改 plAtk/plDef/属性/体能',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    G.clubIdx=8;
    const me=G.league.teams[8];
    const snap={pa:me.plAtk,pd:me.plDef,attr:JSON.stringify(G.attr),fit:G.fitness};
    G.injuries={8:{weeks:6,core:true,atk:0.10,def:0.08,name:'X',week:1}};
    applyInjuries(G);
    const me2=G.league.teams[8];
    return me2.plAtk===snap.pa && me2.plDef===snap.pd
      && JSON.stringify(G.attr)===snap.attr && G.fitness===snap.fit;
  })()`)===true);
ok('applyInjuries 幂等：连调三次结果一致（读档安全）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    G.injuries={3:{weeks:4,core:true,atk:0.10,def:0.08},8:{weeks:2,core:false,atk:0.05,def:0.04}};
    applyInjuries(G);
    const a=G.league.teams.map(t=>t.atk.toFixed(6)+'/'+t.def.toFixed(6)).join(',');
    applyInjuries(G); applyInjuries(G);
    const b=G.league.teams.map(t=>t.atk.toFixed(6)+'/'+t.def.toFixed(6)).join(',');
    return a===b;
  })()`)===true);
ok('injuryReport 确定性：连调两次不消耗 RNG',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    advanceInjuries(G,20);
    const r0=G.rngState; const a=JSON.stringify(injuryReport(G));
    const b=JSON.stringify(injuryReport(G));
    return a===b && G.rngState===r0;
  })()`)===true);
ok('drama 同 seed 整季完全可复现',
  run(`(function(){
    const a=${SEASON}('drama',60606,38,1,8);
    const b=${SEASON}('drama',60606,38,1,8);
    return a===b;
  })()`)===true);

/* ---------- D 章 · 冬窗规则 ---------- */
console.log('\n-- D 冬窗规则 --');
ok('第 18 轮未开窗 / 第 19 轮开窗 / 第 23 轮关窗',
  run(`(function(){
    const out=[];
    [18,19,22,23].forEach(r=>{
      ${SEASON}('drama',20260407,r,1,8);
      out.push(winterWindowOpen(G)?1:0);
    });
    return out.join(',');
  })()`)==='0,1,1,0');
ok('winterInfo.phase 四态正确（before/open/used/closed）',
  run(`(function(){
    const out=[];
    [10,20,24].forEach(r=>{
      ${SEASON}('drama',20260407,r,1,8);
      out.push(winterInfo(G).phase);
    });
    ${SEASON}('drama',20260407,20,1,8);
    closeWinterWindow(G); out.push(winterInfo(G).phase);
    return out.join(',');
  })()`)==='before,open,closed,used');
ok('stable 档也开冬窗（窗口是时间表，不是叙事特权）',
  run(`(function(){
    ${SEASON}('stable',20260407,20,1,8);
    return winterWindowOpen(G)===true && winterInfo(G).approachesLeft===1;
  })()`)===true);
ok('夏窗示好 3 次 / 冬窗 1 次',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',7,'drama');
    viewRound=0; G.league.round=0;
    const summer=approachesLimit(G);
    ${SEASON}('drama',20260407,20,1,8);
    return summer+'/'+approachesLimit(G);
  })()`)==='3/1');
ok('夏窗要求上限 2 / 冬窗 1',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',7,'drama');
    viewRound=0; G.league.round=0;
    const summer=demandCapOf(G);
    ${SEASON}('drama',20260407,20,1,8);
    return summer+'/'+demandCapOf(G);
  })()`)==='2/1');
ok('冬窗拒收战术倾斜与设施改善（winterKind）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.salary=1; G.voiceOverride=null;
    return canDemand(G,'tactics').reason+'/'+canDemand(G,'facility').reason;
  })()`)==='winterKind/winterKind');
ok('窗口期外示好被拦（windowClosed），且不消耗 RNG 与机会',
  run(`(function(){
    ${SEASON}('drama',20260407,10,1,8);
    const r0=G.rngState, n0=(G.approachLog||[]).length;
    const r=approachClub(G,1,3);
    return r.reason==='windowClosed' && G.rngState===r0 && (G.approachLog||[]).length===n0;
  })()`)===true);
{
  const two=JSON.parse(run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    const a=approachClub(G,1,3);
    const b=approachClub(G,1,4);
    return JSON.stringify({first:a.ok,second:b.reason,used:G.winterUsed});
  })()`));
  ok('冬窗示好一次即关窗（第二次被拒 + winterUsed）',
    two.first===true&&(two.second==='windowClosed'||two.second==='noChance')&&two.used===true,
    JSON.stringify(two));
}
ok('冬窗提要求后禁止示好（窗口互斥，双键生效）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.demandLog=[{season:G.season,win:'winter',kind:'reinforce',granted:false,name:'补强',chance:50}];
    return demandMadeThisWindow(G)===true && approachClub(G,1,3).reason==='demandMade';
  })()`)===true);
ok('夏窗记录不污染冬窗（双键隔离）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.demandLog=[{season:G.season,win:'summer',kind:'reinforce',granted:true,name:'补强',chance:50}];
    G.approachLog=[{key:'1:3',club:'X',interest:70,offer:false,season:G.season,win:'summer'}];
    return demandMadeThisWindow(G)===false
      && demandGrantedCount(G)===0
      && approachesLeftOf(G)===1
      && winterWindowOpen(G)===true;
  })()`)===true);
ok('老档记录无 win → 视为夏窗，不占冬窗额度',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.demandLog=[{season:G.season,kind:'reinforce',granted:true,name:'补强',chance:50}];
    return recWindow(G.demandLog[0])==='summer' && demandGrantedCount(G)===0;
  })()`)===true);
ok('冬窗补强不抹积分榜与已踢轮次',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    const L=G.league;
    const round0=L.round, pts0=L.teams.map(t=>t.pts).join(','), sched=L.schedule.length;
    const shift0=JSON.stringify(G.squadShift);
    G.clubBoost=(G.clubBoost||0)+6;
    refreshClubStrength(G);
    return G.league===L && G.league.round===round0
      && G.league.teams.map(t=>t.pts).join(',')===pts0
      && G.league.schedule.length===sched
      && JSON.stringify(G.squadShift)===shift0;
  })()`)===true);
ok('冬窗补强确实抬高本队攻防（努力有确定回报）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    const me=G.league.teams[G.clubIdx];
    const a0=me.baseAtk, d0=me.baseDef;
    G.clubBoost=(G.clubBoost||0)+8;
    refreshClubStrength(G);
    const me2=G.league.teams[G.clubIdx];
    return me2.baseAtk>a0 && me2.baseDef<d0;
  })()`)===true);
{
  const mv=JSON.parse(run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    const before=G.league.round;
    G.offers=[{kind:'approach',tier:1,clubIdx:3,club:clubName(1,3),salary:80,years:3,
      interest:85,role:'key',win:'winter'}];
    let err=null; try{ acceptOffer(0); }catch(e){ err=String(e&&e.message||e); }
    return JSON.stringify({err,round:G.league?G.league.round:-1,vr:viewRound,
      mid:G.midSeasonTransfer,before:before,club:G.clubIdx});
  })()`));
  ok('冬窗转会无异常且新联赛已补到第 20 轮',
    !mv.err&&mv.round===20&&mv.vr===20&&mv.mid===20&&mv.club===3, JSON.stringify(mv));
}
ok('冬窗转会不清零个人赛季数据（同季累计）',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    const g0=G.seasonStats.goals, a0=G.seasonStats.apps;
    G.offers=[{kind:'approach',tier:1,clubIdx:3,club:clubName(1,3),salary:80,years:3,
      interest:85,role:'key',win:'winter'}];
    acceptOffer(0);
    return G.seasonStats.goals===g0 && G.seasonStats.apps===a0 && g0>0;
  })()`)===true);
/* 关键对照（端到端）：新东家的前 20 轮必须是「没有你」踢出来的。
   做法 —— 走真实 acceptOffer，记下它内部的 rng 起点，再从同一起点
   建一张**整表无球员**（playerIdx=-1）的联赛跑同样 20 轮。
   两路第 3 号队的 pts/gf/ga 必须逐个相等。
   注意不能拿「有玩家的联赛」当路 A 来比 —— 8 号球员会改变 3 号队
   对手的赛果，两路本来就该不同。唯一正确的基线是「谁都没有球员」。
   若补赛程时忘了摘份额，新东家会吃到玩家加成，这条立刻 FAIL。 */
{
  const e2e=JSON.parse(run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    /* 记下转会前的随机流与联赛建表参数，供基线复现 */
    G.offers=[{kind:'approach',tier:1,clubIdx:3,club:clubName(1,3),salary:80,years:3,
      interest:85,role:'key',win:'winter'}];
    /* acceptOffer 内部会 createLeague（消耗 RNG），所以基线必须
       从**同一 rng 起点**出发、用同样的建表调用，再跑 20 轮。 */
    const rBefore=G.rngState;
    const caNow=calcCA(G);
    acceptOffer(0);
    const mine=G.league.teams[3];
    const got={pts:mine.pts,gf:mine.gf,ga:mine.ga};
    /* 基线：同 rng 起点，建一张「3 号位是纯 AI」的表（playerIdx=-1），
       其余参数与 acceptOffer 内部一致（clubBoost=0 / 全 0 漂移） */
    G.rngState=rBefore;
    const LB=createLeague(1,-1,null,null,false,null,null,0,new Array(20).fill(0));
    for(let r=0;r<20;r++) leaguePlayRound(LB,r,null);
    const base={pts:LB.teams[3].pts,gf:LB.teams[3].gf,ga:LB.teams[3].ga};
    return JSON.stringify({got,base,caNow});
  })()`));
  ok('冬窗转会：新东家前半程 = 纯 AI 基线（不凭空吃玩家加成）',
    JSON.stringify(e2e.got)===JSON.stringify(e2e.base), JSON.stringify(e2e));
}
ok('冬窗关窗后 canDemand 一律 windowClosed',
  run(`(function(){
    ${SEASON}('drama',20260407,24,1,8);
    return canDemand(G,'reinforce').reason+'/'+canDemand(G,'payrise').reason;
  })()`)==='windowClosed/windowClosed');
ok('退役后冬窗不开',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.retired=true; return winterWindowOpen(G);
  })()`)===false);

/* ---------- E 章 · 存档兼容 ---------- */
console.log('\n-- E 存档兼容 --');
{
  const mig=JSON.parse(run(`(function(){
    const base={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500};
    const mk=o=>migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),o||{}));
    const a=mk({});
    const b=mk({narrative:'drama'});
    const c=mk({narrative:'brutal'});
    const d=mk({narrative:'drama',squadShift:[99,-99,1.7],injuries:{3:{weeks:0}}});
    return JSON.stringify({
      aNarr:a.narrative, aShift:a.squadShift.length, aShiftZero:a.squadShift.every(v=>v===0),
      aInj:Object.keys(a.injuries).length, aWinter:a.winterUsed, aMid:a.midSeasonTransfer,
      bNarr:b.narrative, cNarr:c.narrative,
      dShiftLen:d.squadShift.length, dClamp:d.squadShift.every(v=>Math.abs(v)<=SQUAD_DRIFT_CAP)
    });
  })()`));
  ok('老档无 narrative → stable，且新字段全部兜底',
    mig.aNarr==='stable'&&mig.aShift===20&&mig.aShiftZero&&mig.aInj===0
    &&mig.aWinter===false&&mig.aMid===0, JSON.stringify(mig));
  ok('老档写着 drama → 保留（已实装）', mig.bNarr==='drama');
  ok('老档写着 brutal → 回落 stable（仍未实装）', mig.cNarr==='stable');
  ok('脏 squadShift 被补长并钳到 ±14', mig.dShiftLen===20&&mig.dClamp);
}
ok('stable 老档即便带着伤停也会被清空',
  run(`(function(){
    const S=migrateSave({attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500,
      narrative:'stable',injuries:{3:{weeks:5,core:true,atk:0.1,def:0.08}},
      injuryBudget:{3:2},injuryNews:[{idx:3}],squadShift:new Array(20).fill(9)});
    return Object.keys(S.injuries).length===0 && S.injuryNews.length===0
      && S.squadShift.every(v=>v===0);
  })()`)===true);
ok('三类历史记录缺失 win 一律补 summer',
  run(`(function(){
    const S=migrateSave({attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500,
      narrative:'drama',
      approachLog:[{key:'1:3',club:'X',interest:70}],
      demandLog:[{season:3,kind:'reinforce',granted:true}],
      transferHistory:[{season:2,tier:1,clubIdx:3}]});
    return S.approachLog[0].win==='summer' && S.demandLog[0].win==='summer'
      && S.transferHistory[0].win==='summer';
  })()`)===true);
ok('drama 存档往返：漂移与伤停原样保留',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    advanceSquadDrift(G);
    const shift=JSON.stringify(G.squadShift), inj=JSON.stringify(G.injuries);
    const S=migrateSave(JSON.parse(JSON.stringify(G)));
    return JSON.stringify(S.squadShift)===shift && JSON.stringify(S.injuries)===inj
      && S.narrative==='drama';
  })()`)===true);
ok('midSeasonTransfer 被钳在 0~38',
  run(`(function(){
    const base={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500,
      narrative:'drama'};
    const a=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{midSeasonTransfer:999}));
    const b=migrateSave(Object.assign(JSON.parse(JSON.stringify(base)),{midSeasonTransfer:-5}));
    return a.midSeasonTransfer<=38 && b.midSeasonTransfer>=0;
  })()`)===true);

/* ---------- F 章 · UI 实调（DOM 桩，抓「点了没反应」） ----------
   与 cup-ui-1203 同一套桩：把 HTML 里所有 id 建成元素，加载真实 ui.js，
   调真实渲染函数，检查容器有没有被写入。stable 与 drama 各跑一遍 ——
   stable 必须「整块隐藏、一行不加」，drama 必须「真的显示出来」。 */
console.log('\n-- F UI 实调 --');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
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
      set innerHTML(v){this._html=String(v); if(this._html==='') this.children.length=0;},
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
      querySelectorAll:()=>[],addEventListener:()=>{},
      setAttribute:(k,v)=>{el.dataset[k]=String(v);},
      getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,
      removeAttribute:k=>{delete el.dataset[k];},
      focus:()=>{},blur:()=>{},click:()=>{if(el.onclick)el.onclick({target:el});},
      closest:()=>null,scrollTop:0,getContext:()=>null
    };
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{ els[id]=mkEl(id); });
  ['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{ if(!els[id]) els[id]=mkEl(id); });
  uctx.document={
    getElementById:id=>els[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],
    createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')
  };
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  uctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
    .map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);

  /* 推进到第 20 轮（冬窗开着），narr 决定档位 */
  const TO20=`(function(narr){
    newGame('UI','前锋','genius','tech','poacher','none',20260407,narr);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<20;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.pendingReport=null; G.fitness=fitMax(G);
    }
    updateValue(G);
  })`;

  /* --- stable：冬窗条照常出现（窗口是时间表），伤停块必须隐藏 --- */
  let e1=null;
  try{ urun(`${TO20}('stable'); renderMarketTile(); renderMarket(); renderInjuryBlock();`); }
  catch(e){ e1=e.message; }
  ok('stable 档三个渲染函数无异常', !e1, e1||'');
  ok('stable 冬窗磁贴显示（窗口对所有档位开放）',
    els['tile-market'].style.display!=='none', String(els['tile-market'].style.display));
  ok('stable 伤停块隐藏（名单恒空）',
    els['st-injury'].style.display==='none', String(els['st-injury'].style.display));
  ok('stable 伤停播报为空字符串', urun('injuryNewsBrief(G)')==='');

  /* --- drama：伤停块必须真的有内容 --- */
  let e2=null;
  try{ urun(`${TO20}('drama'); renderMarketTile(); renderMarket(); renderInjuryBlock();`); }
  catch(e){ e2=e.message; }
  ok('drama 档三个渲染函数无异常', !e2, e2||'');
  const injHtml=els['st-inj-list'].innerHTML;
  const mineCnt=urun('injuryReport(G).filter(r=>r.mine).length');
  ok('drama 本队有伤停时名单块显示并写入内容',
    mineCnt===0||(els['st-injury'].style.display!=='none'&&injHtml.includes('st-inj-row')),
    `本队伤停 ${mineCnt} 人`);
  ok('伤停文案讲清「伤的是队友不是你」',
    mineCnt===0||injHtml.includes('伤的是队友'), '');
  ok('drama 伤停播报非空（本周有新增时）',
    urun('(G.injuryNews||[]).length===0 || injuryNewsBrief(G).length>0')===true);

  /* --- 冬窗面板：两张选择卡 + 状态头 --- */
  ok('冬窗面板写入状态头', els['mk-state'].textContent.length>0, els['mk-state'].textContent);
  ok('冬窗面板渲染两张选择卡（走 / 留）',
    els['mk-choices'].children.length===2, String(els['mk-choices'].children.length));
  ok('两张卡都是可点 button 且带 onclick',
    els['mk-choices'].children.every(c=>typeof c.onclick==='function'));
  ok('冬窗说明写入处境文案', els['mk-why'].textContent.includes('半程'), els['mk-why'].textContent.slice(0,24));

  /* --- 关窗后：磁贴隐藏、面板转已关窗 --- */
  urun('viewRound=24; renderMarketTile(); renderMarket();');
  ok('第 24 轮磁贴隐藏', els['tile-market'].style.display==='none');
  ok('第 24 轮面板显示已关窗', els['mk-state'].textContent==='已关窗', els['mk-state'].textContent);
  ok('关窗后两张卡都禁用',
    els['mk-choices'].children.every(c=>c.disabled===true));

  /* --- 办完事：磁贴留在主屏但显示「已办」 --- */
  urun(`${TO20}('drama'); closeWinterWindow(G); renderMarketTile(); renderMarket();`);
  ok('已办窗口磁贴仍显示（不凭空消失）', els['tile-market'].style.display!=='none');
  ok('已办窗口角标写「已办」', els['tile-market-left'].textContent==='已办', els['tile-market-left'].textContent);
  ok('已办徽标带 used 类', els['tile-market-badge']._cls.has('used'));

  /* --- 创建流程：drama 可选、brutal 置灰 --- */
  urun("wiz.narrative='drama'; renderNarrList();");
  const nh=els['narr-list'].innerHTML;
  ok('叙事列表：drama 不带 locked', !/opt-box locked" data-id="drama"/.test(nh));
  ok('叙事列表：brutal 仍带 locked', /opt-box locked" data-id="brutal"/.test(nh));
  ok('叙事说明区展示 drama 描述', els['narr-desc'].innerHTML.includes('冬季转会窗'));
  ok('drama 可作为有效选择推进向导', urun('wiz.step=5; wizNextEnabled()')===true);
  urun("wiz.narrative='brutal';");
  ok('brutal 不可推进向导', urun('wizNextEnabled()')===false);
}

console.log(`\n==== drama-1205: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);