/* ============================================================
   1205.1 P3 · 教练实体 / 管理层谈话 / 队长袖标 / brutal 解锁
   ------------------------------------------------------------
   用户拍板口径（三项均选「推荐」）：
     · 教练影响 = 风格+定位重评：每位教练有战术风格影响位置适配与产出；
       换帅时定位重评一次（可升可降，只允许变动一档）。
     · 管理层谈话 = 赛季中警告+目标：成绩长期低于预期时半程约谈，
       给后半程改善目标；达成有声望奖励，未达成冬窗被挂牌。
     · 队长袖标 = 话语权+更衣室加成：话语权 +10、球队 xG ×1.02、转会清零。

   本套件锁八件事：
     A 结构锁：教练池/常量/函数齐全；挂点顺序正确；UI/CSS 齐全；零 emoji
     B stable 铁律：整季零教练零 RNG；与 1205.0b 基线（ba21157）逐比特一致
     C 教练风格与适配：三风格倍率区间 0.96~1.06；persGoalExpect 挂点；
       信任度纯读；rollCoach 消耗 4 次 RNG
     D 管理层预期锁定与约谈：lockBoardExpect 用「上季名次+2」而非集团基准；
       半程第 19 轮约谈；目标结算达成/未达成；挂牌兴趣 +12
     E 下课累积压力制：崩盘+2 / 不达标+1 / 达标−1；攒 3 分下课；
       换帅定位重评只变一档；brutal 下课线收紧（sackLineShift）
     F 队长袖标：年资≥3 + 核心 + 近5场均分≥6.9 授予；掉出核心/年资断档摘；
       伤缺不摘；话语权+10；xG×1.02；转会清零；赛季末年资+1后复核
     G brutal 五参数：transferGateAdd 18 / tierGapMul 1.05 / formVarMul 1.5 /
       sackLineShift 1 / injuryBudgetMul 1.4；form 均值锚 1（对称截断）
     H 存档兼容 + UI 实调：stable 全清；drama 老档补教练不追溯袖标；
       教练结构校验；未报告约谈跨版本不弹；现状三块/谈话层/过场行/磁贴袖标
   运行：node tools/coach-1205.js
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
      eng=read('js/engine.js'),data=read('js/data.js'),lg=read('js/league.js'),
      lgs=read('js/leagues.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('-- A 结构锁 --');
ok('教练数据池齐全（30 姓 × 20 名 × 3 风格 + 索引）',
  /const COACH_SURNAMES=\[/.test(data)&&/const COACH_GIVEN=\[/.test(data)
  &&/const COACH_STYLES=\[/.test(data)&&/const COACH_STYLE_BY_ID=\{\}/.test(data)
  &&(data.slice(data.indexOf('COACH_SURNAMES=['),data.indexOf('COACH_GIVEN')).match(/'/g)||[]).length/2===30
  &&(data.slice(data.indexOf('COACH_GIVEN=['),data.indexOf('COACH_STYLES')).match(/'/g)||[]).length/2===20
  &&(data.slice(data.indexOf('COACH_STYLES=['),data.indexOf('COACH_STYLE_BY_ID')).match(/id:'/g)||[]).length===3);
ok('三风格 id/name/line/fit 齐全（press/counter/possess）',
  /id:'press'/.test(data)&&/id:'counter'/.test(data)&&/id:'possess'/.test(data)
  &&/name:'高位压迫'/.test(data)&&/name:'防守反击'/.test(data)&&/name:'控球渗透'/.test(data)
  &&/line:'body'/.test(data)&&/line:'mind'/.test(data)&&/line:'tech'/.test(data));
ok('P3 常量齐全（压力制 3 / 差 4 / 崩盘 8 / 信任 55 / 半程 19 / 约谈差 5 / 目标爬 3 / 声望 6/4 / 挂牌 12 / 袖标 3 季 6.9 分 +10 ×1.02）',
  /const COACH_SACK_PATIENCE=3;/.test(eng)&&/const COACH_SACK_GAP=4;/.test(eng)
  &&/const COACH_SACK_GAP_BAD=8;/.test(eng)&&/const COACH_TRUST_BASE=55;/.test(eng)
  &&/const BOARD_TALK_ROUND=19;/.test(eng)&&/const BOARD_TALK_GAP=5;/.test(eng)
  &&/const BOARD_GOAL_GAIN=3;/.test(eng)&&/const BOARD_REP_OK=6;/.test(eng)
  &&/const BOARD_REP_FAIL=4;/.test(eng)&&/const BOARD_LIST_DISCOUNT=12;/.test(eng)
  &&/const CAPTAIN_TENURE_MIN=3;/.test(eng)&&/const CAPTAIN_RATING_MIN=6\.9;/.test(eng)
  &&/const CAPTAIN_VOICE_BONUS=10;/.test(eng)&&/const CAPTAIN_TEAM_XG=1\.02;/.test(eng));
ok('P3 函数齐全（14 个）',
  ['coachStyleOf','coachFitMul','rollCoach','ensureCoach','coachTrustOf','boardExpectPos',
   'lockBoardExpect','boardCurrentPos','isCaptain','captainXgMul','boardListed',
   'advanceCoachWeek','advanceCoachSeason','takeCoachNews']
    .every(f=>new RegExp('function '+f+'\\(').test(eng)));
ok('newGame 初始化 P3 字段（coach/boardTalk/boardGoal/boardTalkDone/boardListed/captain/pendingCoachNews）',
  /coach:null, boardTalk:null, boardGoal:null, boardTalkDone:false,/.test(eng)
  &&/boardListed:false, captain:null, pendingCoachNews:\[\],/.test(eng));
ok('ensureCoach 在 createLeague 之后（开档随机流顺序稳定）',
  (function(){
    const a=eng.indexOf('G.league=createLeague(G.clubTier');
    const b=eng.indexOf('ensureCoach(G);');
    return a>=0&&b>a;
  })());
ok('genFixture 锁定预期名次（赛季真正开起点，早于周结算）',
  (function(){
    const s=eng.indexOf('function genFixture');
    const seg=eng.slice(s,s+700);
    return /lockBoardExpect\(G_\);/.test(seg);
  })());
ok('applyWeekResult 在联赛结算之后推进教练周（cupAdvanceAI → advanceCoachWeek）',
  (function(){
    const s=eng.indexOf('function applyWeekResult');
    const seg=eng.slice(s,s+5000);
    const a=seg.indexOf('cupAdvanceAI'), b=seg.indexOf('advanceCoachWeek');
    return a>=0&&b>a;
  })());
ok('advanceSeason 在 refreshRole 之后推进教练季（换帅重评覆盖跨季保留）',
  (function(){
    const s=eng.indexOf('function advanceSeason');
    const e=eng.indexOf('function retire',s);
    const seg=eng.slice(s,e>s?e:s+14000);
    const a=seg.indexOf('refreshRole(G_)'), b=seg.indexOf('advanceCoachSeason(G_,seasonSummary)');
    return a>=0&&b>a;
  })());
ok('persGoalExpect 乘 coachFitMul（与战术倾斜同挂点，只乘 raw）',
  /raw\*=coachFitMul\(gg\);/.test(eng));
ok('simMatch 球队期望乘 captainXgMul（袖标更衣室加成）',
  /const capXG=captainXgMul\(G_\);/.test(eng)
  &&/teamXG=clamp\(\(isHome\?lam\.h:lam\.a\)\*tacXG\*tiltXG\*capXG/.test(eng));
ok('simMatch 个人发挥传 formVarMul（brutal 方差 ×1.5）',
  /form=playerFormRoll\(prev,narrativeCfg\(G_\)\.formVarMul\|\|1\);/.test(eng));
ok('voiceScore 加 captain 分（袖标 +10 话语权）',
  /const captain=isCaptain\(gg\)\?CAPTAIN_VOICE_BONUS:0;/.test(eng)
  &&/total:clamp\(pay\+tenure\+form\+captain,0,100\)/.test(eng));
ok('interestBase 加 listed 分（挂牌 +12 兴趣）',
  /const listed=boardListed\(gg\)\?BOARD_LIST_DISCOUNT:0;/.test(eng)
  &&/total:fit\+need\+rep\+listed/.test(eng));
ok('approachClub 扣 gateAdd（brutal 门槛 +18）',
  /const gateAdd=narrativeCfg\(gg\)\.transferGateAdd\|\|0;/.test(eng)
  &&/interest=clamp\(Math\.round\(base\.total\+jitter-gateAdd\),0,100\)/.test(eng));
ok('acceptOffer 清袖标/挂牌/目标/约谈 + 换新帅',
  /G\.captain=null;/.test(eng)&&/G\.boardListed=false;/.test(eng)
  &&/G\.boardGoal=null;/.test(eng)&&/G\.boardTalk=null;/.test(eng)
  &&/G\.boardTalkPending=null;/.test(eng)&&/G\.boardTalkDone=false;/.test(eng)
  &&/G\.boardExpectSeason=-1;/.test(eng)&&/G\.coach=rollCoach\(G,0\);/.test(eng));
ok('六处 createLeague 全部带第 10 参 tierGapMul',
  (eng.match(/createLeague\(/g)||[]).length===6
  &&(function(){
    const lines=eng.split('\n');
    const calls=[];
    lines.forEach((l,i)=>{ if(/createLeague\(/.test(l)&&!/function createLeague/.test(l)) calls.push(i); });
    return calls.every(n=>/tierGapMul/.test(lines.slice(n,n+3).join(' ')));
  })());
ok('createLeague 第 10 参透传 leagueStrength',
  /function createLeague\(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)/.test(lg)
  &&/tierGapMul\|\|1/.test(lg));
ok('leagueStrength 第 10 参围绕 1 放大集团系数',
  /function leagueStrength\(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)/.test(lgs)
  &&/const gap = \(typeof tierGapMul==='number' && tierGapMul>0\) \? tierGapMul : 1;/.test(lgs)
  &&/1\+\(p\.atk-1\)\*gap/.test(lgs));
ok('leaguePlayRound AI 路径传 formVarMul（手动/模拟同口径）',
  /const fvm=\(typeof narrativeCfg==='function'\)/.test(lg)
  &&/playerFormRoll\(home\.pForm,fvm\)/.test(lg)&&/playerFormRoll\(away\.pForm,fvm\)/.test(lg));
ok('NARRATIVE 三档 coachSystem 配置正确（stable false / drama true / brutal true）',
  /coachSystem:false/.test(eng)&&/coachSystem:true, injuryEvents:true, squadDrift:true,/.test(eng));
ok('brutal 五参数齐全（18 / 1.05 / 1.5 / 1 / 1.4）',
  /transferGateAdd:18, tierGapMul:1\.05, formVarMul:1\.5, sackLineShift:1, injuryBudgetMul:1\.4/.test(eng));
ok('brutal enabled:true（已解锁）',
  /id:'brutal', name:'残酷挑战', tag:'高压', enabled:true,/.test(eng));
ok('drama desc 提及教练/管理层/袖标',
  (function(){
    const s=eng.indexOf("drama:{");
    const seg=eng.slice(s,s+500);
    return /教练会换人/.test(seg)&&/管理层要约谈/.test(seg)&&/队长袖标/.test(seg);
  })());
ok('UI 入口齐全（现状三块 + 谈话层 + 过场行 + 磁贴袖标）',
  ['st-coach-card','st-cc-name','st-cc-style','st-cc-desc','st-cc-meta',
   'st-captain','st-cap-since','st-cap-note','st-board','st-bd-target','st-bd-note',
   'board-layer','bd-say','bd-goal','bd-note','bd-ok'].every(id=>html.includes('id="'+id+'"'))
  &&/function renderCoachCard\(\)\{/.test(ui)&&/function renderCaptainBlock\(\)\{/.test(ui)
  &&/function renderBoardBlock\(\)\{/.test(ui)&&/function showBoardTalk\(talk,onDone\)\{/.test(ui)
  &&/function maybeShowBoard\(\)\{/.test(ui)&&/function flushCoachNews\(\)\{/.test(ui)
  &&/simCineRow\('coach'/.test(ui)&&/simCineRow\('cap'/.test(ui)&&/simCineRow\('board'/.test(ui)
  &&ui.includes("appr.role+(isCaptain(G)?' · 队长':'')"));
ok('现状三块默认隐藏（stable 面板与 1204.x 一样）',
  ['st-coach-card','st-captain','st-board'].every(id=>new RegExp('id="'+id+'"[^>]*style="display:none"').test(html)));
ok('renderStatusPanel 末尾调三块渲染',
  (function(){
    const s=ui.indexOf('function renderStatusPanel');
    const seg=ui.slice(s,s+6000);
    return /renderCoachCard\(\);/.test(seg)&&/renderCaptainBlock\(\);/.test(seg)&&/renderBoardBlock\(\);/.test(seg);
  })());
ok('maybeShowReport 链：伤病 → 约谈 → 月报',
  (function(){
    const s=ui.indexOf('function maybeShowReport');
    const seg=ui.slice(s,s+500);
    const a=seg.indexOf('maybeShowInjury()'), b=seg.indexOf('maybeShowBoard()'), c=seg.indexOf('takePendingReport()');
    return a>=0&&b>a&&c>b;
  })());
ok('showRoleTalk 新帅分支（标题/who/note 区分换帅重评）',
  /talk\.newCoach/.test(ui)&&ui.includes('新帅谈话 · 定位重评')
  &&ui.includes('新帅按自己的打法重排了位置'));
ok('ESC 与遮罩关闭 board-layer 走 bd-ok（与 inj-layer 同纪律）',
  (ui.match(/board-layer'\)\{ const b=\$\('#bd-ok'\)/g)||[]).length>=2);
ok('board-layer z-index 58 高于模拟过场 56（否则点不到确认 → 模拟卡死）',
  (function(){
    const bd=(css.match(/#board-layer\{z-index:(\d+)\}/)||[])[1];
    const cine=(css.match(/\.sim-cine\{z-index:(\d+)\}/)||[])[1];
    const cf=(css.match(/#confirm-layer\{z-index:(\d+)\}/)||[])[1];
    return +bd>+cine&&+cf>+bd;
  })());
ok('CSS 齐全（教练卡/袖标/管理层/谈话层/过场行）',
  ['.st-coach-card','.st-cc-head','.st-cc-desc','.st-cc-meta','.st-captain','.st-cap-head',
   '.st-cap-note','.st-board','.st-bd-head','.st-bd-note','.board-panel','.bd-say',
   '.bd-goal-row','.bd-note','.sim-row.coach','.sim-row.cap','.sim-row.board'].every(c=>css.includes(c)));
ok('过场 board 标签用深琥珀 #8a4b00（白字 6.80:1，不用 pop-d 的 2.93:1）',
  /\.sim-row\.board \.sr-k\{background:#8a4b00\}/.test(css));
ok('1205.1 P3 新增文案零 emoji',
  !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
    eng.slice(eng.indexOf('1205.1 P3'),eng.indexOf('function newGame'))));

/* ---------- 引擎沙箱 ---------- */
const mkCtx=srcs=>{
  const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
  vm.runInContext(srcs.join('\n'),ctx);
  const store={};
  ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
  return ctx;
};
const ctx=mkCtx(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)));
const run=s=>vm.runInContext(s,ctx);

