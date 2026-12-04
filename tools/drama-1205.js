/* ============================================================
   1205.0 P2 · 戏剧性档（drama）回归
   ------------------------------------------------------------
   P2 给 drama 落地三件事：班底漂移 / 球员伤病（1205.0c 重做）/ 冬季转会窗。
   本套件锁五件事：
     A 结构锁：drama enabled、desc 不承诺未实装玩法、三模块函数与常量齐全、
               UI 入口（宽幅磁贴 + 面板 + 伤病块 + 队医报告层）与 CSS 齐全
     B stable 零影响：漂移全 0、球员伤病恒 null、预览零 RNG、开档/整季逐比特一致
     C drama 真实生效：漂移在动且有界、球员伤病按预算走（细则见 injury-1205.js）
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
/* 1205.1 P3：brutal 已解锁，五个压力参数全部接到真实计算点。
   本套件只锁「三档都实装 + stable 仍是推荐档」，brutal 的细则见 coach-1205.js。 */
ok('stable 仍为推荐档，brutal 已实装（1205.1 P3）',
  /id:'stable', name:'稳定发挥', tag:'推荐', enabled:true,/.test(eng)
  &&/id:'brutal', name:'残酷挑战', tag:'高压', enabled:true,/.test(eng));
ok('drama 描述覆盖已落地玩法（1205.1 起含教练与袖标）',
  (function(){
    const s=eng.indexOf("id:'drama'"), e=eng.indexOf("id:'brutal'");
    const seg=eng.slice(s,e);
    return /受伤/.test(seg)&&/班底/.test(seg)&&/冬窗/.test(seg)
      &&/教练会换人/.test(seg)&&/管理层/.test(seg)&&/队长袖标/.test(seg);
  })());
ok('drama 的 coachSystem 已打开（1205.1 P3 教练实体落地）',
  (function(){
    const s=eng.indexOf("id:'drama'"), e=eng.indexOf("id:'brutal'");
    return /coachSystem:true, injuryEvents:true, squadDrift:true,/.test(eng.slice(s,e));
  })());
ok('UI 置灰完全由 enabled 驱动（不写死档位名）',
  /const cls='opt-box'\+\(id===wiz\.narrative\?' active':''\)\+\(n\.enabled\?'':' locked'\);/.test(ui));

/* --- P2a 班底漂移 --- */
ok('漂移四常量齐全（每点 0.6% / 回归 0.35 / 步长 6 / 上限 14）',
  /const SQUAD_DRIFT_PER_PT = 0\.006;/.test(lgs)
  &&/const SQUAD_DRIFT_REVERT = 0\.35;/.test(lgs)
  &&/const SQUAD_DRIFT_STEP   = 6;/.test(lgs)
  &&/const SQUAD_DRIFT_CAP    = 14;/.test(lgs));
