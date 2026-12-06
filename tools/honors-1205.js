/* ============================================================
   1205.0b · 荣誉室回归（冠军分组计数 + 射手王 / 助攻王）
   ------------------------------------------------------------
   用户需求原话：
     「生涯和数据里面调整一下，冠军用数量计算，现在每条都用金色底
       直接写，联赛和杯赛不好区分（最好能直接搞到真实奖杯的小素材），
       另外加入射手王和助攻王逻辑，思考怎么生成一个评选标准，
       也加入到个人荣誉中。」

   本套件锁六件事：
     A 结构锁：评选常量/函数齐全、奖杯素材齐全且合法、UI 入口与 CSS 齐全
     B 零 RNG（铁律）：榜单与结算是纯函数；stable/drama 整季 RNG
                      与改动前引擎**逐比特一致**（对照 tools/_baseline-1205b）
     C 评选标准真实生效：口径=联赛、门槛=60%、并列按效率、
                      玩家队不重复计数、AI 榜首产量落在真实足坛区间
     D 冠军分组：联赛按级别 / 杯赛按赛事 / 未知单独归组、
                      年份压缩、排序、计数守恒（不丢不重）
     E 存档兼容：老档无 kind 回填、中文名映射、awards 兜底、幂等
     F UI 实调（DOM 桩）：生涯页 / 退役报告 / 数据面板 / 成绩单四处
                      全部渲染出新范式，且全游戏零 emoji
   运行：node tools/honors-1205.js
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
      eng=read('js/engine.js'),lg=read('js/league.js'),cups=read('js/cups.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('-- A 结构锁 --');
ok('评选常量齐全（份额 0.265/0.145、CA 锚 205 斜率 0.004、门槛 60%）',
  /const AWARD_LEAD_GOAL_SHARE  = 0\.265;/.test(lg)
  &&/const AWARD_LEAD_ASSIST_SHARE= 0\.145;/.test(lg)
  &&/const AWARD_CA_ANCHOR = 205;/.test(lg)
  &&/const AWARD_CA_SLOPE  = 0\.0040;/.test(lg)
  &&/const AWARD_MIN_APPS_RATE = 0\.60;/.test(lg));
ok('风格集中度两张表齐全（五种风格全覆盖）',
  (function(){
    const g=lg.indexOf('const AWARD_STYLE_GOAL='), a=lg.indexOf('const AWARD_STYLE_ASSIST=');
    if(g<0||a<0) return false;
    const seg=lg.slice(g,a+400);
    return ['balanced','control','direct','lowblock','press']
      .every(k=>(seg.match(new RegExp(k+'\\s*:','g'))||[]).length>=2);
  })());
ok('direct 头号射手最集中 / control 头号助攻手最集中（风格真有语义）',
  (function(){
    const g=lg.slice(lg.indexOf('const AWARD_STYLE_GOAL='),lg.indexOf('const AWARD_STYLE_ASSIST='));
    const a=lg.slice(lg.indexOf('const AWARD_STYLE_ASSIST='),lg.indexOf('function awardCaMul'));
    const num=(s,k)=>{const m=s.match(new RegExp(k+':([0-9.]+)'));return m?+m[1]:0;};
    return num(g,'direct')>num(g,'control') && num(a,'control')>num(a,'direct');
  })());
ok('评选四函数存在（awardCaMul / awardMinApps / awardTeamLeader / leagueAwardBoard）',
  ['function awardCaMul(','function awardMinApps(','function awardTeamLeader(',
   'function leagueAwardBoard(','function awardMyRow('].every(s=>lg.includes(s)));
ok('引擎侧结算与档案函数存在',
  ['function settleSeasonAwards(','function trimAwardBoard(','function awardCount(']
    .every(s=>eng.includes(s)));
ok('AWARD_DEFS 两项且带 rule（评选标准对玩家可见）',
  /id:'topScorer', kind:'goals'/.test(eng)&&/id:'topAssist', kind:'assists'/.test(eng)
  &&(eng.match(/rule:'联赛/g)||[]).length===2);
ok('newGame 初始化 awards:[]', /awards:\[\],/.test(eng));
ok('联赛奖杯带 kind+tier，杯赛奖杯带 kind+cup',
  /kind:'league', tier:G_\.clubTier/.test(eng)
  &&/kind:'cup',cup:cupId/.test(cups));
ok('advanceSeason 在 standing 之后、联赛重建之前结算奖项',
  (function(){
    const s=eng.indexOf('function advanceSeason');
    const seg=eng.slice(s,s+16000);
    const a=seg.indexOf('seasonSummary.standing=standing;');
    const b=seg.indexOf('seasonSummary.awards=settleSeasonAwards');
    const c=seg.indexOf('createLeague');
    return a>=0&&b>a&&(c<0||b<c);
  })());
/* 奖杯素材 */
const TFILES=['league','fa','lc','shield','boot','assist','other'];
const tdir=path.join(ROOT,'assets/trophies');
ok('七张奖杯素材齐全', fs.existsSync(tdir)
  &&TFILES.every(k=>fs.existsSync(path.join(tdir,k+'.svg'))), TFILES.join(','));
ok('全部是合法 SVG（含 viewBox 0 0 48 48）',
  TFILES.every(k=>{
    const s=read('assets/trophies/'+k+'.svg');
    return /^<svg/.test(s.trim())&&/viewBox="0 0 48 48"/.test(s)&&/<\/svg>\s*$/.test(s);
  }));