/* 真实整季路径（训练 + 比赛 + 周结算 + 赛季推进），与 injury/drama 同款 */
const SEASON=`(function(narr,seed,tier,idx,pos,role,seasons,train){
  newGame('I',pos,'genius','tech',role,'none',seed,narr);
  G.clubTier=tier; G.clubIdx=idx;
  G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,narrativeCfg(G).tierGapMul||1);
  const rows=[];
  for(let s=0;s<seasons;s++){
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      if(train>0&&!weekTrained(G)) doTraining('tech','basic',train,[]);
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,train);
      G.fitness=fitMax(G);
      if(G.boardTalk){G.boardTalk=null;G.boardTalkPending=null;}
    }
    updateValue(G);
    rows.push({rng:G.rngState,ca:calcCA(G),goals:G.seasonStats.goals,apps:G.seasonStats.apps,
      standing:leaguePos(G.league,G.clubIdx),coach:G.coach?G.coach.name:null,
      cap:isCaptain(G)?1:0,listed:G.boardListed?1:0});
    advanceSeason();
    takeCoachNews(G);
  }
  return JSON.stringify({rows});
})`;

/* ---------- B 章 · stable 铁律 ---------- */
console.log('\n-- B stable 铁律 --');
ok('stable 开档 coach=null（ensureCoach 不掷）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    return G.coach===null;
  })()`)===true);
ok('stable 整季教练/袖标/约谈/挂牌全空 + 零 RNG',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState;
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.fitness=fitMax(G);
    }
    advanceSeason();
    return G.rngState!==r0 && G.coach===null && G.captain===null
      && G.boardTalk===null && G.boardListed===false && G.pendingCoachNews.length===0;
  })()`)===true);