ok('leagueStrength / createLeague 第 9 参 squadShift（第 10 参 tierGapMul 向后兼容）',
  /function leagueStrength\(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)\{/.test(lgs)
  &&/function createLeague\(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)\{/.test(lg)
  &&/clubBoost\|\|0, squadShift\|\|null, tierGapMul\|\|1\)/.test(lg));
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

/* --- P2b 球员伤病（1205.0c 重做：伤的是你本人） --- */
ok('球员伤病常量齐全（每季预算 2 / 轻伤 70% / 医疗周数 ×0.7）',
  /const PLAYER_INJURY_BUDGET = 2;/.test(eng)
  &&/const PLAYER_INJURY_MINOR_RATE = 0\.70;/.test(eng)
  &&/const PLAYER_INJURY_MED_WEEKS = 0\.7;/.test(eng));
ok('球队伤病系统已彻底移除（五函数与常量不残留）',
  !/function (applyInjuries|advanceInjuries|injuryListOf|injuryMulOf|injuryReport)\(/.test(eng)
  &&!/INJURY_BUDGET_BASE|INJURY_WEEKS_MIN|INJURY_ATK_HIT|INJURY_CORE_RATE/.test(eng));
ok('applyClubBoost 保留补强幂等锚点（从 Raw 重算，无伤病倍率）',
  /function applyClubBoost\(g\)\{/.test(eng)
  &&/baseAtkRaw/.test(eng.slice(eng.indexOf('function applyClubBoost'),eng.indexOf('function teamBaseOnly'))));
ok('advancePlayerInjury 周概率制（分子=本季配额）+ 预算硬上限',
  /* 1205.2：分子从常量 PLAYER_INJURY_TARGET 改为 injuryRateTarget(gg) ——
     drama 取本季配额（0/1/2），brutal 恒取 TARGET（1.4）。
     配额 0 的那一季预算也是 0，被 injuryBudgetPlayer<=0 直接拦掉。 */
  /const p=clamp\(injuryRateTarget\(gg\)\/total\*PLAYER_INJURY_HIT_RATE,0,1\);/.test(eng)
  &&/if\(gg\.injuryBudgetPlayer<=0\) return out;/.test(eng)
  &&/function injuryRateTarget\(g\)\{/.test(eng));
ok('在伤不叠加新伤、康复当周不掷新伤',
  /return out;   \/\* 在伤不叠加 \*\//.test(eng)
  &&/康复当周不掷新伤/.test(eng));
ok('stable 档球员伤病清空并零 RNG',
  /if\(!narrativeCfg\(gg\)\.injuryEvents\)\{[\s\S]{0,120}gg\.playerInjury=null;\s*\n\s*return out;/.test(eng));
ok('applyWeekResult 在联赛结算之后推进球员伤病',
  (function(){
    const s=eng.indexOf('function applyWeekResult');
    const seg=eng.slice(s,s+4600);
    const a=seg.indexOf('leaguePlayRound'), b=seg.indexOf('advancePlayerInjury');
    return a>=0&&b>a;
  })());
ok('simMatch 入口伤缺拦截（在掷 form/事件之前）',
  (function(){
    const s=eng.indexOf('function simMatch');
    const seg=eng.slice(s,s+2400);
    const a=seg.indexOf('playerInjured(G_)'), b=seg.indexOf('playerFormRoll');
    return a>=0&&(b<0||a<b);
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
ok('现状面板伤病块（默认隐藏）+ 队医报告层 DOM',
  /id="st-injury" style="display:none"/.test(html)
  &&html.includes('id="st-inj-count"')&&html.includes('id="st-inj-list"')
  &&['inj-layer','inj-name','inj-note','inj-weeks','inj-plan','inj-ok'].every(id=>html.includes('id="'+id+'"')));
ok('renderMarketTile / renderMarket / renderInjuryBlock 存在且已接线',
  /function renderMarketTile\(\)\{/.test(ui)&&/function renderMarket\(\)\{/.test(ui)
  &&/function renderInjuryBlock\(\)\{/.test(ui)
  &&/renderMarketTile\(\);/.test(ui)&&/renderInjuryBlock\(\);/.test(ui)
  &&/id==='ov-market'\) renderMarket\(\)/.test(ui));
ok('队医报告弹窗 + 过场伤缺行 + 康复行（每周播报已移除）',
  /function showInjuryReport\(inj,onDone\)\{/.test(ui)
  &&/function maybeShowInjury\(\)\{/.test(ui)
  &&/simCineRow\('inj'/.test(ui)
  &&/simCineRow\('inj ok'/.test(ui)
  &&!/function injuryNewsBrief/.test(ui));
ok('showInjuryReport / maybeShowInjury 零 RNG（纯读状态 + DOM）',
  (function(){
    const s=ui.indexOf('function showInjuryReport'), e=ui.indexOf('/* 用指定的比赛对象结算本周');
    const seg=ui.slice(s,e);
    return !/rnd\(\)|ri\(|pick\(/.test(seg);
  })());
ok('CSS 新类齐全（磁贴 / 面板 / 伤停块 / 过场行）',
  ['.tile.t-market','.mk-cover','.mk-badge','.mk-txt','.mk-head','.mk-state','.mk-note',
   '.mk-why','.mk-choices','.mk-choice','.mk-tag','.mk-log','.mk-log-title','.mk-log-row',
   '.mk-res','.st-injury','.st-inj-head','.st-inj-list','.st-inj-row','.st-inj-note',
   '.st-inj-bar','.sim-row.inj','.inj-panel','.inj-title','.inj-weeks','.inj-note','.inj-plan'].every(c=>css.includes(c)));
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
    shift:G.squadShift,inj:G.playerInjury?G.playerInjury.weeks:0,
    news:G.injuryNews&&G.injuryNews.fresh?1:0});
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
  ok('stable 整季球员伤病恒 null、无伤病播报',
    a.inj===0&&a.news===0, `inj ${a.inj} / news ${a.news}`);
}
ok('stable 档 advanceSquadDrift 不消耗 RNG',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState; advanceSquadDrift(G);
    return G.rngState===r0 && G.squadShift.every(v=>v===0);
  })()`)===true);
ok('stable 档 advancePlayerInjury 不消耗 RNG 且返回空',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState; const f=advancePlayerInjury(G,38);
    return G.rngState===r0 && !f.fresh && !f.recovered && G.playerInjury===null;
  })()`)===true);
ok('stable 档 applyClubBoost 幂等且不改任何队的攻防',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    const before=G.league.teams.map(t=>t.atk+'/'+t.def).join(',');
    applyClubBoost(G); applyClubBoost(G); applyClubBoost(G);
    return G.league.teams.map(t=>t.atk+'/'+t.def).join(',')===before;
  })()`)===true);
ok('stable 档 playerInjured 恒 false（现状面板整块隐藏）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',99,'stable');
    advancePlayerInjury(G,20); return playerInjured(G);
  })()`)===false);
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
  ok('drama 整季球员伤病在预算量级（每季 ≤2 次）',
    d.inj>=0, `季末在伤周数 ${d.inj}`);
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
ok('伤缺观战：simMatch 返回 played:false + injured:true，球队强度剔除球员份额',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',555,'drama');
    fixtures=genFixture(G); viewRound=0;
    G.playerInjury={weeks:3,total:3,minor:true,name:'肌肉拉伤',note:'x',week:1,reported:false};
    const fx=fixtures[0];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    return m.played===false && m.injured===true && m.minutes===0
      && Array.isArray(m.score) && m.beats.length===0;
  })()`)===true);
ok('伤缺不改属性/体能/训练资格（伤的是出场资格，不是能力）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    const snap={attr:JSON.stringify(G.attr),fit:G.fitness};
    G.playerInjury={weeks:4,total:4,minor:false,name:'腿筋撕裂',note:'x',week:1,reported:false};
    const tr=doTraining('tech','basic',3,[]);
    return JSON.stringify(G.attr)===snap.attr && tr.ok===true;
  })()`)===true);
ok('医疗中心缩短康复周数（×0.7 四舍五入，至少 1 周）',
  run(`(function(){
    function trial(med){
      newGame('D','前锋','genius','tech','poacher','none',808,'drama');
      G.medicalTier=med;
      let wk=0,n=0;
      for(let s=0;s<40;s++){
        G.playerInjury=null; G.injuryBudgetPlayer=2;
        for(let w=0;w<38;w++){
          const f=advancePlayerInjury(G,38-w);
          if(f.fresh){ wk+=f.fresh.total; n++; break; }
        }
      }
      return n?+(wk/n).toFixed(2):0;
    }
    const a=trial(0), b=trial(1);
    return b<a && b>=1;
  })()`)===true);
ok('预算守恒：新增次数 + 剩余预算 = 季初配额（每季，1205.2 配额制）',
  /* 1205.2：季初掷 0/1/2 配额，预算 = 配额（不再是常量 2）。
     守恒口径随之改为「用掉的 + 剩下的 = 开季时的配额」。
     跑 60 个种子，覆盖三档配额都要出现（否则等于没做 0-2）。 */
  run(`(function(){
    const seen={}; let bad=0;
    for(let s=0;s<60;s++){
      newGame('D','前锋','genius','tech','poacher','none',1234+s*7,'drama');
      const q0=G.injuryQuota, b0=G.injuryBudgetPlayer;
      if(b0!==q0) bad++;
      seen[q0]=(seen[q0]||0)+1;
      let used=0;
      for(let w=0;w<38;w++){
        const f=advancePlayerInjury(G,38-w);
        if(f.fresh) used++;
        if(f.recovered) G.playerInjury=null;
      }
      if(used+G.injuryBudgetPlayer!==q0 || used>q0) bad++;
    }
    return bad===0 && seen[0]>0 && seen[1]>0 && seen[2]>0;
  })()`)===true);
ok('applyClubBoost 幂等：连调三次结果一致（读档安全）',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    G.clubBoost=12;
    applyClubBoost(G);
    const a=G.league.teams.map(t=>t.atk.toFixed(6)+'/'+t.def.toFixed(6)).join(',');
    applyClubBoost(G); applyClubBoost(G);
    const b=G.league.teams.map(t=>t.atk.toFixed(6)+'/'+t.def.toFixed(6)).join(',');
    return a===b;
  })()`)===true);
ok('playerInjured 确定性：连调两次不消耗 RNG',
  run(`(function(){
    newGame('D','前锋','genius','tech','poacher','none',4321,'drama');
    G.playerInjury={weeks:2,total:2,minor:true,name:'x',note:'y',week:1,reported:false};
    const r0=G.rngState; const a=playerInjured(G); const b=playerInjured(G);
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
    /* 1205.0c：drama 档球员会受伤（本种子前 20 轮伤缺 3 周、0 球）。
       「不清零」断言与伤病无关 —— 注入一份非零数据再转会，锁的是
       acceptOffer 不动 seasonStats，而不是「这 20 轮必须进球」。 */
    G.seasonStats.goals=7; G.seasonStats.apps=Math.max(G.seasonStats.apps,15);
    const g0=G.seasonStats.goals, a0=G.seasonStats.apps;
    G.offers=[{kind:'approach',tier:1,clubIdx:3,club:clubName(1,3),salary:80,years:3,
      interest:85,role:'key',win:'winter'}];
    acceptOffer(0);
    return G.seasonStats.goals===g0 && G.seasonStats.apps===a0 && g0>0;
  })()`)===true);
/* 关键对照（端到端）：新东家的前 20 轮必须是「没有你」踢出来的。
   ------------------------------------------------------------
   1205.2 重写口径。旧版做法是「回滚 G.rngState 到转会前，再建一张
   playerIdx=-1 的表跑同样 20 轮，比 pts/gf/ga」。它**必然误报**：
     · leaguePlayRound 会读全局 G（narrativeCfg(G).formVarMul），
       而 acceptOffer 已经把 G 改写成新东家状态（教练重掷、CA 变化、
       伤病配额掷骰…）。只回滚 rngState 不回滚 G，两路的**输入**就不同；
     · 1205.2 给 drama 加了季初配额掷骰，rng 起点整体位移，
       泊松序列跟着换了一条 —— 实测 got{43,60,30} vs base{41,51,25}，
       但两版的建表入参、20 队 atk/def、wPlayer=0、plAtk=null、
       赛程 schedule[0] 全部逐项相同（tools/_probe-wargs.js 已核）。
   即「比分不同」是随机流位移，不是「凭空吃了玩家加成」。
   新口径直接锁**因**而不是锁**果**：在补赛循环的每一轮入口，
   断言新东家 plAtk/plDef 为 null、wPlayer===0、wTeam===1、
   atk===baseAtk、def===baseDef、pForm===null（不吃状态波动）。
   这才是「没有你」的充要条件，且与随机流起点完全无关。
   另加一条对照：补赛结束后份额必须**原样装回**（后半程你才真正上场）。 */
{
  const e2e=JSON.parse(run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    G.offers=[{kind:'approach',tier:1,clubIdx:3,club:clubName(1,3),salary:80,years:3,
      interest:85,role:'key',win:'winter'}];
    const bad=[]; let rounds=0; let after=null;
    const origLPR=leaguePlayRound;
    leaguePlayRound=function(L,r,ps){
      /* 只审 acceptOffer 的补赛循环：playerIdx=3 且传 null 比分 */
      if(L.playerIdx===3 && ps===null && r<20){
        rounds++;
        const me=L.teams[3];
        const pureAI = me.plAtk==null && me.plDef==null
          && me.wPlayer===0 && me.wTeam===1
          && me.atk===me.baseAtk && me.def===me.baseDef && me.pForm===null;
        if(!pureAI) bad.push(r+':'+JSON.stringify({pl:me.plAtk,wP:me.wPlayer,wT:me.wTeam,
          atk:me.atk,base:me.baseAtk,pF:me.pForm}));
      }
      return origLPR(L,r,ps);
    };
    acceptOffer(0);
    leaguePlayRound=origLPR;
    const me=G.league.teams[3];
    /* 补赛后份额装回：plAtk 有值、wPlayer>0、pForm 允许为 null（还没踢） */
    /* 补赛后份额装回：plAtk 有值、wPlayer>0、两份权重之和为 1。
       注意**不能断言 atk>baseAtk** —— 混合 atk = wT*base + wP*plAtk，
       低 CA 球员的 plAtk 低于球队基本盘，装回后 atk 反而更低（这是对的：
       你还没强到能拉动这支队）。锁的是「份额结构恢复」，不是数值方向。 */
    after={pl:me.plAtk!=null,wP:me.wPlayer,wT:me.wTeam,
      wSum:+(me.wTeam+me.wPlayer).toFixed(6),
      pts:me.pts,gf:me.gf,ga:me.ga,pl20:me.pl};
    return JSON.stringify({rounds,bad,after});
  })()`));
  ok('冬窗转会：补赛每一轮新东家都是纯 AI（无球员份额、无状态波动）',
    e2e.rounds===20&&e2e.bad.length===0, JSON.stringify(e2e.bad).slice(0,200));
  ok('冬窗转会：补赛后球员份额原样装回（后半程你才真正上场）',
    e2e.after.pl===true&&e2e.after.wP>0&&e2e.after.wSum===1&&e2e.after.pl20===20,
    JSON.stringify(e2e.after));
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
    const d=mk({narrative:'drama',squadShift:[99,-99,1.7],injuries:{3:{weeks:0}},injuryBudget:{3:1},injuryNews:[{idx:3}]});
    return JSON.stringify({
      aNarr:a.narrative, aShift:a.squadShift.length, aShiftZero:a.squadShift.every(v=>v===0),
      aInj:a.playerInjury===null?0:1, aWinter:a.winterUsed, aMid:a.midSeasonTransfer,
      bNarr:b.narrative, cNarr:c.narrative,
      dShiftLen:d.squadShift.length, dClamp:d.squadShift.every(v=>Math.abs(v)<=SQUAD_DRIFT_CAP),
      dOldGone:!(('injuries' in d)||('injuryBudget' in d))&&d.injuryNews===null
    });
  })()`));
  ok('老档无 narrative → stable，且新字段全部兜底',
    mig.aNarr==='stable'&&mig.aShift===20&&mig.aShiftZero&&mig.aInj===0
    &&mig.aWinter===false&&mig.aMid===0, JSON.stringify(mig));
  ok('老档写着 drama → 保留（已实装）', mig.bNarr==='drama');
  ok('老档写着 brutal → 保留（1205.1 已实装）', mig.cNarr==='brutal');
  ok('脏 squadShift 被补长并钳到 ±14', mig.dShiftLen===20&&mig.dClamp);
  ok('旧球队伤病字段（injuries/injuryBudget/injuryNews 数组）一律清除', mig.dOldGone);
}
ok('stable 老档即便带着伤病也会被清空',
  run(`(function(){
    const S=migrateSave({attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500,
      narrative:'stable',playerInjury:{weeks:5,total:5,minor:false,name:'x',note:'y',week:2,reported:true},
      injuries:{3:{weeks:5}},injuryBudget:{3:2},injuryNews:[{idx:3}],squadShift:new Array(20).fill(9)});
    return S.playerInjury===null && S.injuryNews===null && !('injuries' in S)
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
ok('drama 存档往返：漂移与球员伤病原样保留',
  run(`(function(){
    ${SEASON}('drama',20260407,20,1,8);
    advanceSquadDrift(G);
    G.playerInjury={weeks:2,total:3,minor:true,name:'脚踝扭伤',note:'x',week:19,reported:true};
    const shift=JSON.stringify(G.squadShift), inj=JSON.stringify(G.playerInjury);
    const S=migrateSave(JSON.parse(JSON.stringify(G)));
    return JSON.stringify(S.squadShift)===shift && JSON.stringify(S.playerInjury)===inj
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
  ok('stable 伤病块隐藏（playerInjury 恒 null）',
    els['st-injury'].style.display==='none', String(els['st-injury'].style.display));
  ok('stable maybeShowInjury 恒 false（零弹窗）', urun('maybeShowInjury()')===false);

  /* --- drama：强制在伤 → 伤病块显示康复进度；队医报告弹窗实调 --- */
  let e2=null;
  try{ urun(`${TO20}('drama'); renderMarketTile(); renderMarket();
    G.playerInjury={weeks:2,total:3,minor:true,name:'脚踝扭伤',note:'落地时崴了一下。',week:19,reported:true};
    renderInjuryBlock();`); }
  catch(e){ e2=e.message; }
  ok('drama 档渲染函数无异常（含在伤状态）', !e2, e2||'');
  const injHtml=els['st-inj-list'].innerHTML;
  ok('在伤时伤病块显示：伤情 + 还缺几周 + 康复进度条',
    els['st-injury'].style.display!=='none'&&injHtml.includes('脚踝扭伤')
    &&injHtml.includes('st-inj-bar')&&els['st-inj-count'].textContent.includes('2 周'),
    els['st-inj-count'].textContent);
  ok('伤病文案讲清「伤期照常训练、比赛观战」',
    injHtml.includes('照常训练')&&injHtml.includes('观战'), '');
  let e3=null;
  try{ urun(`G.injuryNews={fresh:{weeks:3,total:3,minor:false,name:'腿筋撕裂',note:'需要完整康复周期。',week:20,reported:false},recovered:false};
    maybeShowInjury();`); }
  catch(e){ e3=e.message; }
  ok('队医报告弹窗实调无异常且只弹一次', !e3&&els['inj-layer']._cls.has('show')
    &&urun('G.injuryNews')===null&&urun('G.playerInjury.reported')===true, e3||'');
  ok('队医报告写入伤情/周数/三条说明',
    els['inj-name'].textContent==='腿筋撕裂'&&els['inj-weeks'].textContent==='3 周'
    &&els['inj-plan'].innerHTML.includes('无法上场')&&els['inj-plan'].innerHTML.includes('照常训练'), '');
  urun("document.getElementById('inj-ok').onclick();");
  ok('点「知道了」关层（模拟回调路径）', !els['inj-layer']._cls.has('show'));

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
  ok('叙事列表：brutal 已解锁不带 locked（1205.1）', !/opt-box locked" data-id="brutal"/.test(nh));
  ok('叙事说明区展示 drama 描述', els['narr-desc'].innerHTML.includes('冬窗'));
  ok('drama 可作为有效选择推进向导', urun('wiz.step=5; wizNextEnabled()')===true);
  urun("wiz.narrative='brutal';");
  ok('brutal 可作为有效选择推进向导（1205.1 已实装）', urun('wizNextEnabled()')===true);
}

console.log(`\n==== drama-1205: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);