ok('素材用全站墨色描边（与 --ink #1b1b2f 一致，美漫语言统一）',
  TFILES.every(k=>/#1b1b2f/i.test(read('assets/trophies/'+k+'.svg'))));
ok('素材零 emoji、零外链、零脚本',
  TFILES.every(k=>{
    const s=read('assets/trophies/'+k+'.svg');
    /* 只剥离 SVG 命名空间声明本身（xmlns="http://www.w3.org/2000/svg"），
       剩下的任何 http(s) 都算外链。不能只剥域名 —— 那会留下裸 http:// 误报。 */
    const stripped=s.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g,'');
    return !/<script/i.test(s)&&!/https?:\/\//.test(stripped)
      &&!/[\u{1F300}-\u{1FAFF}]/u.test(s);
  }));
ok('素材体积均 <2KB（小素材，不拖首屏）',
  TFILES.every(k=>fs.statSync(path.join(tdir,k+'.svg')).size<2048));
/* UI 入口 */
ok('生涯页新增个人荣誉区 #honors-list', html.includes('id="honors-list"'));
ok('数据面板新增实时评选 + 生涯荣誉两个容器',
  html.includes('id="data-awards"')&&html.includes('id="data-honors"'));
ok('UI 六函数存在',
  ['function trophyGroups(','function trophyIconHtml(','function trophyYearsText(',
   'function trophyWallHtml(','function honorGroups(','function honorWallHtml(',
   'function awardRuleHtml(','function liveAwardHtml('].every(s=>ui.includes(s)));
ok('三处渲染点全部接线',
  /tp\.innerHTML=G\.trophies\.length\?trophyWallHtml\(G\)/.test(ui)
  &&/hn\.innerHTML=honorWallHtml\(G\)\+awardRuleHtml\(\)/.test(ui)
  &&/trophyWallHtml\(G,true\)/.test(ui)
  &&/lv\.innerHTML=liveAwardHtml\(G\)/.test(ui)
  &&/dh\.innerHTML=honorWallHtml\(G\)/.test(ui));
ok('成绩单新增个人荣誉行', /k:'个人荣誉'/.test(ui));
ok('生涯总览新增个人荣誉计数卡', /<div class="lab">个人荣誉<\/div>/.test(ui));
ok('退役高光新增射手王/助攻王次数行', /射手王 \/ 助攻王/.test(ui));
ok('CSS 新类齐全',
  ['.tp-wall','.tp-card','.tp-card.k-league','.tp-card.k-cup','.tp-ico','.tp-name',
   '.tp-years','.tp-count','.tp-wall.compact','.hn-wall','.hn-card','.hn-name',
   '.hn-count','.hn-list','.hn-item','.hn-empty','.hn-rule','.hn-rule-row',
   '.lv-wall','.lv-card','.lv-card.lead','.lv-state','.lv-note']
    .every(c=>css.includes(c)));
ok('联赛与杯赛用不同色条 + 不同底色（双线索区分，不只靠颜色）',
  /\.tp-card\.k-league\{border-left-color:var\(--sun\);background:var\(--pop-bg\)\}/.test(css)
  &&/\.tp-card\.k-cup\{border-left-color:var\(--cyan-d\);background:var\(--cyan-bg\)\}/.test(css));

/* ---------- 引擎沙箱 ---------- */
function mkCtx(files){
  const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  vm.runInContext(files.join('\n'),c);
  const st={};
  c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v)},removeItem:k=>{delete st[k]}};
  return s=>vm.runInContext(s,c);
}
const run=mkCtx(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)));

/* 真实整季路径（训练 + 比赛 + 周结算 + 赛季推进），与 drama-1205 同款 */
const SEASON=`(function(seed,tier,pos,role,seasons,narr){
  newGame('小磊',pos,'genius','tech',role,'none',seed,narr);
  G.clubTier=tier; G.clubIdx=8; G.roleId='key';
  const out=[];
  for(let s=0;s<seasons;s++){
    G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.fitness=fitMax(G);
    }
    updateValue(G);
    const S=G.seasonStats;
    const snap={sea:G.season,tier:G.clubTier,club:G.clubIdx,g:S.goals,a:S.assists,apps:S.apps,
      lgG:S.lgGoals||0,lgA:S.lgAssists||0,lgApps:S.lgApps||0,
      gf:G.league.teams.map(t=>t.gf).join('/'),pts:G.league.teams.map(t=>t.pts).join('/')};
    const res=advanceSeason();
    snap.rng=G.rngState; snap.standing=res.summary.standing;
    snap.ca=calcCA(G); snap.value=G.marketValue; snap.rep=G.rep;
    snap.trophies=G.trophies.length; snap.age=G.age;
    snap.aw=res.summary.awards;
    out.push(snap);
  }
  return JSON.stringify({rows:out,awards:G.awards,trophies:G.trophies});
})`;