ok('stable advanceCoachWeek/Season 零 RNG 且返回空',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    const r0=G.rngState;
    const w=advanceCoachWeek(G);
    const s=advanceCoachSeason(G,{season:1,standing:20});
    return G.rngState===r0 && !w.boardTalk && !s.sacked && G.coach===null;
  })()`)===true);
ok('stable isCaptain/captainXgMul/boardListed 恒 false/1/false',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    G.captain={season:1,round:5}; G.boardListed=true;
    return isCaptain(G)===false && captainXgMul(G)===1 && boardListed(G)===false;
  })()`)===true);
ok('stable coachFitMul 恒 1（即便手塞 coach）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'stable');
    G.coach={name:'x',style:'press',tenure:1,seasons:0,trust:55,badSeasons:0};
    return coachFitMul(G)===1;
  })()`)===true);

/* 与 1205.0b 基线（ba21157）逐比特对照：stable 档 6 组用例 × 12 季 */
{
  const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
  const baseDir=path.join(ROOT,'tools','_baseline-1205b');
  const BASE_REF='ba21157';
  let src=null, how='';
  if(FILES.every(f=>fs.existsSync(path.join(baseDir,f)))){
    src=f=>read('tools/_baseline-1205b/'+f); how='本地副本';
  }else{
    try{
      const cp=require('child_process');
      const buf={};
      FILES.forEach(f=>{
        buf[f]=cp.execSync(`git show ${BASE_REF}:js/${f}`,{cwd:ROOT,maxBuffer:32*1024*1024}).toString();
      });
      fs.mkdirSync(baseDir,{recursive:true});
      FILES.forEach(f=>fs.writeFileSync(path.join(baseDir,f),buf[f]));
      src=f=>buf[f]; how=`git show ${BASE_REF}`;
    }catch(e){ src=null; }
  }
  if(!src){
    console.log(`SKIP 逐比特基线对照：拿不到 ${BASE_REF} 的引擎副本。`);
  }else{
    console.log(`（基线来源：${how} @ ${BASE_REF}）`);
    const oldCtx=mkCtx(FILES.map(src));
    const OLD=q=>vm.runInContext(q,oldCtx);
    const SEASON_BASE=`(function(narr,seed,tier,idx,pos,role,seasons){
      newGame('I',pos,'genius','tech',role,'none',seed,narr);
      G.clubTier=tier; G.clubIdx=idx; G.roleId='key';
      G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      const rows=[];
      for(let s=0;s<seasons;s++){
        fixtures=genFixture(G); viewRound=0;
        for(let r=0;r<38;r++){
          prepareMatchFitness();
          const fx=fixtures[viewRound];
          const m=simMatch(G,fx.opp,fx.home,'normal');
          viewRound++; applyWeekResult(m,3);
          G.fitness=fitMax(G);
        }
        updateValue(G);
        rows.push({age:G.age,rng:G.rngState,ca:calcCA(G),goals:G.seasonStats.goals,apps:G.seasonStats.apps,
          standing:leaguePos(G.league,G.clubIdx)});
        advanceSeason();
      }
      return JSON.stringify({rows});
    })`;
    const cases=[
      [20260407,1,'前锋','poacher','stable'],
      [20260407,1,'前锋','poacher',null],
      [777,3,'前锋','poacher','stable'],
      [31337,5,'边锋','winger','stable'],
      [999,1,'中场','playmaker','stable'],
      [4242,2,'后卫','stopper','stable']
    ];
    /* 1205.6 M3 重定标（owner 裁决：保留 M3 并重定基线）
       ------------------------------------------------------------
       原锁：6 组 stable 用例 × 12 季与 1205.0b 基线整段逐比特一致。
       M3 释放 27~30 平台期比赛维持系数（0 → 0.15），天才 17 岁开档
       → 第 11~12 季恰好 27~28 岁，整段一致不再成立。
       归因（tools/_probe-m3attr-12056.js / _probe-m3drift-12056.js）：
         · 强制 27~30 回 0 后 6/6 逐比特完全复原 → M3 单变量，high
         · 新代码双跑 6/6 一致 → stable 确定性未破坏
         · 差异年龄全部 ∈ {27,28}，27 岁前零差异
         · 漂移幅度：CA +1~+7；seed999 中场有下游放大
           （CA+2 → 进球 0→2 → 排名 9→2 → rngState 分岔），属产量/排名
           对 CA 的正常敏感，不是随机流被污染。
       改为四锁（比「推进快照」强：归因本身成为硬锁）：
         ① 27 岁前逐比特 = 基线（作用域）
         ② 强制回 0 后整段逐比特 = 基线（单变量证明，第二变量会被抓）
         ③ 新代码双跑逐比特一致（确定性）
         ④ 27~30 CA 漂移 ≤8（维持预算，实测最大 +7）
       坏样本证红：系数=1 时 ④ 红；误改训练曲线时 ② 红。 */
    const pre27=s=>JSON.stringify(JSON.parse(s).rows.filter(r=>r.age<27));
    cases.forEach(c=>{
      const query=`${SEASON_BASE}(${c[4]===null?'null':"'"+c[4]+"'"},${c[0]},${c[1]},8,'${c[2]}','${c[3]}',12)`;
      const oldS=OLD(query), newS=run(query);
      const tag=`${c[2]}/${c[3]} T${c[1]} ${c[4]||'不传'} seed${c[0]}`;
      /* 1205.10 I4：M3 三锁改在「I4 回滚口径」下判定 ——
         语义未放宽（仍要求 M3 是 27~30 段的唯一变量），
         只是把 I4 这个已知的第二变量先按住。
         I4 自身的单变量证明由下方「I4归因」锁 + p2d-120510 承担。 */
      const i4Src0=read('js/engine.js').replace('const ROLE_UP_MIN_LOW=6.3;','const ROLE_UP_MIN_LOW=6.5;');
      const i4Ctx0=mkCtx([read('js/leagues.js'),read('js/data.js'),read('js/league.js'),read('js/cups.js'),i4Src0]);
      const I4R=q=>vm.runInContext(q,i4Ctx0);
      const newS0=I4R(query);
      ok(`M3作用域 ${tag} · 27岁前逐比特 = 基线（I4 回滚口径）`, pre27(oldS)===pre27(newS0));
      ok(`M3确定性 ${tag} · 同 seed 双跑逐比特一致`, newS===run(query));
      const ro=JSON.parse(oldS).rows, rn=JSON.parse(newS0).rows;
      const maxD=Math.max.apply(null,ro.map((r,i)=>(r.age>=27&&r.age<=30)?Math.abs(r.ca-rn[i].ca):0).concat([0]));
      ok(`M3预算 ${tag} · 27~30 CA 漂移 ≤8（维持量级）`, maxD<=8, `最大 ${maxD}`);
      I4R(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
      const zeroS=I4R(query);
      ok(`M3归因 ${tag} · 强制27~30回0后整段逐比特 = 基线（单变量证明，I4 回滚口径）`,
        oldS===zeroS,
        oldS===zeroS?'':`首个差异季 ${JSON.parse(oldS).rows.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(zeroS).rows[i]))+1}`);
      /* ---- 1205.10 I4 归因维度（不删原锁，加一层）----
         I4 把 t4/t5 升先发门槛 6.5 → 6.3（js/engine.js ROLE_UP_MIN_LOW）。
         T3 seed777 用例开档 t3，但赛季中定位下滑会降到 t4/t5，
         落进 I4 射程 → 「27 岁前逐比特 = 1205.0b 基线」不再成立。
         其余 5 用例（t1/t2/t5）不受影响。
         处置：原四锁全部保留，另加 I4 归因锁 —— 把 ROLE_UP_MIN_LOW
         与 matchAgeFactor 同时回旧值后必须整段逐比特复原。
         这比「推进快照」强：证明漂移是 I4+M3 两个已知变量，
         第三个变量（误改训练曲线/随机流）会被这条锁抓住。 */
      const I4RUN=I4R;
      I4RUN(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
      const bothS=I4RUN(query);
      ok(`I4归因 ${tag} · 门槛回6.5 + 27~30回0 后整段逐比特 = 基线（双变量证明）`,
        oldS===bothS,
        oldS===bothS?'':`首个差异季 ${JSON.parse(oldS).rows.findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(bothS).rows[i]))+1}`);
    });
  }
}

/* ---------- C 章 · 教练风格与适配 ---------- */
console.log('\n-- C 教练风格与适配 --');
ok('三风格 × 五位置倍率区间 0.96~1.06（中性 1.00）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    let mn=9,mx=0;
    ['press','counter','possess'].forEach(st=>{
      G.coach.style=st;
      ['前锋','边锋','中场','边后卫','后卫'].forEach(p=>{
        G.position=p; const v=coachFitMul(G);
        if(v<mn)mn=v; if(v>mx)mx=v;
      });
    });
    return mn>=0.96&&mx<=1.06;
  })()`)===true);
ok('coachFitMul 按位置取风格倍率（press 前锋 1.06 / possess 中场 1.06）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach.style='press'; G.position='前锋';
    const a=coachFitMul(G);
    G.coach.style='possess'; G.position='中场';
    const b=coachFitMul(G);
    return a===1.06&&b===1.06;
  })()`)===true);
ok('rollCoach 消耗 4 次 RNG（pick 风格 + pick 姓 + pick 名 + ri tenure）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const r0=G.rngState;
    const c=rollCoach(G,0);
    let n=0; const st=G.rngState;
    /* 重放：用同一 rngState 手动调 4 次 pick/ri 看是否到达同一状态 */
    G.rngState=r0;
    pick(COACH_STYLES); pick(COACH_SURNAMES); pick(COACH_GIVEN); ri(1,3);
    return G.rngState===st && c.name && COACH_STYLE_BY_ID[c.style] && c.tenure>=1&&c.tenure<=3;
  })()`)===true);
ok('coachTrustOf 纯读零 RNG（基础 55 + 近况偏移，钳 0~100）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach.trust=55; G.seasonStats.ratings=[7.5,7.5,7.5,7.5,7.5];
    const r0=G.rngState; const t=coachTrustOf(G);
    return G.rngState===r0 && t===Math.round(55+(7.5-6.3)*8) && t>=0&&t<=100;
  })()`)===true);
ok('ensureCoach 幂等（已有合法教练不重掷）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const name=G.coach.name; const r0=G.rngState;
    ensureCoach(G);
    return G.coach.name===name && G.rngState===r0;
  })()`)===true);
ok('ensureCoach 非法结构重建（风格 id 未知 → 重掷）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach={name:'x',style:'unknown'};
    ensureCoach(G);
    return !!COACH_STYLE_BY_ID[G.coach.style];
  })()`)===true);

/* ---------- D 章 · 管理层预期锁定与约谈 ---------- */
console.log('\n-- D 管理层预期锁定与约谈 --');
ok('lockBoardExpect 首季用集团基准（history 空）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.history=[]; G.boardExpectSeason=-1; G.boardExpectPos=0;
    return lockBoardExpect(G)===boardExpectPos(G);
  })()`)===true);