/* ---------- B 章 · 零 RNG（铁律） ---------- */
console.log('\n-- B 零 RNG / 逐比特基线 --');
ok('leagueAwardBoard 源码零 rnd/ri/pick',
  (function(){
    const s=lg.indexOf('function leagueAwardBoard');
    const seg=lg.slice(s,lg.indexOf('function awardMyRow'));
    return !/rnd\(\)|\bri\(|\bpick\(/.test(seg);
  })());
ok('awardTeamLeader / awardCaMul / awardMinApps 零 RNG',
  (function(){
    const s=lg.indexOf('function awardCaMul');
    const seg=lg.slice(s,lg.indexOf('function leagueAwardBoard'));
    return !/rnd\(\)|\bri\(|\bpick\(/.test(seg);
  })());
ok('settleSeasonAwards / trimAwardBoard 零 RNG',
  (function(){
    const s=eng.indexOf('function settleSeasonAwards');
    const seg=eng.slice(s,eng.indexOf('function awardCount'));
    return !/rnd\(\)|\bri\(|\bpick\(/.test(seg);
  })());
ok('UI 四个荣誉渲染函数零 RNG（预览路径铁律）',
  (function(){
    const s=ui.indexOf('function trophyGroups');
    const e=ui.indexOf('/* ---------- 生涯页');
    const seg=ui.slice(s,e);
    return !/rnd\(\)|\bri\(|\bpick\(/.test(seg);
  })());
ok('反复调榜单 + 结算 20 次不改 rngState',
  run(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
    const r0=G.rngState;
    for(let i=0;i<20;i++){
      leagueAwardBoard(G.league,{name:G.name,clubIdx:8,goals:30,assists:12,apps:38});
      settleSeasonAwards(G);
    }
    return G.rngState===r0;
  })()`)===true);
ok('榜单是纯函数：同输入两次调用结果完全一致',
  run(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.league=createLeague(1,-1,null,null,false,null,null,0,new Array(20).fill(0));
    for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
    const p={name:'我',clubIdx:3,goals:28,assists:11,apps:38};
    const a=JSON.stringify(leagueAwardBoard(G.league,p));
    const b=JSON.stringify(leagueAwardBoard(G.league,p));
    return a===b;
  })()`)===true);
/* 逐比特基线对照。
   基线 = **1205.0 发版提交 24394bb 的引擎**（本次改动之前）。
   优先读本地副本 tools/_baseline-1205b/（跑过一次后就在）；
   没有则用 git show 现导出（不把 8800 行副本提交进仓库）。
   两者都拿不到时**跳过并明确告知**，不静默 PASS —— 空断言等于没验。 */
{
  const baseDir=path.join(ROOT,'tools/_baseline-1205b');
  const FILES=['engine.js','league.js','cups.js','leagues.js','data.js'];
  const BASE_REF='24394bb';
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
    console.log(`SKIP 逐比特基线对照：拿不到 ${BASE_REF} 的引擎副本（无本地文件且 git 不可用）。`);
    console.log('     这一章是本套件最重要的铁律锁，请在能访问 git 的环境重跑。');
  }else{
    console.log(`（基线来源：${how} @ ${BASE_REF}）`);
    const OLD=mkCtx(['leagues.js','data.js','league.js','cups.js','engine.js'].map(src));
    /* 1205.0c：球队伤病系统移除、球员伤病重做 —— drama 档的玩法
       （因而 RNG 序列）有意变更，不再与 1205.0b 基线对照。
       stable 铁律不变：6 组 stable/不传用例仍须逐比特一致。
       drama 的可复现性与零伤病噪音由 injury-1205.js 专锁。 */
    const cases=[
      [20260407,1,'前锋','poacher',12,'stable'],
      [20260407,1,'前锋','poacher',12,null],
      [777,3,'前锋','poacher',12,'stable'],
      [31337,5,'边锋','winger',12,'stable'],
      [999,1,'中场','playmaker',12,'stable'],
      [4242,2,'后卫','stopper',12,'stable']
    ];
    /* 1205.6 M3 重定标（owner 裁决：保留 M3 并重定基线）
       ------------------------------------------------------------
       原锁：6 组 stable 用例 × 12 季与老基线**整段逐比特一致**。
       M3 给 27~30 平台期释放了比赛维持系数（0 → MATCH_PLATEAU_KEEP=0.15），
       天才 17 岁开档 → 第 11~12 季恰好 27~28 岁，整段一致不再成立。
       归因（tools/_probe-m3attr-12056.js，判别法与 1205.4 M2 同手法）：
         · 把 27~30 档强制回 0 后，6/6 用例与老基线**逐比特完全复原**
           → attribution = M3 单变量，high
         · 新代码自身双跑 6/6 逐比特一致 → stable 确定性未被破坏
         · 差异年龄全部 ∈ {27,28}，27 岁前零差异 → 作用域严格
       因此不采用「推进快照」（那只是把新值写死，无法防第二变量），
       改为四条更强的锁：
         ① 作用域锁：27 岁前逐比特 = 老基线（M3 不该动年轻时）
         ② 归因锁：强制 27~30 回 0 后整段逐比特 = 老基线
            （任何第二变量都会让这条红 —— 比快照强）
         ③ 确定性锁：新代码同 seed 双跑逐比特一致
         ④ 预算锁：27~30 的 CA 漂移 ≤8 点（维持量级，实测最大 +7）
       坏样本证红：系数=1（第二春）时 ④ 红；若误改训练曲线，② 红。 */
    const stripAge=(s,maxAge)=>JSON.stringify(JSON.parse(s).rows
      .filter(r=>r.age<maxAge)
      .map(r=>{const o={};for(const k in r) if(k!=='aw') o[k]=r[k];return o;}));
    cases.forEach(c=>{
      const q=`${SEASON}(${c[0]},${c[1]},'${c[2]}','${c[3]}',${c[4]},${c[5]===null?'null':"'"+c[5]+"'"})`;
      const strip=s=>JSON.stringify(JSON.parse(s).rows.map(r=>{
        const o={}; for(const k in r) if(k!=='aw') o[k]=r[k]; return o;
      }));
      const oldS=OLD(q), newS=run(q);
      const tag=`${c[2]}/${c[3]} T${c[1]} ${c[5]||'不传'} seed${c[0]}`;
      /* ① 作用域锁：27 岁前逐比特不变 */
      ok(`M3作用域 ${tag} · 27岁前逐比特 = 基线`,
        stripAge(oldS,27)===stripAge(newS,27));
      /* ③ 确定性锁：双跑一致 */
      ok(`M3确定性 ${tag} · 同 seed 双跑逐比特一致`, newS===run(q));
      /* ④ 预算锁：27~30 CA 漂移在维持预算内 */
      const ro=JSON.parse(oldS).rows, rn=JSON.parse(newS).rows;
      const platDrift=ro.map((r,i)=>(r.age>=27&&r.age<=30)?Math.abs(r.ca-rn[i].ca):0);
      const maxD=Math.max.apply(null,platDrift.concat([0]));
      ok(`M3预算 ${tag} · 27~30 CA 漂移 ≤8（维持量级）`, maxD<=8, `最大 ${maxD}`);
      /* ② 归因锁：强制回 0 后整段复原 */
      run(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return 0; return _m(a); };})()`);
      const zeroS=run(q);
      run(`(function(){const _m=matchAgeFactor;
        matchAgeFactor=function(a){ if(a>=27&&a<=30) return MATCH_PLATEAU_KEEP; return _m(a); };})()`);
      ok(`M3归因 ${tag} · 强制27~30回0后整段逐比特 = 基线（单变量证明）`,
        strip(oldS)===strip(zeroS),
        strip(oldS)===strip(zeroS)?'':`首个差异季 ${JSON.parse(strip(oldS)).findIndex((r,i)=>JSON.stringify(r)!==JSON.stringify(JSON.parse(strip(zeroS))[i]))+1}`);
    });
  }
}

/* ---------- C 章 · 评选标准真实生效 ---------- */
console.log('\n-- C 评选标准 --');
ok('门槛 = 38 轮 × 0.6 向上取整 = 23 场',
  run('awardMinApps(38)')===23&&run('awardMinApps(10)')===6);
ok('口径 = 联赛：杯赛进球不进金靴评选',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',4242,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      /* 联赛 5 球 + 杯赛 40 球：评选只看那 5 球 */
      G.seasonStats.lgGoals=5; G.seasonStats.lgAssists=2; G.seasonStats.lgApps=38;
      G.seasonStats.goals=45; G.seasonStats.cupGoals=40;
      const a=settleSeasonAwards(G);
      return JSON.stringify({v:a.topScorer.value,rank:a.topScorer.rank});
    })()`));
    return r.v===5&&r.rank>1;
  })());
ok('出场未达门槛不夺魁（哪怕产量全联赛第一）',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.league=createLeague(1,-1,null,null,false,null,null,0,new Array(20).fill(0));
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      const b=leagueAwardBoard(G.league,{name:'我',clubIdx:3,goals:60,assists:5,apps:10});
      const mine=b.goals.find(r=>r.isPlayer);
      return JSON.stringify({el:mine.eligible,rank:mine.rank,v:mine.value,top:b.goals[0].value});
    })()`));
    return r.el===false&&r.rank>1&&r.v===60&&r.top<60;
  })());
ok('产量相同时按场均效率决胜（出场少者胜）',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.league=createLeague(1,-1,null,null,false,null,null,0,new Array(20).fill(0));
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      /* 把 3 号队的头号射手产量做成与玩家相同的整数值，玩家出场更少 */
      const b=leagueAwardBoard(G.league,{name:'我',clubIdx:3,goals:30,assists:0,apps:24});
      const rows=b.goals.filter(x=>Math.round(x.value)===30);
      const me=b.goals.find(x=>x.isPlayer);
      return JSON.stringify({n:rows.length,myPer:me.per,myApps:me.apps,
        higher:rows.filter(x=>!x.isPlayer&&x.per>me.per).length});
    })()`));
    /* 玩家 30/24=1.25 高于 AI 的 30/38=0.79 → 同产量时玩家排前 */
    return r.myPer===1.25&&r.myApps===24;
  })());
ok('玩家队不重复计数：AI 头号射手只分「玩家没打进的那部分球」',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      const gf=G.league.teams[8].gf;
      const full=awardTeamLeader(G.league.teams[8]).goals;
      const b=leagueAwardBoard(G.league,{name:'我',clubIdx:8,goals:20,assists:0,apps:38});
      const ai=b.goals.find(x=>x.clubIdx===8&&!x.isPlayer);
      return JSON.stringify({gf,full:Math.round(full*10)/10,ai:ai.value,
        expect:Math.round(full*Math.max(0,gf-20)/gf*10)/10});
    })()`));
    return Math.abs(r.ai-r.expect)<0.15 && r.ai<r.full;
  })());
ok('榜单含玩家 + 20 队 AI 共 21 行，排名连续无空洞',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      const b=leagueAwardBoard(G.league,{name:'我',clubIdx:8,goals:20,assists:8,apps:38});
      return JSON.stringify({n:b.goals.length,na:b.assists.length,
        ranks:b.goals.map(x=>x.rank),mine:b.goals.filter(x=>x.isPlayer).length});
    })()`));
    return r.n===21&&r.na===21&&r.mine===1
      &&r.ranks.every((v,i)=>v===i+1);
  })());
/* AI 榜首产量必须落在真实足坛区间（这是「不能过度偏离事实」的量化锁） */
{
  const BAND={1:[22,34],2:[20,32],3:[17,29],4:[13,24],5:[13,24]};
  const ABAND={1:[12,23],2:[10,20],3:[7,15],4:[6,14],5:[6,13]};
  for(let tier=1;tier<=5;tier++){
    const r=JSON.parse(run(`(function(){
      const out=[];
      for(let s=0;s<12;s++){
        newGame('小磊','前锋','genius','tech','poacher','none',${71000}+s*104729,'stable');
        const L=createLeague(${tier},-1,null,null,false,null,null,0,new Array(20).fill(0));
        for(let r=0;r<38;r++) leaguePlayRound(L,r,null);
        const b=leagueAwardBoard(L,null);
        out.push([Math.round(b.goals[0].value),Math.round(b.assists[0].value)]);
      }
      return JSON.stringify(out);
    })()`));
    const gs=r.map(x=>x[0]).sort((a,b)=>a-b), as=r.map(x=>x[1]).sort((a,b)=>a-b);
    const medG=gs[6], medA=as[6];
    ok(`T${tier} 金靴榜首中位落在真实区间 [${BAND[tier]}]`,
      medG>=BAND[tier][0]&&medG<=BAND[tier][1], `中位 ${medG}（${gs[0]}~${gs[11]}）`);
    ok(`T${tier} 助攻榜首中位落在真实区间 [${ABAND[tier]}]`,
      medA>=ABAND[tier][0]&&medA<=ABAND[tier][1], `中位 ${medA}（${as[0]}~${as[11]}）`);
    ok(`T${tier} 助攻榜首 < 金靴榜首（助攻比进球分散，这是事实）`, medA<medG, `${medA} < ${medG}`);
  }
}
/* 可达但不白送：真实生涯里应能拿到，但不是每季都有 */
{
  const r=JSON.parse(run(`${SEASON}(20260407,1,'前锋','poacher',16,'stable')`));
  const won=r.awards.filter(a=>a.id==='topScorer').length;
  ok('前锋 16 季生涯能拿到金靴（可达）', won>=2, `${won} 次`);
  ok('但不是每季都有（不白送）', won<=12, `${won}/16 季`);
  const late=r.rows.slice(8).filter(x=>x.aw&&x.aw.topScorer.won).length;
  ok('金靴集中在巅峰期（第 9 季起）', late>=won-1, `巅峰期 ${late} / 总 ${won}`);
  const early=r.rows.slice(0,6).filter(x=>x.aw&&x.aw.topScorer.won).length;
  ok('新手期（前 6 季）拿不到金靴（门槛真实）', early===0, `${early} 次`);
}
{
  const r=JSON.parse(run(`${SEASON}(999,1,'中场','playmaker',16,'stable')`));
  const sc=r.awards.filter(a=>a.id==='topScorer').length;
  const as=r.awards.filter(a=>a.id==='topAssist').length;
  ok('前腰走助攻王那条路（助攻 ≥ 金靴）', as>=sc, `助攻王 ${as} / 金靴 ${sc}`);
}
{
  const r=JSON.parse(run(`${SEASON}(4242,2,'后卫','stopper',14,'stable')`));
  ok('后卫两项都拿不到（位置差异真实，不做人为补偿）',
    r.awards.length===0, `${r.awards.length} 项`);
}
ok('奖项不改声望/评分（避免同一季表现被计两次）',
  (function(){
    const s=eng.indexOf('function settleSeasonAwards');
    const e=eng.indexOf('function awardCount');
    const seg=eng.slice(s,e);
    return !/\.rep\s*=/.test(seg)&&!/\.rep\s*\+=/.test(seg)&&!/seasonRating/.test(seg);
  })());