ok('lockBoardExpect 上季名次+2 容差（standing 9 → 锁 11，非集团基准）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.history=[{standing:9}]; G.season=2; G.boardExpectSeason=-1;
    return lockBoardExpect(G)===11;
  })()`)===true);
ok('lockBoardExpect 幂等（同季重复调用不重锁）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.history=[{standing:9}]; G.season=2; G.boardExpectSeason=-1;
    const a=lockBoardExpect(G);
    G.history=[{standing:1}];   /* 即便 history 变了，同季也不重锁 */
    const b=lockBoardExpect(G);
    return a===b&&a===11;
  })()`)===true);
ok('lockBoardExpect 零 RNG',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.history=[{standing:9}]; G.season=2; G.boardExpectSeason=-1;
    const r0=G.rngState; lockBoardExpect(G);
    return G.rngState===r0;
  })()`)===true);
ok('半程约谈：第 19 轮 + 名次差≥5 → boardTalk + boardGoal',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    fixtures=genFixture(G);
    G.league.teams.forEach((t,i)=>{t.pl=19;t.pts=i===G.clubIdx?5:50+i;});
    viewRound=19;
    const r0=G.rngState; const out=advanceCoachWeek(G);
    return !!out.boardTalk && G.boardGoal && G.boardGoal.target===clamp(20-3,1,20)
      && G.boardTalkDone===true && G.rngState===r0;
  })()`)===true);
ok('半程约谈：名次差<5 不约谈',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    fixtures=genFixture(G);
    /* 我队第 12（基准），差 0 */
    G.league.teams.forEach((t,i)=>{t.pl=19;t.pts=i===G.clubIdx?40:(i<11?60:20);});
    viewRound=19;
    const out=advanceCoachWeek(G);
    return !out.boardTalk && G.boardGoal===null;
  })()`)===true);
ok('半程约谈每季只一次（boardTalkDone 防重复）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    fixtures=genFixture(G);
    G.league.teams.forEach((t,i)=>{t.pl=19;t.pts=i===G.clubIdx?5:50+i;});
    viewRound=19;
    advanceCoachWeek(G);
    const out2=advanceCoachWeek(G);
    return !out2.boardTalk;
  })()`)===true);
ok('目标结算：达成 → 声望+6 / 不挂牌 / goalMet 消息',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const rep0=G.rep||0;
    G.boardGoal={season:G.season,from:15,target:12,expect:10,met:null};
    const out=advanceCoachSeason(G,{season:G.season,standing:11});
    return out.goalMet===true && G.rep===rep0+6 && G.boardListed===false
      && G.boardGoal===null && G.pendingCoachNews.some(n=>n.kind==='goalMet');
  })()`)===true);
ok('目标结算：未达成 → 声望−4 / 挂牌 / goalFail 消息',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.rep=50;
    G.boardGoal={season:G.season,from:15,target:12,expect:10,met:null};
    const out=advanceCoachSeason(G,{season:G.season,standing:16});
    return out.goalMet===false && G.rep===46 && G.boardListed===true
      && G.pendingCoachNews.some(n=>n.kind==='goalFail');
  })()`)===true);
ok('目标结算赛季号权威取 summary.season（G.season 已递增）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.boardGoal={season:1,from:15,target:12,expect:10,met:null};
    G.season=2;   /* 模拟 advanceSeason 已递增 */
    const out=advanceCoachSeason(G,{season:1,standing:11});
    return out.goalMet===true;   /* 用 summary.season=1 匹配 boardGoal.season=1 */
  })()`)===true);
ok('挂牌兴趣 +12（interestBase.listed）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const a=interestBase(G,1,3,null).total;
    G.boardListed=true;
    const b=interestBase(G,1,3,null);
    return b.total-a===12 && b.listed===12;
  })()`)===true);
ok('boardCurrentPos 观察期（pl<6）退回预期名次',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    fixtures=genFixture(G);
    G.league.teams[G.clubIdx].pl=3;
    return boardCurrentPos(G)===boardExpectPos(G);
  })()`)===true);

/* ---------- E 章 · 下课累积压力制 ---------- */
console.log('\n-- E 下课累积压力制 --');
ok('压力累积：不达标+1 / 达标−1（不清零）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.boardExpectPos=5;
    advanceCoachSeason(G,{season:G.season,standing:10});  /* diff5 → +1 */
    const b1=G.coach.badSeasons;
    advanceCoachSeason(G,{season:G.season,standing:10});  /* +1 → 2 */
    const b2=G.coach.badSeasons;
    advanceCoachSeason(G,{season:G.season,standing:3});   /* diff-2 → −1 → 1 */
    const b3=G.coach.badSeasons;
    return b1===1&&b2===2&&b3===1;
  })()`)===true);
ok('崩盘一次+2（diff≥8）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.boardExpectPos=5;
    advanceCoachSeason(G,{season:G.season,standing:14});  /* diff9 → +2 */
    return G.coach.badSeasons===2;
  })()`)===true);
ok('攒满 3 分下课 + 换新帅 + 压力清零',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach.badSeasons=2; G.boardExpectPos=5;
    const old=G.coach.name;
    const out=advanceCoachSeason(G,{season:G.season,standing:14});
    return out.sacked===true && G.coach.name!==old && G.coach.badSeasons===0
      && out.newCoach && G.pendingCoachNews.some(n=>n.kind==='sack');
  })()`)===true);
ok('换帅定位重评只变一档（key→starter，不会直接 squad）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach.badSeasons=2; G.boardExpectPos=5; G.roleId='key';
    const out=advanceCoachSeason(G,{season:G.season,standing:14});
    const oi=ROLE_ORDER.indexOf('key'), ni=ROLE_ORDER.indexOf(out.roleTo);
    return out.sacked && Math.abs(ni-oi)<=1;
  })()`)===true);
ok('换帅重评写 roleTalk.newCoach + 冷却 3 轮',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.coach.badSeasons=2; G.boardExpectPos=5; G.roleId='key';
    advanceCoachSeason(G,{season:G.season,standing:14});
    return G.roleTalk && G.roleTalk.newCoach===true && G.roleChangeCd===3;
  })()`)===true);
ok('brutal 下课线收紧（sackLineShift 1 → gap 2）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    G.boardExpectPos=5;
    advanceCoachSeason(G,{season:G.season,standing:8});  /* diff3 ≥2 → +1 */
    return G.coach.badSeasons===1;
  })()`)===true);
ok('drama 同 diff3 不达标线 4 → 压力−1（达标）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.boardExpectPos=5; G.coach.badSeasons=1;
    advanceCoachSeason(G,{season:G.season,standing:8});  /* diff3 <4 → −1 → 0 */
    return G.coach.badSeasons===0;
  })()`)===true);