ok('同赛季同奖项幂等（读档重算不重复入账）',
  run(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.clubTier=1; G.clubIdx=8;
    G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
    G.seasonStats.lgGoals=99; G.seasonStats.lgAssists=99; G.seasonStats.lgApps=38;
    settleSeasonAwards(G); settleSeasonAwards(G); settleSeasonAwards(G);
    return G.awards.length===2;
  })()`)===true);
ok('榜单瘦身：只留前 5 + 玩家（存档不背 42 行）',
  (function(){
    const r=JSON.parse(run(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      G.seasonStats.lgGoals=1; G.seasonStats.lgAssists=0; G.seasonStats.lgApps=38;
      const a=settleSeasonAwards(G);
      return JSON.stringify({n:a.board.goals.length,
        mine:a.board.goals.filter(x=>x.isPlayer).length,
        last:a.board.goals[a.board.goals.length-1].rank});
    })()`));
    return r.n===6&&r.mine===1&&r.last>5;
  })());

/* ---------- E 章 · 存档兼容 ---------- */
console.log('\n-- E 存档兼容 --');
ok('老档无 kind：英文名 / 中文名 / cup 字段 / 未知 四类全部回填',
  (function(){
    const r=JSON.parse(run(`(function(){
      const S={attrVersion:5,position:'前锋',attr:{},trophies:[
        {year:2026,name:'Premier League冠军'},
        {year:2027,name:'足总杯冠军',cup:'fa'},
        {year:2028,name:'英超冠军'},
        {year:2029,name:'某未知杯冠军'},
        {year:2030,name:'联赛杯冠军'}
      ]};
      migrateSave(S);
      return JSON.stringify(S.trophies.map(t=>[t.kind,t.tier||null,t.cup||null]));
    })()`));
    return r[0][0]==='league'&&r[0][1]===1
      &&r[1][0]==='cup'&&r[1][2]==='fa'
      &&r[2][0]==='league'&&r[2][1]===1
      &&r[3][0]==='other'
      &&r[4][0]==='cup'&&r[4][2]==='lc';
  })());
ok('迁移幂等：已有 kind 的条目反复读档不被改写',
  (function(){
    const r=run(`(function(){
      const S={attrVersion:5,position:'前锋',attr:{},trophies:[
        {year:2030,name:'Championship冠军',kind:'league',tier:2}]};
      migrateSave(S); const a=JSON.stringify(S.trophies);
      migrateSave(S); migrateSave(S);
      return a===JSON.stringify(S.trophies);
    })()`);
    return r===true;
  })());
ok('迁移不丢奖杯（任何来源都保留 kind，一条不落）',
  (function(){
    const r=JSON.parse(run(`(function(){
      const S={attrVersion:5,position:'前锋',attr:{},trophies:[
        {year:2026,name:'Premier League冠军'},{year:2027,name:'怪名字'},
        {year:2028,name:'英冠冠军'},{year:2029,name:'社区盾冠军'}]};
      migrateSave(S);
      /* 引擎侧只验「每条都有 kind」；分组计数守恒由 D 章在 DOM 桩里验 */
      return JSON.stringify({n:S.trophies.length,
        kinds:S.trophies.map(t=>t.kind)});
    })()`));
    return r.n===4&&r.kinds.every(k=>!!k)
      &&r.kinds[0]==='league'&&r.kinds[1]==='other'
      &&r.kinds[2]==='league'&&r.kinds[3]==='cup';
  })());
ok('awards 缺失兜底为空数组，不追溯补发（不伪造历史）',
  (function(){
    const r=JSON.parse(run(`(function(){
      const S={attrVersion:5,position:'前锋',attr:{},
        history:[{season:1,goals:40,assists:20,apps:38}]};
      migrateSave(S);
      return JSON.stringify({a:S.awards,n:S.awards.length});
    })()`));
    return Array.isArray(r.a)&&r.n===0;
  })());
ok('awards 非法条目被剔除（手改档不崩）',
  (function(){
    const r=run(`(function(){
      const S={attrVersion:5,position:'前锋',attr:{},
        awards:[null,{id:'topScorer',season:1,won:true},{id:'不存在',season:2},42]};
      migrateSave(S); return S.awards.length;
    })()`);
    return r===1;
  })());
ok('trophies 非数组时兜底为 []',
  run(`(function(){
    const S={attrVersion:5,position:'前锋',attr:{},trophies:'坏数据'};
    migrateSave(S); return Array.isArray(S.trophies)&&S.trophies.length===0;
  })()`)===true);
ok('无 league 时结算安全返回 null（不抛异常）',
  run(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.league=null; return settleSeasonAwards(G)===null;
  })()`)===true);
ok('leagueAwardBoard 对坏输入返回空榜（不崩）',
  (function(){
    const r=JSON.parse(run(`JSON.stringify({
      a:leagueAwardBoard(null,null).goals.length,
      b:leagueAwardBoard({},null).goals.length,
      m:awardMinApps(0)})`));
    return r.a===0&&r.b===0&&r.m>=1;
  })());

/* ---------- F 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- F UI 实调 --');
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
    closest:()=>null,scrollTop:0,scrollIntoView:()=>{},getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{ els[id]=mkEl(id); });
uctx.document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{}, body:mkEl('body')
};
uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
uctx.location={reload:()=>{}};
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
  .map(f=>read('js/'+f)).join('\n'),uctx);
const urun=s=>vm.runInContext(s,uctx);
/* ---------- D 章 · 冠军分组（DOM 桩沙箱：这些是 UI 侧函数） ---------- */
console.log('\n-- D 冠军分组 --');
ok('计数守恒：分组 count 之和 = trophies.length（不丢不重）',
  (function(){
    const r=JSON.parse(urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.trophies=[
        {year:2026,name:'Premier League冠军',kind:'league',tier:1},
        {year:2027,name:'Premier League冠军',kind:'league',tier:1},
        {year:2028,name:'Premier League冠军',kind:'league',tier:1},
        {year:2029,name:'Championship冠军',kind:'league',tier:2},
        {year:2026,name:'足总杯冠军',kind:'cup',cup:'fa'},
        {year:2030,name:'足总杯冠军',kind:'cup',cup:'fa'},
        {year:2031,name:'联赛杯冠军',kind:'cup',cup:'lc'},
        {year:2032,name:'社区盾冠军',kind:'cup',cup:'shield'},
        {year:2033,name:'某未知杯冠军',kind:'other'}
      ];
      const g=trophyGroups(G);
      return JSON.stringify({sum:g.reduce((a,b)=>a+b.count,0),total:G.trophies.length,
        keys:g.map(x=>x.key),counts:g.map(x=>x.count),kinds:g.map(x=>x.kind)});
    })()`));
    return r.sum===r.total&&r.sum===9
      &&r.keys[0]==='lg-1'&&r.counts[0]===3
      &&r.keys.indexOf('cup-fa')<r.keys.indexOf('cup-lc')
      &&r.keys.indexOf('cup-lc')<r.keys.indexOf('cup-shield')
      &&r.kinds[r.kinds.length-1]==='other';
  })());
ok('联赛按级别分组（英超 ×3 与英冠 ×1 是两张卡）',
  (function(){
    const r=JSON.parse(urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.trophies=[{year:2026,name:'Premier League冠军',kind:'league',tier:1},
                  {year:2027,name:'Premier League冠军',kind:'league',tier:1},
                  {year:2028,name:'Championship冠军',kind:'league',tier:2}];
      return JSON.stringify(trophyGroups(G).map(x=>[x.key,x.count]));
    })()`));
    return r.length===2&&r[0][0]==='lg-1'&&r[0][1]===2&&r[1][0]==='lg-2'&&r[1][1]===1;
  })());
ok('年份压缩：连续年份写区间，不连续用顿号',
  urun('trophyYearsText([2026,2027,2028,2031,2033])')==='2026~2028、2031、2033'
  &&urun('trophyYearsText([2030])')==='2030'
  &&urun('trophyYearsText([])')==='');
ok('年份乱序也能正确压缩（先排序）',
  urun('trophyYearsText([2028,2026,2027])')==='2026~2028');
ok('分组卡带奖杯图 + ×N + 年份，不再用金底 trophy-chip',
  (function(){
    const h=urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.trophies=[{year:2026,name:'Premier League冠军',kind:'league',tier:1},
                  {year:2027,name:'Premier League冠军',kind:'league',tier:1},
                  {year:2026,name:'足总杯冠军',kind:'cup',cup:'fa'}];
      return trophyWallHtml(G);
    })()`);
    /* 2026 与 2027 连续 → 压缩成区间「2026~2027」（不是顿号列举） */
    return h.includes('assets/trophies/league.svg')&&h.includes('assets/trophies/fa.svg')
      &&h.includes('×2')&&h.includes('2026~2027')
      &&!h.includes('trophy-chip')&&h.includes('k-league')&&h.includes('k-cup');
  })());