ok('真实路径：高预期低产出两季崩盘下课（history standing 5 → 锁 7，踢 20）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,1);
    let sacks=0;
    for(let s=0;s<3;s++){
      if(G.history.length) G.history[G.history.length-1].standing=5;
      else G.history=[{standing:5,season:0}];
      G.league.teams.forEach((t,i)=>{t.pl=38;t.pts=i===G.clubIdx?10:60;});
      fixtures=genFixture(G); viewRound=38;
      advanceSeason();
      takeCoachNews(G).forEach(n=>{if(n.kind==='sack')sacks++;});
    }
    return sacks>=1;
  })()`)===true);
ok('真实路径：三季不达标累积下课（锁 7 踢 11，diff4 → +1×3）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,1);
    let sacks=0;
    for(let s=0;s<4;s++){
      if(G.history.length) G.history[G.history.length-1].standing=5;
      else G.history=[{standing:5,season:0}];
      G.league.teams.forEach((t,i)=>{t.pl=38;t.pts=i===G.clubIdx?40:(i<11?60:20);});
      fixtures=genFixture(G); viewRound=38;
      advanceSeason();
      takeCoachNews(G).forEach(n=>{if(n.kind==='sack')sacks++;});
    }
    return sacks>=1;
  })()`)===true);
ok('教练任期每季+1（tenure/seasons）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const t0=G.coach.tenure, s0=G.coach.seasons;
    advanceCoachSeason(G,{season:G.season,standing:5});
    return G.coach.tenure===t0+1 && G.coach.seasons===s0+1;
  })()`)===true);

/* ---------- F 章 · 队长袖标 ---------- */
console.log('\n-- F 队长袖标 --');
ok('袖标授予：年资≥3 + 核心 + 近5场均分≥6.9 + 不在伤',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    const r0=G.rngState; advanceCoachWeek(G);
    return !!G.captain && G.rngState===r0 && G.pendingCoachNews.some(n=>n.kind==='captainOn');
  })()`)===true);
ok('袖标不授予：年资<3',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=2; G.roleId='key'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    advanceCoachWeek(G);
    return !G.captain;
  })()`)===true);
ok('袖标不授予：非核心',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='starter'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    advanceCoachWeek(G);
    return !G.captain;
  })()`)===true);
ok('袖标不授予：近况<6.9',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[6.5,6.5,6.5,6.5,6.5];
    advanceCoachWeek(G);
    return !G.captain;
  })()`)===true);
ok('袖标不授予：近5场不足',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[7,7,7];
    advanceCoachWeek(G);
    return !G.captain;
  })()`)===true);
ok('袖标剥夺：掉出核心 → captainOff 消息',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    advanceCoachWeek(G);
    G.roleId='starter'; advanceCoachWeek(G);
    return !G.captain && G.pendingCoachNews.some(n=>n.kind==='captainOff');
  })()`)===true);
ok('袖标伤缺不摘（临时状态，不是定位变动）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    advanceCoachWeek(G);
    G.playerInjury={weeks:2,total:2,minor:true,name:'x',note:'y',week:1,reported:true};
    advanceCoachWeek(G);
    return !!G.captain;
  })()`)===true);
ok('袖标话语权 +10',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const v0=voiceScore(G).total;
    G.captain={season:1,round:5};
    const v1=voiceScore(G);
    return v1.total-v0===10 && v1.captain===10;
  })()`)===true);
ok('袖标球队 xG ×1.02',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.captain={season:1,round:5};
    return captainXgMul(G)===1.02;
  })()`)===true);
ok('转会清零袖标/挂牌/目标/约谈 + 换新帅',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.captain={season:1,round:5}; G.boardListed=true;
    G.boardGoal={season:1,from:15,target:12,expect:10,met:null};
    G.boardTalk={kind:'warn',reported:true}; G.boardTalkDone=true; G.boardExpectSeason=1;
    G.tenureSeasons=4;
    const oldCoach=G.coach.name;
    G.offers=[{kind:'transfer',club:'测试城',tier:1,idx:3,salary:80,years:3,role:'key'}];
    acceptOffer(0);
    return G.captain===null && G.boardListed===false && G.boardGoal===null
      && G.boardTalk===null && G.boardTalkDone===false && G.boardExpectSeason===-1
      && G.coach.name!==oldCoach && G.tenureSeasons===0;
  })()`)===true);
ok('赛季末年资+1后袖标复核（已有袖标不因年资刚满被误摘）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,1);
    G.tenureSeasons=2; G.captain={season:1,round:10};
    G.league.teams.forEach((t,i)=>{t.pl=38;t.pts=i===G.clubIdx?60:20;});
    fixtures=genFixture(G); viewRound=38;
    advanceSeason();   /* 年资 2→3，复核 keep=true 不摘 */
    return G.tenureSeasons===3 && isCaptain(G);
  })()`)===true);
ok('赛季末年资断档摘袖标（转会后 tenure 0）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,1);
    G.tenureSeasons=0; G.captain={season:1,round:10};
    G.league.teams.forEach((t,i)=>{t.pl=38;t.pts=i===G.clubIdx?60:20;});
    fixtures=genFixture(G); viewRound=38;
    advanceSeason();
    return !isCaptain(G) && G.pendingCoachNews.some(n=>n.kind==='captainOff');
  })()`)===true);
ok('seasonSummary.captain 快照（已有袖标 → true）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,1);
    G.tenureSeasons=3; G.captain={season:1,round:10};
    G.league.teams.forEach((t,i)=>{t.pl=38;t.pts=i===G.clubIdx?60:20;});
    fixtures=genFixture(G); viewRound=38;
    const res=advanceSeason();
    return res.summary.captain===true;
  })()`)===true);

/* ---------- G 章 · brutal 五参数 + form 均值锚 1 ---------- */
console.log('\n-- G brutal 五参数 --');
ok('brutal 配置五参数生效',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    const c=narrativeCfg(G);
    return c.transferGateAdd===18&&c.tierGapMul===1.05&&c.formVarMul===1.5
      &&c.sackLineShift===1&&c.injuryBudgetMul===1.4&&c.coachSystem===true;
  })()`)===true);
ok('brutal 转会兴趣扣 18（approachClub gateAdd）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    const c=narrativeCfg(G);
    return c.transferGateAdd===18;
  })()`)===true);
ok('brutal 伤病预算 ×1.4（2.8）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    return G.injuryBudgetPlayer===2*1.4;
  })()`)===true);
ok('tierGapMul 1.05 放大强弱差距（争冠 atk 升 / 保级 atk 降 / 中性不动）',
  run(`(function(){
    const a=leagueStrength(1,null,null,null,false,null,null,0,null,1);
    const b=leagueStrength(1,null,null,null,false,null,null,0,null,1.05);
    /* 找最强与最弱队（无球员份额，纯集团） */
    const maxA=Math.max(...a.map(t=>t.atk)), minA=Math.min(...a.map(t=>t.atk));
    const maxB=Math.max(...b.map(t=>t.atk)), minB=Math.min(...b.map(t=>t.atk));
    return maxB>maxA && minB<minA;
  })()`)===true);
ok('tierGapMul 1 与不传逐比特一致',
  run(`(function(){
    const a=leagueStrength(1,null,null,null,false,null,null,0,null,1);
    const b=leagueStrength(1,null,null,null,false,null,null,0,null);
    return JSON.stringify(a)===JSON.stringify(b);
  })()`)===true);
ok('playerFormRoll varMul 1 与不传逐比特一致（乘法顺序不变）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    const r0=G.rngState;
    const a=[]; for(let i=0;i<50;i++) a.push(playerFormRoll(1,1));
    G.rngState=r0;
    const b=[]; for(let i=0;i<50;i++) b.push(playerFormRoll(1));
    return JSON.stringify(a)===JSON.stringify(b);
  })()`)===true);