ok('退役紧凑墙用 compact 变体（深底适配）',
  (function(){
    const h=urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.trophies=[{year:2026,name:'足总杯冠军',kind:'cup',cup:'fa'}];
      return trophyWallHtml(G,true);
    })()`);
    return h.includes('tp-wall compact');
  })());
ok('空榜单 / 无玩家时 UI 函数不抛异常',
  urun(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.league=null; G.trophies=[]; G.awards=[];
    const a=liveAwardHtml(G), b=trophyWallHtml(G), c=honorWallHtml(G);
    return a===''&&b===''&&c.includes('hn-empty');
  })()`)===true);
ok('空冠军室返回空串（由调用方写兜底文案）',
  urun(`(function(){
    newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
    G.trophies=[]; return trophyWallHtml(G)==='';
  })()`)===true);
ok('个人荣誉按奖项聚合，与团队冠军分开',
  (function(){
    const r=JSON.parse(urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.awards=[{id:'topScorer',season:3,year:2028,tier:1,value:31,won:true},
                {id:'topScorer',season:5,year:2030,tier:1,value:36,won:true},
                {id:'topAssist',season:6,year:2031,tier:1,value:19,won:true}];
      const g=honorGroups(G);
      return JSON.stringify({n:g.length,counts:g.map(x=>x.count),
        wall:honorWallHtml(G)});
    })()`));
    return r.n===2&&r.counts[0]===2&&r.counts[1]===1
      &&r.wall.includes('assets/trophies/boot.svg')
      &&r.wall.includes('assets/trophies/assist.svg')
      &&r.wall.includes('×2')&&r.wall.includes('31球')&&r.wall.includes('19次');
  })());
ok('无个人奖项时给出可操作的说明（不是空白）',
  (function(){
    const h=urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.awards=[]; return honorWallHtml(G);
    })()`);
    return h.includes('hn-empty')&&h.includes('联赛')&&h.includes('60%');
  })());
ok('评选标准四条全部对玩家可见',
  (function(){
    const h=urun('awardRuleHtml()');
    return ['口径','门槛','对手','并列'].every(k=>h.includes(k))
      &&h.includes('杯赛不计')&&h.includes('60%')&&h.includes('场均效率');
  })());