ok('playerFormRoll varMul 1.5 对称截断（上界 1.85 = 2−0.15）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    let mx=0;
    for(let i=0;i<5000;i++){ const v=playerFormRoll(1,1.5); if(v>mx)mx=v; }
    return mx<=1.85+1e-9;
  })()`)===true);
ok('playerFormRoll varMul 1.5 均值锚 1（20 万样本 ±0.5%）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'brutal');
    let s=0,n=200000,p=1;
    for(let i=0;i<n;i++){ p=playerFormRoll(p,1.5); s+=p; }
    const mean=s/n;
    return Math.abs(mean-1)<0.005;
  })()`)===true);
ok('playerFormRoll varMul 1 均值锚 1（20 万样本 ±0.5%）',
  run(`(function(){
    newGame('I','前锋','genius','tech','poacher','none',99,'drama');
    let s=0,n=200000,p=1;
    for(let i=0;i<n;i++){ p=playerFormRoll(p,1); s+=p; }
    const mean=s/n;
    return Math.abs(mean-1)<0.005;
  })()`)===true);
ok('brutal form sd 大于 drama（方差真的放大）',
  run(`(function(){
    function sd(vm){
      newGame('I','前锋','genius','tech','poacher','none',99,'drama');
      let s=0,s2=0,n=50000,p=1;
      for(let i=0;i<n;i++){ p=playerFormRoll(p,vm); s+=p; s2+=p*p; }
      const m=s/n; return Math.sqrt(s2/n-m*m);
    }
    return sd(1.5)>sd(1)*1.2;
  })()`)===true);

/* ---------- H 章 · 存档兼容 + UI 实调 ---------- */
console.log('\n-- H 存档兼容 --');
const BASE_SAVE=`{attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
  season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500}`;
ok('stable 老档 P3 字段全清（即便手塞 coach/captain/boardListed）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'stable',
      coach:{name:'x',style:'press',tenure:5,seasons:3,trust:80,badSeasons:2},
      captain:{season:2,round:5},boardListed:true,boardGoal:{season:3,target:10},
      boardTalk:{kind:'warn',reported:true},pendingCoachNews:[{kind:'sack'}]}));
    return S.coach===null&&S.captain===null&&S.boardListed===false
      &&S.boardGoal===null&&S.boardTalk===null&&S.pendingCoachNews.length===0;
  })()`)===true);
ok('drama 老档无 coach → 补一位（不追溯袖标/挂牌）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama'}));
    return !!S.coach&&!!COACH_STYLE_BY_ID[S.coach.style]
      &&S.captain===null&&S.boardListed===false&&S.pendingCoachNews.length===0;
  })()`)===true);
ok('drama 老档合法 coach 保留（名字/风格/压力分）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      tenureSeasons:4,roleId:'key',captain:{season:2,round:5},
      coach:{name:'徐建国',style:'press',tenure:5,seasons:3,trust:80,badSeasons:1}}));
    return S.coach.name==='徐建国'&&S.coach.badSeasons===1&&!!S.captain;
  })()`)===true);
ok('drama 老档非法 coach 结构重建（旧周期字段 → 合法实体）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',coach:{someOldField:1}}));
    return !!S.coach&&!!COACH_STYLE_BY_ID[S.coach.style];
  })()`)===true);
ok('教练数值钳制防手改跑飞（tenure/seasons/trust/badSeasons）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      coach:{name:'x',style:'press',tenure:999,seasons:999,trust:999,badSeasons:999}}));
    return S.coach.tenure<=40&&S.coach.seasons<=40&&S.coach.trust<=100
      &&S.coach.badSeasons<=3;
  })()`)===true);
ok('袖标资格复核：年资/定位不够就摘（不凭空保留）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      tenureSeasons:1,roleId:'starter',captain:{season:2,round:5},
      coach:{name:'x',style:'press',tenure:1,seasons:0,trust:55,badSeasons:0}}));
    return S.captain===null;
  })()`)===true);
ok('未报告约谈跨版本不弹（boardTalk.reported false → 清）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      boardTalk:{kind:'warn',reported:false},boardTalkPending:{kind:'warn'},
      coach:{name:'x',style:'press',tenure:1,seasons:0,trust:55,badSeasons:0}}));
    return S.boardTalk===null&&S.boardTalkPending===null;
  })()`)===true);
ok('跨版本读档不弹旧换帅/袖标提示（pendingCoachNews 清）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',
      pendingCoachNews:[{kind:'sack'},{kind:'captainOn'}],
      coach:{name:'x',style:'press',tenure:1,seasons:0,trust:55,badSeasons:0}}));
    return S.pendingCoachNews.length===0;
  })()`)===true);
ok('boardGoal 跨季清除（season 不匹配 → null）',
  run(`(function(){
    const S=migrateSave(Object.assign(${BASE_SAVE},{narrative:'drama',season:3,
      boardGoal:{season:2,from:15,target:12,expect:10,met:null},
      coach:{name:'x',style:'press',tenure:1,seasons:0,trust:55,badSeasons:0}}));
    return S.boardGoal===null;
  })()`)===true);
ok('migrateSave 不再 delete S.coach（P3 段补的教练不被旧周期清理抹掉）',
  !/delete S\.coach;/.test(eng)&&/delete S\.coachCycle;/.test(eng));
ok('drama 存档往返：coach/captain 原样保留',
  run(`(function(){
    ${SEASON}('drama',20260407,1,8,'前锋','poacher',1,3);
    G.tenureSeasons=3; G.roleId='key'; G.captain={season:1,round:10};
    const coach=JSON.stringify(G.coach), cap=JSON.stringify(G.captain);
    const S=migrateSave(JSON.parse(JSON.stringify(G)));
    return JSON.stringify(S.coach)===coach&&JSON.stringify(S.captain)===cap;
  })()`)===true);

/* ---------- H2 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- H2 UI 实调 --');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,
    setTimeout:(fn)=>{fn();return 0;},clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 0;}});
  function mkEl(id){
    const el={id,style:{setProperty(){},removeProperty(){}},dataset:{},children:[],value:'',disabled:false,
      _cls:new Set(),_text:'',_html:'',
      classList:{add:c=>el._cls.add(c),remove:c=>el._cls.delete(c),contains:c=>el._cls.has(c),toggle:(c,f)=>{const on=f===undefined?!el._cls.has(c):!!f;on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);return c;},removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){},addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){if(el.onclick)el.onclick();},
      insertAdjacentHTML(){},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    /* innerHTML 写入时同步 textContent（去标签）—— renderStatusPanel 用 innerHTML
       写 st-coach，测试读 textContent；不同步会误判「没有名字前缀」。 */
    Object.defineProperty(el,'innerHTML',{get:()=>el._html,set:v=>{el._html=String(v);el._text=el._html.replace(/<[^>]*>/g,'');if(el._html==='')el.children.length=0;}});
    Object.defineProperty(el,'textContent',{get:()=>el._text,set:v=>{el._text=String(v);el._html=el._text;}});
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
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

  const TO20=`(function(narr){
    newGame('UI','前锋','genius','tech','poacher','none',20260407,narr);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift,narrativeCfg(G).tierGapMul||1);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<20;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.pendingReport=null; G.injuryNews=null; G.boardTalk=null; G.boardTalkPending=null;
      G.fitness=fitMax(G);
    }
    updateValue(G);
  })`;

  /* stable：三块隐藏、磁贴无袖标、教练态度无名字前缀 */
  let e1=null;
  try{ urun(`${TO20}('stable'); renderStatusPanel(); renderTiles();`); }
  catch(e){ e1=e.message; }
  ok('stable 渲染无异常且三块隐藏', !e1
    &&els['st-coach-card'].style.display==='none'
    &&els['st-captain'].style.display==='none'
    &&els['st-board'].style.display==='none', e1||'');
  ok('stable 磁贴定位无袖标后缀', !String(els['tile-role'].textContent).includes('队长'),
    els['tile-role'].textContent);
  ok('stable 教练态度无名字前缀', !String(els['st-coach'].textContent).includes('：'),
    els['st-coach'].textContent);
  ok('stable maybeShowBoard 恒 false', urun('maybeShowBoard()')===false);

  /* drama：教练卡显示 + 名字前缀 */
  let e2=null;
  try{ urun(`${TO20}('drama'); renderStatusPanel(); renderTiles();`); }
  catch(e){ e2=e.message; }
  ok('drama 渲染无异常且教练卡显示', !e2&&els['st-coach-card'].style.display!=='none', e2||'');
  ok('教练卡：名字/风格/说明/任期信任度',
    String(els['st-cc-name'].textContent).length>0
    &&String(els['st-cc-style'].textContent).length>0
    &&String(els['st-cc-desc'].textContent).includes('他的打法')
    &&String(els['st-cc-meta'].textContent).includes('信任度'),
    els['st-cc-meta'].textContent);
  ok('drama 教练态度带名字前缀', String(els['st-coach'].textContent).includes('：'),
    els['st-coach'].textContent);

  /* 袖标：授予后现状块 + 磁贴后缀 */
  let e3=null;
  try{ urun(`G.tenureSeasons=3; G.roleId='key'; G.seasonStats.ratings=[7,7.2,7.1,7,7.3];
    advanceCoachWeek(G); renderCaptainBlock(); renderTiles();`); }
  catch(e){ e3=e.message; }
  ok('袖标授予后现状块显示 + 磁贴「· 队长」', !e3
    &&els['st-captain'].style.display!=='none'
    &&String(els['tile-role'].textContent).includes('· 队长'), e3||els['tile-role'].textContent);
  ok('袖标块文案：话语权+10 / 球队期望+2% / 掉出核心交还',
    String(els['st-cap-note'].textContent).includes('+10')
    &&String(els['st-cap-note'].textContent).includes('2%')
    &&String(els['st-cap-note'].textContent).includes('核心'));

  /* 管理层约谈层：弹出 → 确认 → reported 防重复 */
  let e4=null;
  try{ urun(`G.boardTalk={kind:'warn',season:1,round:19,from:18,target:15,expect:12,reported:false};
    G.boardTalkPending=G.boardTalk; maybeShowBoard();`); }
  catch(e){ e4=e.message; }
  ok('约谈层弹出且 boardTalkPending 即清', !e4
    &&els['board-layer']._cls.has('show')&&urun('G.boardTalkPending')===null, e4||'');
  ok('约谈内容：半程名次 + 目标 + 达成/未达成后果',
    String(els['bd-say'].textContent).includes('第 18 名')
    &&els['bd-goal'].innerHTML.includes('进前 15')
    &&els['bd-goal'].innerHTML.includes('声望 +6')
    &&els['bd-goal'].innerHTML.includes('转会名单'));
  ok('reported 已置 true（防重复弹）', urun('G.boardTalk.reported')===true);
  ok('第二次 maybeShowBoard 不再弹', urun('maybeShowBoard()')===false);
  urun("document.getElementById('bd-ok').onclick();");
  ok('点确认关层', !els['board-layer']._cls.has('show'));

  /* 挂牌块 */
  let e5=null;
  try{ urun(`G.boardGoal=null; G.boardListed=true; renderBoardBlock();`); }
  catch(e){ e5=e.message; }
  ok('挂牌块显示「已挂牌」+ 接触下家更容易', !e5
    &&els['st-board'].style.display!=='none'
    &&String(els['st-bd-target'].textContent).includes('已挂牌')
    &&String(els['st-bd-note'].textContent).includes('更容易'), e5||'');

  /* 目标块 */
  urun(`G.boardListed=false; G.boardGoal={season:1,from:18,target:15,expect:12,met:null}; renderBoardBlock();`);
  ok('目标块显示「赛季末进前 15」+ 达成/未达成说明',
    String(els['st-bd-target'].textContent).includes('进前 15')
    &&String(els['st-bd-note'].textContent).includes('声望奖励')
    &&String(els['st-bd-note'].textContent).includes('转会名单'));

  /* 新帅谈话 */
  let e6=null;
  try{ urun(`G.roleTalk={from:'key',to:'starter',dir:'down',round:0,season:1,newCoach:true};
    showRoleTalk(G.roleTalk);`); }
  catch(e){ e6=e.message; }
  ok('新帅谈话标题 + 教练名字 + 重评说明', !e6
    &&String(els['demote-say'].textContent).includes('：')
    &&String(els['demote-note'].textContent).includes('新帅按自己的打法'), e6||'');

  /* 过场行：coach/cap/board */
  urun(`simCineRow('coach','换帅 R1','徐建国下课，新帅韩卫东上任');
    simCineRow('cap','袖标 R5','队长袖标 · 话语权 +10');
    simCineRow('board','管理层 R19','半程第 18 名 · 要求进前 15');`);
  const feedHtml=els['sim-feed'].children.map(c=>c.className+'|'+c.innerHTML).join('\n');
  ok('过场行三种底色齐全（coach/cap/board）',
    feedHtml.includes('sim-row coach')&&feedHtml.includes('sim-row cap')&&feedHtml.includes('sim-row board'));

  /* flushCoachNews：袖标 toast */
  const toasts=[];
  uctx.__toasts=toasts;
  urun(`(function(){ const _t=toast; toast=function(m){ __toasts.push(String(m)); return _t(m); }; })()`);
  urun(`G.pendingCoachNews=[{kind:'captainOn',season:1,round:5}]; flushCoachNews();`);
  ok('flushCoachNews 袖标 toast', toasts.some(t=>t.includes('队长袖标')), toasts.join('|'));
  ok('takeCoachNews 取出即清', urun('G.pendingCoachNews.length')===0);

  /* 零 emoji（UI 新增文案：renderCoachCard → renderInjuryBlock 之间的 P3 函数段） */
  ok('P3 UI 新增文案零 emoji',
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
      ui.slice(ui.indexOf('function renderCoachCard'),ui.indexOf('function renderInjuryBlock'))));
}

console.log(`\n==== coach-1205: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);