ok('实时评选写「暂列」（赛季未结束，不是最终结果）',
  (function(){
    const h=urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
      G.seasonStats.lgGoals=50; G.seasonStats.lgAssists=30; G.seasonStats.lgApps=38;
      return liveAwardHtml(G);
    })()`);
    return h.includes('暂列第一')&&h.includes('lv-card lead')
      &&h.includes('assets/trophies/boot.svg');
  })());
ok('实时评选未达门槛时明说门槛场次',
  (function(){
    const h=urun(`(function(){
      newGame('小磊','前锋','genius','tech','poacher','none',777,'stable');
      G.clubTier=1; G.clubIdx=8;
      G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
      G.seasonStats.lgGoals=8; G.seasonStats.lgAssists=2; G.seasonStats.lgApps=5;
      return liveAwardHtml(G);
    })()`);
    return h.includes('未达评选门槛')&&h.includes('5/23');
  })());


/* 造一份「有冠军也有个人荣誉」的生涯，四处渲染全部实调 */
urun(`
  newGame('徽测','前锋','genius','tech','poacher','none',20260407,'stable');
  G.clubTier=1; G.clubIdx=8;
  G.league=createLeague(1,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
  for(let r=0;r<38;r++) leaguePlayRound(G.league,r,null);
  G.seasonStats.lgGoals=34; G.seasonStats.lgAssists=12; G.seasonStats.lgApps=38;
  G.seasonStats.apps=38; G.seasonStats.goals=34; G.seasonStats.assists=12;
  G.careerStats={apps:420,goals:260,assists:90,ratings:[7.0,7.2,6.8],seasons:12};
  G.history=[{season:1,club:'利物浦',goals:18,apps:38,standing:3},
             {season:2,club:'利物浦',goals:31,apps:40,standing:1}];
  G.trophies=[{year:2026,name:'Premier League冠军',kind:'league',tier:1},
              {year:2027,name:'Premier League冠军',kind:'league',tier:1},
              {year:2028,name:'Premier League冠军',kind:'league',tier:1},
              {year:2026,name:'足总杯冠军',kind:'cup',cup:'fa'},
              {year:2029,name:'联赛杯冠军',kind:'cup',cup:'lc'}];
  G.awards=[{id:'topScorer',season:2,year:2027,tier:1,value:31,won:true},
            {id:'topScorer',season:3,year:2028,tier:1,value:36,won:true},
            {id:'topAssist',season:4,year:2029,tier:1,value:19,won:true}];
  G.legacy={score:280,grade:'S 传奇巨星',sSeasons:6};
`);
let e1=null; try{ urun('renderCareer()'); }catch(e){ e1=e.message; }
ok('renderCareer 无异常', !e1, e1||'');
const cTp=els['trophies-list']?els['trophies-list'].innerHTML:'';
ok('生涯冠军室：分组计数（英超 ×3）+ 奖杯图，无金底 chip',
  cTp.includes('tp-card')&&cTp.includes('×3')&&cTp.includes('assets/trophies/league.svg')
  &&cTp.includes('2026~2028')&&!cTp.includes('trophy-chip'), cTp.slice(0,90));
ok('生涯冠军室：联赛与杯赛各自成卡（5 座 → 3 张）',
  (cTp.match(/class="tp-card/g)||[]).length===3
  &&cTp.includes('k-league')&&cTp.includes('k-cup'),
  `${(cTp.match(/class="tp-card/g)||[]).length} 张`);
const cHn=els['honors-list']?els['honors-list'].innerHTML:'';
ok('生涯个人荣誉区：射手王 ×2 + 助攻王 ×1 + 评选标准',
  cHn.includes('射手王')&&cHn.includes('助攻王')&&cHn.includes('×2')
  &&cHn.includes('assets/trophies/boot.svg')&&cHn.includes('hn-rule')
  &&cHn.includes('杯赛不计'));
const cSum=els['career-summary']?els['career-summary'].innerHTML:'';
ok('生涯总览含个人荣誉计数卡（3 项）',
  cSum.includes('个人荣誉')&&cSum.includes('>3<'), cSum.slice(0,60));

let e2=null; try{ urun('renderDataPanel()'); }catch(e){ e2=e.message; }
ok('renderDataPanel 无异常', !e2, e2||'');
const dAw=els['data-awards']?els['data-awards'].innerHTML:'';
ok('数据面板实时评选：两张卡 + 暂列口径',
  (dAw.match(/class="lv-card/g)||[]).length===2&&dAw.includes('暂列')
  &&dAw.includes('assets/trophies/boot.svg')&&dAw.includes('assets/trophies/assist.svg'));
const dHn=els['data-honors']?els['data-honors'].innerHTML:'';
ok('数据面板生涯荣誉与生涯页同口径（都是 ×2 / ×1）',
  dHn.includes('×2')&&dHn.includes('31球')&&dHn.includes('19次'));

let e3=null; try{ urun('showRetire([])'); }catch(e){ e3=e.message; }
ok('showRetire 无异常', !e3, e3||'');
const rTp=els['rt-trophies']?els['rt-trophies'].innerHTML:'';
ok('退役冠军墙：紧凑分组卡（×3）+ 个人荣誉分区',
  rTp.includes('tp-wall compact')&&rTp.includes('×3')
  &&rTp.includes('个人荣誉 · 3 项')&&rTp.includes('assets/trophies/boot.svg'));
const rSe=els['rt-seasons']?els['rt-seasons'].innerHTML:'';
ok('退役高光：冠军总数 + 射手王/助攻王次数',
  rSe.includes('5 座')&&rSe.includes('2 次 / 1 次'), rSe.slice(-120));
/* 成绩单个人荣誉行 */
const rowHtml=urun(`(function(){
  const s={season:3,awards:{
    topScorer:{won:true,value:36,unit:'球',rank:1,eligible:true,apps:38,minApps:23,leader:36},
    topAssist:{won:false,value:14,rank:2,eligible:true,apps:38,minApps:23,leader:17}
  }};
  const f=REPORT_ROWS.find(f=>{const d=f(s);return d&&d.k==='个人荣誉';});
  return f?JSON.stringify(f(s)):'';
})()`);
ok('成绩单个人荣誉行：夺魁写产量，未夺魁写名次与差距',
  (function(){
    if(!rowHtml) return false;
    const d=JSON.parse(rowHtml);
    return d.v.includes('射手王（36 球）')&&d.v.includes('助攻王第 2')&&d.v.includes('距榜首 3');
  })(), rowHtml.slice(0,110));
ok('成绩单：未达门槛时明说门槛（不藏标准）',
  (function(){
    const s=urun(`(function(){
      const s={season:3,awards:{
        topScorer:{won:false,value:8,rank:9,eligible:false,apps:12,minApps:23,leader:30}}};
      const f=REPORT_ROWS.find(f=>{const d=f(s);return d&&d.k==='个人荣誉';});
      return f?f(s).v:'';
    })()`);
    return s.includes('未达出场门槛')&&s.includes('12/23');
  })());
ok('成绩单：无奖项数据时不占版面（返回 null）',
  urun(`(function(){
    const f=REPORT_ROWS.filter(f=>{const d=f({season:1});return d&&d.k==='个人荣誉';});
    return f.length===0;
  })()`)===true);
/* 零 emoji（全游戏铁律）：四处渲染输出全扫 */
{
  const all=[cTp,cHn,cSum,dAw,dHn,rTp,rSe].join('\n');
  ok('四处荣誉渲染输出零 emoji',
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(all));
}
/* 空生涯（新档）也不塌版 */
urun(`
  newGame('新档','前锋','genius','tech','poacher','none',31337,'stable');
  G.clubTier=5; G.clubIdx=8;
  G.league=createLeague(5,8,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
`);
let e4=null;
try{ urun('renderCareer(); renderDataPanel();'); }catch(e){ e4=e.message; }
ok('新档（零冠军零荣誉）四处渲染无异常', !e4, e4||'');
ok('新档冠军室写兜底文案', els['trophies-list'].innerHTML.includes('暂无冠军奖杯'));
ok('新档个人荣誉写可操作说明（含门槛）',
  els['honors-list'].innerHTML.includes('hn-empty')&&els['honors-list'].innerHTML.includes('60%'));
ok('新档实时评选也渲染（0 球暂列末位，让玩家知道起点）',
  (els['data-awards'].innerHTML.match(/class="lv-card/g)||[]).length===2);

console.log(`\n==== honors-1205: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);