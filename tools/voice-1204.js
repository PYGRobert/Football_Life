/* ============================================================
   1204.4 话语权系统回归
   ------------------------------------------------------------
   用户定案：薪资不是可支配的钱，而是更衣室地位 → 话语权。
     话语权 = 薪资地位(0~50) + 留队年资(0~30) + 上季表现(0~20)
   每休赛期只能提一个要求（补强 40 / 战术倾斜 55 / 设施改善 70），
   球队有概率拒绝；拒绝不扣机会但掉声望，且该要求本休赛期作废。

   A 章 · 结构锁：引擎函数/常量/状态字段/UI 入口/CSS/HTML
   B 章 · 公式验证：薪资地位随俱乐部财力、年资、表现（确定性零 RNG）
   C 章 · 结算纪律：留队才长年资、转会清零、每季重置机会
   D 章 · 要求机制：门槛/成功率/拒绝代价/一次机会/同种不可重提
   E 章 · 效果护栏：补强上限与流失、倾斜是取舍不是白拿、设施恢复
   F 章 · 存档兼容：migrateSave 兜底 + 往返 + 老档恢复率不变
   G 章 · UI 实调：方格/面板/三张卡/确认层 extra 生命周期（DOM 桩）
   运行：node tools/voice-1204.js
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
      eng=read('js/engine.js'),lgs=read('js/leagues.js'),lg=read('js/league.js'),cups=read('js/cups.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('\n-- A 结构锁 --');
ok('voiceScore 确定性话语权函数存在', /function voiceScore\(g\)\{/.test(eng));
ok('clubTopPay 俱乐部顶薪函数存在', /function clubTopPay\(g,tier,clubIdx\)\{/.test(eng));
ok('makeDemand 要求入口存在', /function makeDemand\(g,kind\)\{/.test(eng));
ok('demandChance 成功率函数存在', /function demandChance\(voice,kind\)\{/.test(eng));
ok('三分量满分：薪资 50 / 年资 30 / 表现 S=20',
  /const VOICE_PAY_MAX=50;/.test(eng)&&/const VOICE_TENURE_MAX=30;/.test(eng)
  &&/const VOICE_FORM=\{S:20,A:14,B:8,C:3\};/.test(eng));
ok('年资每季 +6（5 季封顶 30）', /const VOICE_TENURE_PER_SEASON=6;/.test(eng));
ok('四档门槛 40/40/55/55（1204.7 新增加薪 + 设施降门槛）',
  /const VOICE_REQ_MIN=\{reinforce:40, payrise:40, tactics:55, facility:55\};/.test(eng));
ok('每休赛期只能提 1 个要求', /const VOICE_DEMANDS_PER_OFFSEASON=1;/.test(eng));
ok('拒绝掉 2 点声望', /const VOICE_REFUSE_REP=2;/.test(eng));
ok('顶薪表五级 × 四档齐全',
  /const CLUB_TOP_PAY=\{/.test(eng)
  &&/1:\{title:400, upper:300, safe:220, releg:170\}/.test(eng)
  &&/5:\{title:10,  upper:7,   safe:5,   releg:4\}/.test(eng));
ok('周薪上限改随俱乐部财力（小球队给不起高薪）+ 加薪倍率在重算后生效',
  /const payCap=Math\.min\(SALARY_CEIL,clubTopPay\(G_\)\);/.test(eng)
  &&/const bonus=clamp\(\(G_\.salaryBonus\|\|0\),0,PAYRISE_CAP\);/.test(eng)
  &&/G_\.salary=Math\.round\(clamp\(v\*0\.08\*\(1\+bonus\),0\.8,payCap\)\*10\)\/10;/.test(eng));
ok('续约加薪常量与封顶判定（1204.7）',
  /const PAYRISE_MIN=0\.15;/.test(eng)&&/const PAYRISE_MAX=0\.25;/.test(eng)
  &&/const PAYRISE_CAP=1\.0;/.test(eng)
  &&/function payCapOf\(g\)\{/.test(eng)&&/function payRiseMaxed\(g\)\{/.test(eng)
  &&/if\(kind==='payrise'&&payRiseMaxed\(gg\)\)/.test(eng));
ok('加薪倍率随转会清零（旧合同不带去新东家）',
  /G_\.salaryBonus=0;/.test(eng)&&/G\.salaryBonus=0;/.test(eng)
  &&/if\(typeof S\.salaryBonus!=='number'\) S\.salaryBonus=0;/.test(eng));
ok('newGame 初始化话语权字段',
  /tenureSeasons:0, demandLeft:1, demandTried:\[\], demandLog:\[\],/.test(eng)
  &&/clubBoost:0, tacticsTilt:false, facilityTier:0, salaryBonus:0,/.test(eng));
ok('advanceSeason 重置要求机会与尝试记录',
  /G_\.demandLeft=VOICE_DEMANDS_PER_OFFSEASON;/.test(eng)&&/G_\.demandTried=\[\];/.test(eng));
ok('advanceSeason 末尾按「是否留队」结算年资',
  /const stayedClub=!seasonSummary\.newClub/.test(eng)
  &&/G_\.tenureSeasons=Math\.min\(VOICE_TENURE_MAX\/VOICE_TENURE_PER_SEASON,\(G_\.tenureSeasons\|\|0\)\+1\);/.test(eng)
  &&/G_\.tenureSeasons=0;/.test(eng));
ok('acceptOffer 永久转会清零年资与俱乐部资产',
  /G\.tenureSeasons=0;\n  G\.clubBoost=0;\n  G\.tacticsTilt=false;\n  G\.facilityTier=0;/.test(eng));
ok('migrateSave 兜底全部话语权字段',
  /if\(typeof S\.tenureSeasons!=='number'\) S\.tenureSeasons=0;/.test(eng)
  &&/if\(typeof S\.demandLeft!=='number'\) S\.demandLeft=VOICE_DEMANDS_PER_OFFSEASON;/.test(eng)
  &&/if\(!Array\.isArray\(S\.demandTried\)\) S\.demandTried=\[\];/.test(eng)
  &&/if\(!Array\.isArray\(S\.demandLog\)\) S\.demandLog=\[\];/.test(eng)
  &&/if\(typeof S\.clubBoost!=='number'\) S\.clubBoost=0;/.test(eng)
  &&/if\(typeof S\.facilityTier!=='number'\) S\.facilityTier=0;/.test(eng)
  &&/S\.tacticsTilt=!!S\.tacticsTilt;/.test(eng));
ok('leagueStrength 接 clubBoost 第 8 参（只抬玩家队基本盘）',
  /function leagueStrength\(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost\)\{/.test(lgs)
  &&/if\(isMyClub && clubBoost>0\)\{/.test(lgs));
ok('createLeague 透传 clubBoost',
  /function createLeague\(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost\)\{/.test(lg)
  &&/playerCrestKey, clubBoost\|\|0\);/.test(lg));
ok('advanceSeason 重建联赛带补强点数',
  /G_\.clubName, G_\.clubCrestKey, G_\.clubBoost\|\|0\);/.test(eng));
ok('补强流失在联赛重建之前结算（否则新季表带旧点数）',
  eng.indexOf('G_.clubBoost=Math.max(0,G_.clubBoost-REINFORCE_DECAY)')
  < eng.indexOf('G_.league=createLeague(G_.clubTier, G_.clubIdx, groupRanks'));
ok('恢复率改走设施加成函数（引擎 + 杯赛三处）',
  /function fitRecoverRest\(g\)\{/.test(eng)&&/function fitRecoverTrain\(g\)\{/.test(eng)
  &&/gain=max\*fitRecoverTrain\(g\)\/100;/.test(eng)
  &&/gain=max\*fitRecoverRest\(g\)\/100;/.test(eng)
  &&/fitRecoverRest\(gg\)\/100/.test(cups)
  &&!/max\*FIT_RECOVER_REST\/100/.test(cups));
ok('战术倾斜：角色差异化 raw 乘数 + cap +5%（硬顶 0.90）',
  /const TILT_RAW_FINISH=1\.12;/.test(eng)&&/const TILT_RAW_BUILD=1\.10;/.test(eng)
  &&/const TILT_SHARE_BONUS=0\.05;/.test(eng)
  &&/const TILT_FINISH_ROLES=\{poacher:1,target:1,insidef:1\};/.test(eng)
  &&/cap=Math\.min\(0\.90,cap\+TILT_SHARE_BONUS\);/.test(eng)
  &&/raw\*=tiltRawMul\(gg\);/.test(eng));
ok('战术倾斜代价：球队整体 xG ×0.98',
  /const TILT_TEAM_XG=0\.98;/.test(eng)
  &&/const tiltXG=G_\.tacticsTilt\?TILT_TEAM_XG:1;/.test(eng)
  &&/\*tacXG\*tiltXG,0\.45,3\.6\)/.test(eng));
ok('persScale 分母不带倾斜 + 上限放开（1204.7：否则加成被抵消/钳掉）',
  /const persRaw=persGoalRaw\(G_,oppDef,bigChance\);/.test(eng)
  &&/const tiltGoalMul=G_\.tacticsTilt\?tiltRawMul\(G_\):1;/.test(eng)
  &&/const persScale=clamp\(persXG\/persRaw,0\.15,tiltGoalMul\);/.test(eng));
ok('战术倾斜只覆盖一季（赛季推进即失效）', /G_\.tacticsTilt=false;/.test(eng));
ok('补强上限 24 / 每季流失 3 / 设施上限 3（1204.6 引援校准）',
  /const REINFORCE_CAP=24;/.test(eng)&&/const REINFORCE_DECAY=3;/.test(eng)
  &&/const FACILITY_CAP=3;/.test(eng));
ok('单次引援 4~8 点（对标下级冠军→本级保级水平）',
  /const REINFORCE_GAIN_MIN=4;/.test(eng)&&/const REINFORCE_GAIN_MAX=8;/.test(eng)
  &&/const add=ri\(REINFORCE_GAIN_MIN,REINFORCE_GAIN_MAX\);/.test(eng));
ok('每点补强 +1% 进攻（leagues.js 量纲）',
  /const REINFORCE_ATK_PER_PT = 0\.01;/.test(lgs));
ok('设施满级 + 医疗中心已成才拒收（maxed，掷骰前拦截）',
  /if\(kind==='facility'&&\(gg\.facilityTier\|\|0\)>=FACILITY_CAP&&\(gg\.medicalTier\|\|0\)>=1\)\s*\n\s*return \{ok:false,reason:'maxed'/.test(eng));
ok('医疗中心：常量 + 衰退概率乘子 + 满级续建分支（1204.7）',
  /const MEDICAL_DECAY_MUL=0\.85;/.test(eng)
  &&/const decayMul=\(G\.medicalTier\|\|0\)>0\?MEDICAL_DECAY_MUL:1;/.test(eng)
  &&/rnd\(\)<Math\.min\(0\.6,-af\*1\.1\)\*decayMul/.test(eng)
  &&/gg\.medicalTier=1;/.test(eng));
ok('医疗中心随转会清零 + 读档兜底',
  /G\.medicalTier=0;/.test(eng)
  &&/if\(typeof S\.medicalTier!=='number'\) S\.medicalTier=0;/.test(eng));
ok('UI：renderVoice / doDemand 存在',
  /function renderVoice\(\)\{/.test(ui)&&/function doDemand\(kind\)\{/.test(ui));
ok('UI：休赛期方格绑定 + 封面渲染',
  /vo\.onclick=\(\)=>\{ renderVoice\(\); openPanel\('ov-voice'\); \}/.test(ui)
  &&/\$\('#os-voice-score'\)/.test(ui)&&/\$\('#os-voice-sub'\)/.test(ui));
ok('UI：合同面板显示队内顶薪与话语权',
  /\['队内顶薪', `约 \$\{moneyWk\(v\.top\)\} \/ 周`\]/.test(ui)
  &&/\['话语权',/.test(ui));
ok('UI：结果反馈走 openConfirm 的 extra（不残留）',
  /extra:`<div class="vo-result">/.test(ui)
  &&!/insertAdjacentHTML\('afterend',\s*`<div class="vo-result/.test(ui));
ok('HTML：话语权方格 + 面板 + 六个挂载点',
  html.includes('id="os-voice"')&&html.includes('id="ov-voice"')
  &&['vo-total','vo-chance','vo-bar','vo-legend','vo-why','vo-reqs','vo-log']
    .every(id=>html.includes('id="'+id+'"')));
ok('HTML：面板有关闭按钮', /data-close="ov-voice"/.test(html));
ok('CSS：方格色 + 面板样式齐全',
  css.includes('.tile.t-voice')&&css.includes('.vo-score')&&css.includes('.vo-bar')
  &&css.includes('.vo-req')&&css.includes('.vo-btn')&&css.includes('.vo-result'));
/* 布局护栏：5 格不能排成 3 行正方（末行留空 + 顶穿视口）。
   话语权格必须横贯整行且显式关掉 aspect-ratio（否则宽 452 → 高 452）。 */
ok('CSS：话语权格横贯整行 + aspect-ratio:auto（防 3 行溢出）',
  /\.tile\.t-wide\{grid-column:1\/-1;aspect-ratio:auto;/.test(css)
  &&css.includes('.vo-cover-score')&&css.includes('.vo-cover-txt'));
ok('HTML：话语权格挂 t-wide 宽幅类', /class="tile t-voice t-wide" id="os-voice"/.test(html));
ok('HTML：休赛期仍是 4 正方格 + 1 宽幅格',
  (html.slice(html.indexOf('<section id="offseason"'),
    html.indexOf('</section>',html.indexOf('<section id="offseason"')))
    .match(/class="tile /g)||[]).length===5);
ok('版本号已 bump 到 202612041000（7 处）',
  (html.match(/202612041000/g)||[]).length===7&&!html.includes('202612040900'));

/* ---------- 引擎上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
/* 构造画像：级别 + 星级 + 年龄 + 池位，踢一季生成 summary */
const MK=`(function(tier,stars,age,seed,idx){
  newGame('话语权','前锋','genius','tech','poacher','none',seed);
  G.clubTier=tier; G.clubIdx=idx==null?8:idx; G.roleId='key'; G.age=age;
  ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(stars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
  const targetCA=leagueCAMean(tier)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const sc=targetCA/ca0;
  ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
  G.attr.stamina=Math.max(G.attr.stamina,16);
  G.fitness=fitMax(G); G.potential=300;
  G.league=createLeague(tier,G.clubIdx,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,0); viewRound++;
    G.fitness=fitMax(G);
  }
  updateValue(G);
  advanceSeason();
  return JSON.stringify({stars:caStars(calcCA(G),tier),ca:calcCA(G),salary:G.salary});
})`;
/* 再踢一季（不重新开档），用于年资累积与留队/转会对照 */
/* 再踢一季（不重新开档），用于年资累积与留队/转会对照。
   注意：PLAY 是**已调用**的 IIFE 表达式，可直接嵌进 `const r=${PLAY}`；
   若写成未调用的函数字面量，赋值语句只会拿到函数对象、赛季根本没推进
   （本套件初版踩过这个坑：补强流失/倾斜重置全部误报 FAIL）。 */
const PLAY=`(function(){
  fixtures=genFixture(G); viewRound=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,0); viewRound++;
    G.fitness=fitMax(G);
  }
  updateValue(G);
  return advanceSeason();
})()`;

/* ---------- B 章 · 公式验证 ---------- */
console.log('\n-- B 公式验证（确定性，零 RNG）--');
{
  run(`${MK}(1,5,27,424242,8)`);
  const before=run('G.rngState');
  const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  run('demandChance(70,"facility"); clubTopPay(G); fitRecoverRest(G); fitRecoverTrain(G); voiceScore(G)');
  ok('话语权预览零 RNG 消耗', before===run('G.rngState'));
  ok('总分 = 三分量之和且 ≤100',
    Math.abs(v.total-(v.pay+v.tenure+v.form))<1e-9&&v.total<=100,
    `${v.pay.toFixed(1)}+${v.tenure}+${v.form}=${v.total.toFixed(1)}`);
  ok('薪资地位 ≤50 / 年资 ≤30 / 表现 ≤20',
    v.pay<=50&&v.tenure<=30&&v.form<=20);
  /* 顶薪随级别与档位单调。
     注意：clubTopPay 读的是**运行时集团**（leagueBandOf），而 MK 建联赛后
     玩家队会因自身 CA 被抬进更强集团，所以不能拿固定 idx 当档位标签 ——
     这里直接按集团名取代表 idx，避免「idx 8 其实是争冠队」的误判。 */
  const idxOfBand=b=>run(`(function(){for(let i=0;i<20;i++){if(bandOf(1,i)==='${b}')return i;}return 0;})()`);
  const iT=idxOfBand('title'), iU=idxOfBand('upper'), iR=idxOfBand('releg');
  const tops=[run(`clubTopPay(G,1,${iT})`),run(`clubTopPay(G,1,${iU})`),run(`clubTopPay(G,1,${iR})`),
    run('clubTopPay(G,3,8)'),run('clubTopPay(G,5,8)'),run('clubTopPay(G,5,19)')];
  ok('顶薪：英超争冠 > 英超欧战 > 英超保级', tops[0]>tops[1]&&tops[1]>tops[2], tops.slice(0,3).join('>'));
  ok('顶薪：英超 > 英甲 > 全国联赛', tops[1]>tops[3]&&tops[3]>tops[4], `${tops[1]}>${tops[3]}>${tops[4]}`);
  ok('顶薪：同级别中游 > 保级', tops[4]>tops[5], `${tops[4]}>${tops[5]}`);
  /* 核心诉求：小球队给不起高薪 */
  const sal=[];
  [[1,5,27,8],[3,5,24,8],[5,5,22,8]].forEach(([t,s,a,i])=>{
    run(`${MK}(${t},${s},${a},424242,${i})`);
    sal.push(run('G.salary'));
  });
  ok('同一个 5★ 天才：英超周薪 > 英甲 > 全国联赛（小球队给不起高薪）',
    sal[0]>sal[1]&&sal[1]>sal[2], sal.join(' > '));
  ok('全国联赛 5★ 周薪 ≤ 该级顶薪（不再白拿 250）', sal[2]<=10, String(sal[2]));
  ok('英甲 5★ 周薪 ≤ 该级顶薪', sal[1]<=60, String(sal[1]));
  /* 薪资地位分：小球队更容易拿满（宁为鸡头） */
  run(`${MK}(5,4,22,424242,18)`);
  const low=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  run(`${MK}(1,5,27,424242,0)`);
  const high=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('小球队保级队薪资地位分 > 英超争冠队（宁为鸡头的取舍）',
    low.pay>high.pay, `全国联赛保级 ${low.pay.toFixed(1)} vs 英超争冠 ${high.pay.toFixed(1)}`);
  /* 表现分按评级 */
  ok('表现分：S=20 / A=14 / B=8 / C=3 / D=0',
    run('voiceFormScore({apps:38,impact:999,avgRating:9.5,stars:5,role:"poacher"})')===20
    &&run('voiceFormScore(null)')===0);
  /* 成功率单调 + 门槛以下恒 0 */
  ok('门槛以下成功率为 0',
    run('demandChance(39,"reinforce")')===0&&run('demandChance(39,"payrise")')===0
    &&run('demandChance(54,"tactics")')===0&&run('demandChance(54,"facility")')===0);
  ok('门槛处成功率 45%', Math.abs(run('demandChance(40,"reinforce")')-0.45)<1e-9);
  ok('成功率随话语权单调上升',
    run('demandChance(50,"reinforce")')<run('demandChance(60,"reinforce")')
    &&run('demandChance(60,"reinforce")')<run('demandChance(70,"reinforce")'));
  ok('成功率封顶 92%（不是必成）', run('demandChance(100,"reinforce")')<=0.92);
  ok('同一话语权下门槛越高越难够到（1204.7：设施与倾斜同档 55）',
    run('demandChance(70,"reinforce")')>run('demandChance(70,"tactics")')
    &&Math.abs(run('demandChance(70,"tactics")')-run('demandChance(70,"facility")'))<1e-9
    &&Math.abs(run('demandChance(70,"payrise")')-run('demandChance(70,"reinforce")'))<1e-9);
}

/* ---------- C 章 · 结算纪律 ---------- */
console.log('\n-- C 结算纪律（留队才长，转会清零）--');
{
  /* 低级别留队：不升不降，年资应逐季 +1 到 5 封顶 */
  run(`${MK}(3,3.2,24,20260101,10)`);
  const t0=run('G.tenureSeasons');
  ok('首季结算后年资 ≥0（留队则 1）', t0>=0&&t0<=1, String(t0));
  const seq=[];
  for(let k=0;k<7;k++){ run(PLAY); seq.push(run('G.tenureSeasons')); }
  ok('年资封顶 5 季（30 分）', Math.max(...seq)<=5, seq.join(','));
  ok('年资不会无限增长', seq[seq.length-1]<=5);
  /* 明确要求机会每季重置 */
  ok('advanceSeason 后要求机会重置为 1', run('G.demandLeft')===1);
  ok('advanceSeason 后尝试记录清空', run('G.demandTried.length')===0);
  /* 转会清零：构造一份外部报价并接受 */
  run(`${MK}(3,5,24,424242,8)`);
  run('G.tenureSeasons=4; G.clubBoost=6; G.facilityTier=2; G.tacticsTilt=true');
  const vBefore=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  run(`G.offers=[{kind:'approach',club:clubName(1,10),tier:1,clubIdx:10,band:'safe',
    role:ROLE_PLAN.key.name,salary:120,years:3,interest:80}]`);
  run('acceptOffer(0)');
  ok('转会后年资清零', run('G.tenureSeasons')===0);
  ok('转会后补强点数留在旧东家（清零）', run('G.clubBoost')===0);
  ok('转会后设施等级留在旧东家（清零）', run('G.facilityTier')===0);
  ok('转会后战术倾斜失效', run('G.tacticsTilt')===false);
  const vAfter=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('转会后话语权显著下降（年资 30 分归零的代价可感）',
    vAfter.total<vBefore.total, `${vBefore.total.toFixed(1)} → ${vAfter.total.toFixed(1)}`);
  /* 续约不清零 */
  run(`${MK}(3,4,26,424242,8)`);
  run('G.tenureSeasons=3; G.facilityTier=1');
  run(`G.offers=[{kind:'renew',club:myClubName(G),tier:G.clubTier,clubIdx:G.clubIdx,
    band:'safe',role:ROLE_PLAN.key.name,salary:G.salary*1.18,years:3,fee:0,renew:true}]`);
  run('acceptOffer(0)');
  ok('续约不清零年资（你没换队）', run('G.tenureSeasons')===3);
  ok('续约不清零设施（俱乐部资产还在）', run('G.facilityTier')===1);
  /* 1204.6：随队升降级仍是同一家俱乐部（队名/队徽不变）→ 年资保留。
     旧版把升降级当「换实体」清零，金字塔世界里年资几乎攒不满。 */
  run(`${MK}(3,5,24,424242,8)`);
  run('G.tenureSeasons=4');
  const promoted=JSON.parse(run(`(function(){
    /* 强制升级：把积分榜改成第 1，触发 advanceSeason 的升级分支 */
    G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?100:40;t.gf=i===G.clubIdx?80:30;t.ga=20;t.pl=38;});
    const r=advanceSeason();
    return JSON.stringify({promoted:!!r.summary.promoted,newClub:r.summary.newClub||null,tenure:G.tenureSeasons});
  })()`));
  ok('随队升级 → 仍是同一家俱乐部 → 年资保留（4→5 封顶）',
    promoted.promoted&&promoted.tenure===5&&!promoted.newClub, JSON.stringify(promoted));
  ok('随队升级不再写 newClub（一人一城的唯一反例是永久转会）',
    !promoted.newClub);
}

/* ---------- D 章 · 要求机制 ---------- */
console.log('\n-- D 要求机制 --');
{
  /* 构造一个高话语权画像：低级别顶薪 + 满年资 + S 表现 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5');
  const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('高话语权画像构造成功（≥70）', v.total>=70, v.total.toFixed(1));
  /* 门槛不足 */
  run('G.tenureSeasons=0; G.salary=0.8');
  const lowV=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  const lowRes=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
  ok('话语权不足时被拒（lowVoice）', !lowRes.ok&&lowRes.reason==='lowVoice', JSON.stringify(lowV.total));
  ok('门槛不足不消耗机会', run('G.demandLeft')===1);
  ok('门槛不足不写尝试记录', run('G.demandTried.length')===0);
  /* 无效种类 */
  ok('无效要求种类被拒（badKind）',
    JSON.parse(run('JSON.stringify(makeDemand(G,"nonsense"))')).reason==='badKind');
  /* 成功路径：把话语权拉满，成功率 92%，用固定 seed 找到成功的一次 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5');
  let granted=null,refused=null;
  for(let s=1;s<=40&&(!granted||!refused);s++){
    run(`G.rngState=${s*7919}; G.demandLeft=1; G.demandTried=[]; G.clubBoost=0; G.facilityTier=0; G.tacticsTilt=false; G.rep=50`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    if(r.ok&&r.granted&&!granted) granted={r,seed:s*7919};
    if(r.ok&&!r.granted&&!refused) refused={r,seed:s*7919};
  }
  ok('存在成功与拒绝两种结果（概率真实生效）', !!granted&&!!refused);
  if(granted){
    ok('成功时消耗一次机会', granted.r.rec.granted===true);
    ok('成功写入 demandLog（含成功率）', typeof granted.r.rec.chance==='number');
  }
  /* 拒绝代价：不扣机会、掉声望、该种作废 */
  if(refused){
    run(`G.rngState=${refused.seed}; G.demandLeft=1; G.demandTried=[]; G.rep=50; G.clubBoost=0`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    ok('拒绝不消耗机会（可换个要求提）', !r.granted&&run('G.demandLeft')===1);
    ok('拒绝掉 2 点声望', run('G.rep')===48, String(run('G.rep')));
    ok('拒绝后该要求本休赛期作废（tried）',
      JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))')).reason==='tried');
    ok('拒绝后仍可提别的要求（机会还在）', run('G.demandLeft')===1);
    ok('拒绝不产生任何效果', run('G.clubBoost')===0);
  }
  /* 一次机会：成功后不能再提 */
  run('G.rngState=7919; G.demandLeft=1; G.demandTried=[]; G.clubBoost=0; G.rep=50');
  /* 找一次成功 */
  let okSeed=null;
  for(let s=1;s<=60;s++){
    run(`G.rngState=${s*7919}; G.demandLeft=1; G.demandTried=[]; G.clubBoost=0`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    if(r.ok&&r.granted){okSeed=s*7919;break;}
  }
  if(okSeed!=null){
    run(`G.rngState=${okSeed}; G.demandLeft=1; G.demandTried=[]; G.clubBoost=0`);
    run('makeDemand(G,"reinforce")');
    ok('成功后机会归零', run('G.demandLeft')===0);
    const no=JSON.parse(run('JSON.stringify(makeDemand(G,"facility"))'));
    ok('机会用完后再提被拒（noChance）', !no.ok&&no.reason==='noChance');
  }else{ ok('构造成功样本（概率路径）',false); }
  /* 掷骰纪律：makeDemand 消耗 RNG，预览不消耗 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5');
  const r0=run('G.rngState');
  run('voiceScore(G); demandChance(voiceScore(G).total,"reinforce")');
  ok('预览不消耗 RNG', run('G.rngState')===r0);
  run('makeDemand(G,"reinforce")');
  ok('makeDemand 消耗 RNG（掷骰只在提交时）', run('G.rngState')!==r0);
}

/* ---------- E 章 · 效果护栏 ---------- */
console.log('\n-- E 效果护栏 --');
{
  /* 补强：上限 24、每季流失 3、只抬玩家队（1204.6 校准） */
  run(`${MK}(1,5,27,424242,8)`);
  const base=JSON.parse(run('JSON.stringify({atk:G.league.teams[G.clubIdx].atk,def:G.league.teams[G.clubIdx].def,ai:G.league.teams[0].atk})'));
  run('G.clubBoost=24; refreshClubStrength(G)');
  const boosted=JSON.parse(run('JSON.stringify({atk:G.league.teams[G.clubIdx].atk,def:G.league.teams[G.clubIdx].def,ai:G.league.teams[0].atk})'));
  ok('补强抬玩家队进攻', boosted.atk>base.atk, `${base.atk.toFixed(4)} → ${boosted.atk.toFixed(4)}`);
  ok('补强压玩家队失球倾向（def 越小越硬）', boosted.def<base.def);
  ok('补强不影响其他球队（买的是自己这支队）', Math.abs(boosted.ai-base.ai)<1e-9);
  ok('补强幅度受控（满额 24 点 ≤ +25% 进攻，保级→欧战区班底）',
    boosted.atk/base.atk<1.25, `×${(boosted.atk/base.atk).toFixed(4)}`);
  /* 上限钳制 */
  run('G.clubBoost=99; refreshClubStrength(G)');
  const over=JSON.parse(run('JSON.stringify({atk:G.league.teams[G.clubIdx].atk})'));
  ok('补强上限 24 点（越界被钳制）', Math.abs(over.atk-boosted.atk)<1e-9);
  /* 每季流失。用年轻 + 低星级画像，避免测试中途触发强制退役
     （36 岁后按概率退役，那条分支会提前 return —— 已单独覆盖）。 */
  run(`${MK}(4,3,20,20260202,10)`);
  run('G.clubBoost=8');
  const decayR=JSON.parse(run(`(function(){const r=${PLAY};
    return JSON.stringify({retired:r.retired,boost:G.clubBoost});})()`));
  ok('补强每季自然流失 3 点', !decayR.retired&&decayR.boost===5, JSON.stringify(decayR));
  run('G.clubBoost=1');
  const decayR2=JSON.parse(run(`(function(){const r=${PLAY};
    return JSON.stringify({retired:r.retired,boost:G.clubBoost});})()`));
  ok('补强流失不低于 0', !decayR2.retired&&decayR2.boost===0, JSON.stringify(decayR2));
  /* 强制退役分支也必须结算流失与倾斜失效（提前 return 不能绕过清理）。
     39 岁退役概率 95%，同一 seed 下可能先正常结算一季再退役 ——
     所以断言「至少扣过一次 3 点」（8 → 5 或 2）而不是恰好某个值。 */
  run(`${MK}(4,3,20,20260202,10)`);
  run('G.age=39; G.clubBoost=8; G.tacticsTilt=true');
  const retR=JSON.parse(run(`(function(){const r=${PLAY};
    return JSON.stringify({retired:r.retired,boost:G.clubBoost,tilt:G.tacticsTilt});})()`));
  ok('强制退役分支也结算补强流失与倾斜失效',
    retR.retired&&(retR.boost===5||retR.boost===2)&&retR.tilt===false, JSON.stringify(retR));
  /* 战术倾斜：必须是取舍 —— 个人涨、球队总期望降 */
  run(`${MK}(1,5,27,424242,8)`);
  run('G.clubBoost=0; refreshClubStrength(G); G.tacticsTilt=false');
  const p0=run('persGoalExpect(G,2.0,1.0,0.4)');
  run('G.tacticsTilt=true');
  const p1=run('persGoalExpect(G,2.0,1.0,0.4)');
  ok('战术倾斜真的提高个人产出（不是只抬没触顶的上限）', p1>p0,
    `${p0.toFixed(4)} → ${p1.toFixed(4)}`);
  ok('个人涨幅受控（≤ +12%，1204.7 终结型上限）', p1/p0<=1.12+1e-9, `×${(p1/p0).toFixed(4)}`);
  /* 份额硬上限 0.90：极端画像也不能包办全队 */
  run('ATTRS_BY_POS["前锋"].forEach(k=>{G.attr[k]=19;}); G.tacticsTilt=true');
  const capTest=run('persGoalExpect(G,1.0,1.0,0.9)');
  ok('任何情况下个人期望 ≤ teamXG × 0.90（不能包办全队）', capTest<=1.0*0.90+1e-9, capTest.toFixed(4));
  /* 球队 xG 代价：同 seed 同对手，倾斜时球队总进球期望更低 */
  run(`${MK}(1,5,27,424242,8)`);
  const xg=JSON.parse(run(`(function(){
    const fx=fixtures[0]||genFixture(G)[0];
    G.tacticsTilt=false; G.rngState=424242;
    const a=simMatch(G,fx.opp,fx.home,'normal');
    G.tacticsTilt=true; G.rngState=424242;
    const b=simMatch(G,fx.opp,fx.home,'normal');
    return JSON.stringify({a:a.xg?a.xg.my:null,b:b.xg?b.xg.my:null});
  })()`));
  if(xg.a!=null&&xg.b!=null){
    ok('战术倾斜降低球队整体 xG（×0.98，代价真实存在）',
      xg.b<xg.a&&Math.abs(xg.b/xg.a-0.98)<0.02, `${xg.a.toFixed(3)} → ${xg.b.toFixed(3)}`);
  }else{
    /* 没有 xg 字段时退化为结构断言（已在 A 章锁过公式） */
    ok('战术倾斜降低球队整体 xG（结构锁）', /const tiltXG=G_\.tacticsTilt\?TILT_TEAM_XG:1;/.test(eng));
  }
  /* 倾斜只覆盖一季：用年轻低级别画像，确保走的是正常结算而非退役分支 */
  run(`${MK}(4,3,20,20260202,10)`);
  run('G.tacticsTilt=true');
  const tiltR=JSON.parse(run(`(function(){const r=${PLAY};
    return JSON.stringify({retired:r.retired,tilt:G.tacticsTilt});})()`));
  ok('战术倾斜只覆盖一季（赛季推进即失效）',
    !tiltR.retired&&tiltR.tilt===false, JSON.stringify(tiltR));
  /* 设施：恢复率提升且封顶 */
  run(`${MK}(1,5,27,424242,8)`);
  run('G.facilityTier=0');
  const rec0=run('fitRecoverRest(G)'), tr0=run('fitRecoverTrain(G)');
  ok('设施 0 级恢复率与旧版一致（11% / 9%）', rec0===11&&tr0===9, `${rec0}/${tr0}`);
  run('G.facilityTier=3');
  ok('设施 3 级恢复率提升（15.5% / 12%）',
    run('fitRecoverRest(G)')===15.5&&run('fitRecoverTrain(G)')===12);
  run('G.facilityTier=99');
  ok('设施等级越界被钳制到 3（恢复率不失控）', run('fitRecoverRest(G)')===15.5);
  /* 设施真的进入周账本（预览与结算同口径） */
  run('G.facilityTier=0; G.fitness=fitMax(G)*0.4');
  const mod=run('findTrainModule("tech","basic")');
  const w0=JSON.parse(run(`JSON.stringify(weekFitnessPreview(findTrainModule('tech','basic'),0,{stopAt:'league'}))`));
  run('G.facilityTier=3');
  const w3=JSON.parse(run(`JSON.stringify(weekFitnessPreview(findTrainModule('tech','basic'),0,{stopAt:'league'}))`));
  ok('设施改善真的提高周末体能（周账本同口径）', w3.after>w0.after,
    `${w0.after} → ${w3.after}`);
  /* 1204.6：满级拦截不消耗机会 / RNG / 尝试记录。
     1204.7：满级后先转医疗中心，两者都完成才真正封顶。 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.facilityTier=3; G.medicalTier=1; G.demandLeft=1; G.demandTried=[]');
  const rngBefore=run('G.rngState');
  const maxedRes=JSON.parse(run('JSON.stringify(makeDemand(G,"facility"))'));
  ok('设施满级 + 医疗已建被拒（maxed）', !maxedRes.ok&&maxedRes.reason==='maxed', JSON.stringify(maxedRes));
  ok('满级拦截不消耗 RNG（掷骰之前返回）', run('G.rngState')===rngBefore);
  ok('满级拦截不消耗机会', run('G.demandLeft')===1);
  ok('满级拦截不写尝试记录（换个要求还能提）', run('G.demandTried.length')===0);
  ok('满级后设施等级不变', run('G.facilityTier')===3);
  /* 1204.7：满级但医疗未建 → 仍可受理，成功后 medicalTier=1 */
  run('G.medicalTier=0');
  let medGranted=false;
  for(let s=1;s<=40&&!medGranted;s++){
    run(`G.rngState=${s*104729}; G.demandLeft=1; G.demandTried=[]; G.rep=50`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"facility"))'));
    if(r.ok&&r.granted){medGranted=true;
      ok('满级设施续建医疗中心（medicalTier=1）', run('G.medicalTier')===1);
      ok('医疗中心不改动设施等级（仍 3 级）', run('G.facilityTier')===3);
      ok('医疗中心写入记录标记', r.rec.medical===true);}
  }
  ok('存在医疗中心建成样本', medGranted);
  /* 医疗中心真的减缓衰退：同 seed 同画像，35 岁跑 40 周训练比对属性总量。
     8 seed 平均 —— 单 seed 差异只有 1~2 点，会被随机噪声吞掉。 */
  const decaySum=med=>JSON.parse(run(`(function(){
    let tot=0,loss=0;
    for(let s=0;s<8;s++){
      newGame('医疗','前锋','genius','tech','poacher','none',777001+s*911);
      G.age=35; G.clubTier=3; G.clubIdx=8; G.medicalTier=${med};
      ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=14;});
      G.attr.stamina=16; G.potential=300; G.fitness=fitMax(G);
      G.league=createLeague(3,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
      let a=0; ATTRS_BY_POS['前锋'].forEach(k=>{a+=G.attr[k];});
      for(let w=0;w<40;w++){
        G.roundTrained=-1; G.weekFitPlan=null; G.fitness=fitMax(G);
        doTraining('body','basic',1);
      }
      let b=0; ATTRS_BY_POS['前锋'].forEach(k=>{b+=G.attr[k];});
      tot+=b; loss+=a-b;
    }
    return JSON.stringify({sum:tot/8,loss:loss/8});
  })()`));
  const d0=decaySum(0), d1=decaySum(1);
  ok('医疗中心减缓 31+ 属性流失（8 seed 平均流失更少）', d1.loss<d0.loss,
    `无医疗 −${d0.loss.toFixed(2)} 点 → 有医疗 −${d1.loss.toFixed(2)} 点`);
  ok('减缓幅度受控（10%~25%，不是返老还童）',
    1-d1.loss/d0.loss>0.10&&1-d1.loss/d0.loss<0.25,
    `${((1-d1.loss/d0.loss)*100).toFixed(1)}%`);
  ok('医疗中心只延缓不逆转（属性总量仍低于起点）',
    d1.sum<14*run('ATTRS_BY_POS["前锋"].length'), d1.sum.toFixed(2));
  /* 生涯尾段护栏：31→37 岁七季，医疗带来的 CA 增益不得超过 25（约 0.8 星） */
  const carCA=med=>JSON.parse(run(`(function(){
    let tot=0;
    for(let s=0;s<8;s++){
      newGame('医疗','前锋','genius','tech','poacher','none',555001+s*911);
      G.age=31; G.clubTier=2; G.clubIdx=8; G.medicalTier=${med};
      ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=16;});
      G.attr.stamina=17; G.potential=300; G.fitness=fitMax(G);
      G.league=createLeague(2,8,null,calcCA(G)); fixtures=genFixture(G); viewRound=0;
      for(let y=0;y<7;y++){
        G.age=31+y;
        for(let w=0;w<38;w++){
          G.roundTrained=-1; G.weekFitPlan=null; G.fitness=fitMax(G);
          doTraining('body','basic',1);
        }
      }
      tot+=calcCA(G);
    }
    return JSON.stringify({ca:tot/8});
  })()`));
  const ca0=carCA(0), ca1=carCA(1);
  ok('医疗中心延寿但不抹平年龄曲线（七季 CA 增益 ≤25）',
    ca1.ca>ca0.ca&&ca1.ca-ca0.ca<=25,
    `${ca0.ca.toFixed(1)} → ${ca1.ca.toFixed(1)}（+${(ca1.ca-ca0.ca).toFixed(1)}）`);
  /* 未满级仍可正常受理（2 级 → 3 级）。
     注意：上面的衰退探针内部 newGame 重置过 G，这里必须重建高话语权画像。 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.medicalTier=0; G.facilityTier=2');
  let facGranted=false;
  for(let s=1;s<=40&&!facGranted;s++){
    run(`G.rngState=${s*104729}; G.demandLeft=1; G.demandTried=[]; G.rep=50`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"facility"))'));
    if(r.ok&&r.granted){facGranted=true;
      ok('2 级设施仍可升到 3 级', run('G.facilityTier')===3);
      ok('未满级时不会误建医疗中心', run('G.medicalTier')===0);}
  }
  ok('存在设施升级成功样本', facGranted);
  run('G.facilityTier=0; G.medicalTier=0');

  /* ---------- 1204.7 续约加薪 ----------
     核心风险：updateValue 每场比赛后重算 salary，谈成的加薪若直接写
     G.salary 会被冲掉。这里逐条锁住「倍率机制 + 天花板 + 转会清零」。 */
  /* 用英冠画像：顶薪 150 > 基础周薪，加薪有真实空间。
     （英超 5★ 基础周薪就已顶到 SALARY_CEIL=250，加薪天然无空间 —— 已单独覆盖） */
  run(`${MK}(2,4,24,424242,8)`);
  run('G.tenureSeasons=3; G.salaryBonus=0; updateValue(G)');
  const payBase=run('G.salary'), capNow=run('payCapOf(G)');
  ok('未谈加薪时周薪与旧版一致（bonus=0 不改数值）',
    payBase>0&&payBase<=capNow, `${payBase} / cap ${capNow}`);
  ok('该画像确有加薪空间（基础周薪未顶到天花板）', payBase<capNow-0.5,
    `${payBase} / cap ${capNow}`);
  /* 手动灌倍率 → updateValue 后周薪真的涨（不被重算冲掉） */
  run('G.salaryBonus=0.20; updateValue(G)');
  const payUp=run('G.salary');
  ok('加薪倍率在 updateValue 重算后仍生效（不被冲掉）', payUp>payBase,
    `${payBase} → ${payUp}`);
  run('updateValue(G); updateValue(G)');
  ok('反复重算周薪稳定（倍率不累乘）', run('G.salary')===payUp);
  /* 天花板：倍率再大也不能超过俱乐部给得起的顶薪 */
  run('G.salaryBonus=1.0; updateValue(G)');
  ok('周薪不超俱乐部顶薪与 250 硬顶', run('G.salary')<=capNow+1e-9,
    `${run('G.salary')} / cap ${capNow}`);
  /* 顶薪后拒收：不消耗 RNG / 机会 / 尝试记录 */
  run(`${MK}(5,18,22,424242,8)`);
  run('G.tenureSeasons=5; G.salaryBonus=0; updateValue(G); G.demandLeft=1; G.demandTried=[]');
  const smallCap=run('payCapOf(G)');
  ok('小球队顶薪很低（加薪空间天然受限）', smallCap<=10, String(smallCap));
  run('G.salaryBonus=1.0; updateValue(G)');
  const prRng=run('G.rngState');
  const prMax=JSON.parse(run('JSON.stringify(makeDemand(G,"payrise"))'));
  ok('顶薪后加薪被拒（maxed）', !prMax.ok&&prMax.reason==='maxed', JSON.stringify(prMax));
  ok('加薪封顶拦截不消耗 RNG', run('G.rngState')===prRng);
  ok('加薪封顶拦截不消耗机会', run('G.demandLeft')===1);
  ok('加薪封顶拦截不写尝试记录', run('G.demandTried.length')===0);
  /* 正常路径：英冠中档、未顶薪 → 存在成功样本，涨幅落在 15%~25% */
  run(`${MK}(2,4,24,424242,8)`);
  let prOK=null;
  for(let s=1;s<=40&&!prOK;s++){
    run(`G.rngState=${s*104729}; G.tenureSeasons=3; G.salaryBonus=0; updateValue(G);
         G.demandLeft=1; G.demandTried=[]; G.rep=50`);
    const before=run('G.salary');
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"payrise"))'));
    if(r.ok&&r.granted) prOK={before,after:run('G.salary'),rec:r.rec};
  }
  ok('存在续约加薪成功样本', !!prOK);
  if(prOK){
    ok('加薪后周薪真的上涨', prOK.after>prOK.before, `${prOK.before} → ${prOK.after}`);
    ok('单次涨幅落在 +15%~25%（受顶薪钳制时可更低）',
      prOK.after/prOK.before<=1.25+1e-6, `×${(prOK.after/prOK.before).toFixed(4)}`);
    ok('加薪写入交涉记录（含新周薪）', prOK.rec.salary===prOK.after);
    ok('加薪消耗一次机会', run('G.demandLeft')===0);
    /* 自我强化：涨薪 → 薪资地位分上升 → 话语权更高 */
    const vAfter=run('voiceScore(G).total');
    run('G.salaryBonus=0; updateValue(G)');
    ok('涨薪抬高话语权（薪资地位分自我强化）', vAfter>run('voiceScore(G).total'),
      `${run('voiceScore(G).total').toFixed(1)} → ${vAfter.toFixed(1)}`);
  }
  /* 累计倍率封顶 1.0（+100%），不会无限涨 */
  run('G.salaryBonus=5; migrateSave(G)');
  ok('累计加薪倍率被钳到 1.0', run('G.salaryBonus')===1.0);
  /* 转会清零：新东家不认旧合同 */
  run(`${MK}(4,3,22,20260202,10)`);
  run('G.salaryBonus=0.4');
  const prMv=JSON.parse(run(`(function(){
    const S=JSON.parse(JSON.stringify(G)); S.salaryBonus=0.4;
    const migrated=migrateSave(S);
    return JSON.stringify({kept:migrated.salaryBonus});
  })()`));
  ok('留队读档保留加薪倍率', Math.abs(prMv.kept-0.4)<1e-9, String(prMv.kept));
  const prClear=JSON.parse(run(`(function(){
    const snap=G.rngState;
    G.salaryBonus=0.4; G.tenureSeasons=3;
    G.offers=[{club:'测试新东家',tier:2,clubIdx:3,salary:120,years:3,kind:'permanent'}];
    acceptOffer(0);
    return JSON.stringify({bonus:G.salaryBonus,tenure:G.tenureSeasons});
  })()`));
  ok('转会清零加薪倍率（与年资同时机）', prClear.bonus===0&&prClear.tenure===0,
    JSON.stringify(prClear));
}

/* ---------- F 章 · 存档兼容 ---------- */
console.log('\n-- F 存档兼容 --');
{
  const mig=JSON.parse(run(`(function(){
    const old={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,
      attr:{finishing:15,pace:15,stamina:15,technique:15,offball:15,decisions:15,composure:15,heading:12,strength:12,jumping:12,flair:12,dribbling:12,passing:12,vision:12,tackling:8,marking:8,aggression:10,teamwork:12,workrate:12},
      xp:{},season:3,age:24,seed:12345,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500};
    const S=migrateSave(old);
    return JSON.stringify({tenure:S.tenureSeasons,left:S.demandLeft,tried:Array.isArray(S.demandTried),
      log:Array.isArray(S.demandLog),boost:S.clubBoost,fac:S.facilityTier,tilt:S.tacticsTilt,
      rec:fitRecoverRest(S),tr:fitRecoverTrain(S)});
  })()`));
  ok('旧档年资兜底 0（不追溯补发）', mig.tenure===0);
  ok('旧档要求机会给满 1（进休赛期就能用）', mig.left===1);
  ok('旧档 tried/log 兜底为数组', mig.tried&&mig.log);
  ok('旧档补强/设施/倾斜兜底 0/false', mig.boost===0&&mig.fac===0&&mig.tilt===false);
  ok('旧档恢复率与旧版完全一致（11% / 9%）', mig.rec===11&&mig.tr===9);
  /* 越界值钳制 */
  const clampRes=JSON.parse(run(`(function(){
    const old={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,attr:{},xp:{},
      season:3,age:24,seed:1,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500,
      tenureSeasons:99,demandLeft:9,clubBoost:99,facilityTier:99,tacticsTilt:1};
    const S=migrateSave(old);
    return JSON.stringify({t:S.tenureSeasons,l:S.demandLeft,b:S.clubBoost,f:S.facilityTier,tilt:S.tacticsTilt});
  })()`));
  ok('越界年资钳到 5', clampRes.t===5);
  ok('越界机会钳到 1', clampRes.l===1);
  ok('越界补强钳到 24', clampRes.b===24);
  ok('越界设施钳到 3', clampRes.f===3);
  ok('倾斜归一为布尔', clampRes.tilt===true);
  /* 往返 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.clubBoost=6; G.facilityTier=2; G.demandLeft=0; G.demandTried=["reinforce"]');
  run('saveGame(1)');
  ok('存档往返成功', run('loadGame(1)')===true);
  ok('往返后年资/补强/设施/机会保留',
    run('G.tenureSeasons')===5&&run('G.clubBoost')===6&&run('G.facilityTier')===2
    &&run('G.demandLeft')===0&&run('G.demandTried.length')===1);
  const vr=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('往返后话语权可重算（派生值不存字段）', vr.total>0&&vr.tenure===30);
  /* 补强点数必须真的进入读档后的联赛表（不是只存了字段）。
     不能拿 refreshClubStrength 重建后的值做对照 —— 重建会按当前 CA
     重新分集团，基本盘本身就变了。正确做法：读档后直接看
     baseAtk 是否 = baseAtkRaw ×(1+补强增量)，并验证反复读档幂等。 */
  const chk=JSON.parse(run(`(function(){
    const me=G.league.teams[G.clubIdx];
    const rb=G.clubBoost*REINFORCE_ATK_PER_PT;
    const expect=me.baseAtkRaw*(1+rb);
    return JSON.stringify({boost:G.clubBoost,raw:me.baseAtkRaw,base:me.baseAtk,
      expect:expect,ok:Math.abs(me.baseAtk-expect)<1e-9});
  })()`));
  ok('读档后补强真的落在联赛表上（baseAtk = Raw ×(1+增量)）',
    chk.boost===6&&chk.ok, JSON.stringify(chk));
  /* 幂等：再读一次档不会把增量叠乘 */
  run('loadGame(1)');
  const chk2=JSON.parse(run(`(function(){
    const me=G.league.teams[G.clubIdx];
    return JSON.stringify({base:me.baseAtk,raw:me.baseAtkRaw});
  })()`));
  ok('反复读档补强不叠乘（幂等）', Math.abs(chk2.base-chk.base)<1e-9,
    `${chk.base.toFixed(6)} → ${chk2.base.toFixed(6)}`);
  ok('原始基本盘锚点保留（baseAtkRaw 未被污染）', Math.abs(chk2.raw-chk.raw)<1e-9);
}

/* ---------- H 章 · 退役回看与一人一城（1204.6） ----------
   用户反馈：退役之后不能回来查看生涯数据和成就，读档再看就又开始了
   新赛季，一人一城永远达不成。根因有三：
     ① advanceSeason 把随队升降级标记成 newClub（换俱乐部实体）；
     ② showRetire 只有「再踢一辈子」一个出口；
     ③ onSlotPick 读退役档仍走新赛季路径。
   本章锁住修复后的语义：升降级 ≠ 换队、退役档只回看、成就可达成。 */
console.log('\n-- H 退役回看与一人一城 --');
{
  /* 结构锁：引擎不再由升降级写 newClub；读档退役守卫；UI 双按钮 */
  ok('advanceSeason 不再把升降级标记为 newClub',
    !/if\(seasonSummary\.promoted\|\|seasonSummary\.relegated\) seasonSummary\.newClub/.test(eng));
  ok('newClub 只由永久转会写入（acceptOffer）',
    /if\(mvSummary\) mvSummary\.newClub=o\.club;/.test(eng));
  ok('restoreSeason 退役档跳过杯赛补进度（只回看不推进）',
    /if\(G\.retired\) return;\n  \/\* 1203 Phase C：杯赛进度追平/.test(eng));
  ok('migrateSave 清除旧档升降级误标的 newClub',
    /if\(h&&h\.newClub&&!S\.transferHistory\.some\(t=>t\.season===h\.season\)\) delete h\.newClub;/.test(eng));
  ok('HTML：退役报告双按钮（回看生涯 + 再踢一辈子）',
    html.includes('id="rt-review"')&&html.includes('id="rt-again"'));
  ok('UI：rt-review 收起报告层进主屏开生涯面板',
    /review\.onclick=\(\)=>\{[\s\S]*?openPanel\('ov-career'\);/.test(ui));
  ok('UI：onSlotPick 退役档走回看模式（不补显休赛期）',
    /if\(G\.retired\)\{\s*showRetire\(\[\]\);/.test(ui));
  ok('UI：retireFlow 主动退役也查成就（一人一城/传奇退役）',
    /function retireFlow\(\)\{\s*retire\(G\);[\s\S]*?checkAchievements\(\{season:true\}\)/.test(ui));
  ok('CSS：退役报告双按钮并排', css.includes('.retire-card .rp-foot{display:flex'));

  /* 行为锁：低级别强队画像，强制升级 + 强制降级各一季，零转会 */
  run(`${MK}(3,5,24,777001,8)`);
  const upDown=JSON.parse(run(`(function(){
    const out={tenures:[],newClubs:[],transfers:0};
    /* 第一季：强制升级（tier3 → tier2） */
    G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?100:40;t.gf=i===G.clubIdx?80:30;t.ga=20;t.pl=38;});
    let r=advanceSeason();
    out.tenures.push(G.tenureSeasons); out.newClubs.push(r.summary.newClub||null);
    out.promoted=!!r.summary.promoted;
    /* 第二季：强制降级（tier2 → tier3） */
    fixtures=genFixture(G); viewRound=0;
    for(let rr=0;rr<38;rr++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?10:40;t.gf=i===G.clubIdx?20:30;t.ga=20;t.pl=38;});
    r=advanceSeason();
    out.tenures.push(G.tenureSeasons); out.newClubs.push(r.summary.newClub||null);
    out.relegated=!!r.summary.relegated;
    out.transfers=G.transferHistory.length;
    return JSON.stringify(out);
  })()`));
  ok('升降级两季都真实发生', upDown.promoted&&upDown.relegated, JSON.stringify(upDown));
  ok('升降级不写 newClub（同一家俱乐部）',
    upDown.newClubs.every(x=>x===null), JSON.stringify(upDown.newClubs));
  ok('年资随队升降级不清零（逐季 +1）',
    upDown.tenures[0]>=1&&upDown.tenures[1]===upDown.tenures[0]+1,
    upDown.tenures.join(','));
  /* 退役 → 一人一城必须解锁 */
  const achv=JSON.parse(run(`(function(){
    retire(G);
    const unl=checkAchievements({season:true});
    return JSON.stringify({oneClub:!!G.achievements.one_club,
      unlocked:unl.map(u=>u.id),transfers:G.transferHistory.length,
      historyNewClub:G.history.some(h=>h.newClub)});
  })()`));
  ok('零转会 + 经历升降级 → 退役解锁一人一城',
    achv.oneClub&&achv.transfers===0&&!achv.historyNewClub, JSON.stringify(achv));
  /* 退役档读档：只回看，不推进赛季、不补杯赛 */
  run('saveGame(2)');
  const before=JSON.parse(run('JSON.stringify({season:G.season,age:G.age,rng:G.rngState,apps:G.careerStats.apps})'));
  ok('退役档读档成功', run('loadGame(2)')===true);
  const after=JSON.parse(run('JSON.stringify({season:G.season,age:G.age,rng:G.rngState,apps:G.careerStats.apps,retired:G.retired})'));
  ok('读档后仍是退役态（不会重开新赛季）', after.retired===true);
  ok('读档不推进赛季/年龄/数据',
    after.season===before.season&&after.age===before.age&&after.apps===before.apps,
    JSON.stringify({before,after}));
  ok('读档不消耗随机流（杯赛补进度被跳过）', after.rng===before.rng);
  /* 老档迁移：旧版升降级误标的 newClub 被清除，真转会保留 */
  const mig=JSON.parse(run(`(function(){
    const S={position:'前锋',clubTier:3,clubIdx:8,attr:{},xp:{},
      history:[{season:1,newClub:'某队'},{season:2,newClub:'另一队'}],
      transferHistory:[{season:2,from:'某队',to:'另一队',kind:'approach'}]};
    const M=migrateSave(S);
    return JSON.stringify({h1:M.history[0].newClub||null,h2:M.history[1].newClub||null});
  })()`));
  ok('老档升降级误标被清除（season1 无转会记录）', mig.h1===null, JSON.stringify(mig));
  ok('老档真转会的 newClub 保留（season2 有转会记录）', mig.h2==='另一队', JSON.stringify(mig));
}

/* ---------- G 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- G UI 实调 --');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
    setInterval,clearInterval,requestAnimationFrame:f=>f()});
  function mkEl(id){
    const el={
      id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},
      style:{setProperty:()=>{},removeProperty:()=>{},getPropertyValue:()=>'',cssText:''},
      children:[],_kids:null,disabled:false,onclick:null,
      get textContent(){return this._text;},
      set textContent(v){this._text=String(v);},
      get innerHTML(){return this._html;},
      set innerHTML(v){this._html=String(v);this.children.length=0;},
      get className(){return [...this._cls].join(' ');},
      set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild:c=>{(el._kids||el.children).push(c);c.parentNode=el;return c;},
      /* 1204.5：remove 走标准 DOM 的 parentNode.removeChild，
         不直接摸 pn.children 的数组方法 —— 真实浏览器 children 是
         HTMLCollection（无 indexOf/filter），桩若依赖数组方法会掩盖真机缺陷 */
      remove:()=>{const pn=el.parentNode;if(pn&&pn.removeChild){pn.removeChild(el);}el.parentNode=null;},
      removeChild:c=>{const arr=el._kids||el.children;const i=arr.indexOf(c);if(i>=0)arr.splice(i,1);return c;},
      insertAdjacentHTML:(pos,h)=>{el._html+=String(h);},
      insertAdjacentElement:(pos,node)=>{const pn=el.parentNode;
        if(pn){
          if(pos==='afterend'){
            /* 真实语义：插到 el 之后。兄弟节点从内部数组取（不摸 children 的
               数组方法），插入走标准 insertBefore */
            const sib=(pn._kids||[]);
            const i=sib.indexOf(el);
            const ref=(i>=0&&i+1<sib.length)?sib[i+1]:null;
            if(pn.insertBefore) pn.insertBefore(node,ref); else pn.appendChild(node);
          }else{ pn.appendChild(node); }
          node.parentNode=pn;
        }
        return node;},
      insertBefore:(node,ref)=>{const arr=el._kids||(el._kids=el.children);
        const i=ref?arr.indexOf(ref):-1;
        if(i>=0)arr.splice(i,0,node);else arr.push(node);
        node.parentNode=el;return node;},
      querySelector:sel=>{if(sel&&sel[0]==='#')return els[sel.slice(1)]||null;return mkEl('');},
      querySelectorAll:()=>[],
      addEventListener:()=>{},setAttribute:(k,v)=>{el.dataset[k]=String(v);},
      getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,removeAttribute:k=>{delete el.dataset[k];},
      focus:()=>{},blur:()=>{},click:()=>{if(el.onclick)el.onclick({target:el});},
      closest:()=>null,scrollTop:0,scrollIntoView:()=>{},getContext:()=>null
    };
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
  const link=(pid,cid)=>{const p=els[pid],c=els[cid];if(p&&c){p.children.push(c);c.parentNode=p;}};
  link('confirm-layer','confirm-text');
  link('confirm-layer','confirm-sub');
  link('confirm-layer','confirm-warn');
  link('confirm-layer','confirm-btns');
  const document={getElementById:id=>els[id]||null,
    querySelector:sel=>{if(sel&&sel[0]==='#')return els[sel.slice(1)]||null;return null;},
    querySelectorAll:()=>[],createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')};
  uctx.document=document;
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  const ustore={};uctx.localStorage={getItem:k=>ustore[k]||null,setItem:(k,v)=>{ustore[k]=String(v)},removeItem:k=>{delete ustore[k]}};
  uctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js'].map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);
  /* 高话语权画像：全国联赛 5★ + 满年资 */
  urun(`
    newGame('话语权UI','前锋','genius','tech','poacher','none',424242);
    G.clubTier=5; G.clubIdx=8; G.roleId='key';
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=17;});
    G.attr.stamina=16; G.potential=300; G.fitness=fitMax(G);
    G.league=createLeague(5,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    updateValue(G); advanceSeason();
    G.tenureSeasons=5;
  `);
  urun('renderOffseason()');
  ok('休赛期方格显示话语权分值', /^\d+$/.test(els['os-voice-score'].textContent),
    els['os-voice-score'].textContent);
  ok('方格副标题给出可提的要求', els['os-voice-sub'].textContent.length>0,
    els['os-voice-sub'].textContent);
  /* 打开面板 */
  urun('renderVoice()');
  ok('面板总分渲染', /^\d+$/.test(els['vo-total'].textContent));
  ok('面板机会文案', els['vo-chance'].textContent.includes('1'));
  ok('三分量条渲染 3 段', (els['vo-bar'].innerHTML.match(/<i /g)||[]).length===3);
  ok('三分量图例渲染 3 项', (els['vo-legend'].innerHTML.match(/<span>/g)||[]).length===3);
  ok('处境解释非空（讲清小球队顶薪）', els['vo-why'].textContent.length>10);
  ok('四张要求卡渲染（1204.7 含续约加薪）', els['vo-reqs'].children.length===4);
  /* 卡片内容：门槛 / 成功率 / 效果 */
  const cards=els['vo-reqs'].children;
  ok('补强卡带门槛 40', cards[0].innerHTML.includes('门槛 40'));
  ok('加薪卡带门槛 40', cards[1].innerHTML.includes('门槛 40'));
  ok('倾斜卡带门槛 55', cards[2].innerHTML.includes('门槛 55'));
  ok('设施卡带门槛 55（1204.7 降门槛）', cards[3].innerHTML.includes('门槛 55'));
  ok('卡片展示效果说明', cards[0].innerHTML.includes('班底')&&cards[3].innerHTML.includes('恢复'));
  ok('加薪卡展示本队顶薪与涨幅区间',
    cards[1].innerHTML.includes('周薪')&&cards[1].innerHTML.includes('顶薪'));
  /* 按钮状态：够门槛的可点 */
  const btnOf=c=>c.children.find(x=>x.tagName==='BUTTON');
  const vNow=JSON.parse(urun('JSON.stringify(voiceScore(G))'));
  const b0=btnOf(cards[0]);
  if(vNow.total>=40){
    ok('够门槛的补强卡按钮可点', b0&&!b0.disabled&&b0.textContent==='提出要求');
  }else{
    ok('不够门槛的补强卡按钮禁用', b0&&b0.disabled);
  }
  /* 低话语权画像：四张卡全锁 */
  urun('G.tenureSeasons=0; G.salary=0.8; renderVoice()');
  const locked=els['vo-reqs'].children;
  ok('低话语权时四张卡全部锁定', locked.every(c=>c.className.includes('locked')));
  ok('低话语权时按钮全部禁用', locked.every(c=>{const b=btnOf(c);return b&&b.disabled;}));
  ok('低话语权方格副标题提示分量不够',
    els['os-voice-sub'].textContent.length>0);
  /* 恢复高话语权，点按钮 → 确认层 → 提交 */
  urun('G.tenureSeasons=5; updateValue(G); renderVoice()');
  const cb=btnOf(els['vo-reqs'].children[0]);
  if(cb&&!cb.disabled){
    cb.onclick();
    ok('点提出要求先弹确认层', els['confirm-layer'].className.includes('show'));
    ok('确认层标题含要求名', els['confirm-text'].textContent.includes('补强'));
    /* warn 文案渲染在 confirm-warn-text 子元素（confirm-warn 只是容器） */
    const warnTxt=els['confirm-warn-text'].textContent;
    ok('确认层警示成功率与拒绝代价',
      warnTxt.includes('成功率')&&warnTxt.includes('声望'), warnTxt);
    /* 确认层 extra 注入（vo-result） */
    const extras=els['confirm-layer'].children.filter(n=>
      n.className&&String(n.className).split(/\s+/).includes('ap-extra'));
    ok('确认层注入一份 extra（取舍说明）', extras.length===1, String(extras.length));
    /* 提交 */
    els['confirm-yes'].onclick();
    ok('提交后写入交涉记录或拒绝记录', urun('G.demandLog.length')>=1);
    ok('提交后尝试记录写入', urun('G.demandTried.length')===1);
    /* 结果弹层里也应有且仅有一份 extra */
    const ex2=els['confirm-layer'].children.filter(n=>
      n.className&&String(n.className).split(/\s+/).includes('ap-extra'));
    ok('结果弹层 extra 不叠加（仍只有 1 份）', ex2.length===1, String(ex2.length));
    /* 再开一个普通确认框 → extra 必须清掉（1204.4 的生命周期纪律） */
    urun('openConfirm("无关的确认框",function(){},{sub:"测试"})');
    const ex3=els['confirm-layer'].children.filter(n=>
      n.className&&String(n.className).split(/\s+/).includes('ap-extra'));
    ok('下一个无关弹窗清掉话语权 extra（不残留）', ex3.length===0, String(ex3.length));
    /* 重渲染：已提过的卡显示结果且禁用 */
    urun('renderVoice()');
    const c0=els['vo-reqs'].children[0], b=btnOf(c0);
    ok('已提过的要求卡按钮禁用并显示结果',
      b&&b.disabled&&(b.textContent==='已答应'||b.textContent==='已拒绝'), b?b.textContent:'');
    ok('交涉记录区渲染', els['vo-log'].innerHTML.includes('本休赛期交涉记录'));
  }else{
    ok('高话语权补强卡可点（构造失败）', false);
  }
  /* 合同面板显示顶薪与话语权 */
  urun('renderContract()');
  ok('合同面板出现队内顶薪行', els['contract-body'].innerHTML.includes('队内顶薪'));
  ok('合同面板出现话语试行', els['contract-body'].innerHTML.includes('话语权'));
  /* 面板打开不消耗 RNG（反复看预览零随机） */
  const rr=urun('G.rngState');
  urun('renderVoice(); renderVoice(); renderOffseason()');
  ok('反复渲染面板零 RNG 消耗', urun('G.rngState')===rr);
  /* ---- 1204.5 热修回归锁：真实浏览器 children 是 HTMLCollection ----
     1204.4 的 openConfirm 兜底分支直接 parentNode.children.filter(...)，
     而真实浏览器里 HTMLCollection 没有 .filter —— 桩环境 children 是数组
     所以旧代码全绿，真机「弹窗无残留节点」时必走该分支当场 TypeError
     （用户截图：开档点继续即崩 @ui.js:1086）。
     这里把 confirm 面板的 children 换成「只有 length/索引、无数组方法」的
     类 HTMLCollection 对象，再走一遍 开弹窗→注入 extra→再开弹窗 清理 全流程。 */
  const cf=els['confirm-layer'];
  const realKids=cf.children;
  cf._kids=realKids;   /* 内部真实数组：DOM 方法走它，children 对外是集合 */
  const hc={};
  realKids.forEach((n,i)=>{ hc[i]=n; });
  Object.defineProperty(hc,'length',{value:realKids.length,writable:true,configurable:true});
  cf.children=hc;
  /* 主分支也要真：querySelectorAll 返回当前残留的 extra 节点（NodeList 语义），
     而不是桩默认的恒空 —— 恒空会把所有调用逼进兜底分支，掩盖主分支问题 */
  const realQSA=cf.querySelectorAll;
  cf.querySelectorAll=sel=>(sel==='.ap-extra')
    ? realKids.filter(n=>n.className&&String(n.className).split(/\s+/).includes('ap-extra'))
    : [];
  let threw=null;
  try{
    urun('openConfirm("集合语义一",function(){},{sub:"s",extra:"<div class=\\"ap-extra\\">x</div>"})');
    urun('openConfirm("集合语义二",function(){},{sub:"s"})');
  }catch(e){ threw=e; }
  ok('HTMLCollection 语义下 openConfirm 不抛 TypeError', !threw, threw?String(threw.message||threw):'');
  /* 清理是否真的生效：extra 节点应已从面板摘除（parentNode 置空） */
  const extraNodes=realKids.filter(n=>n.className&&String(n.className).split(/\s+/).includes('ap-extra'));
  ok('HTMLCollection 语义下 extra 仍被清掉（不残留）',
    extraNodes.every(n=>!n.parentNode), String(extraNodes.length));
  cf.children=realKids;
  cf._kids=null;
  cf.querySelectorAll=realQSA;
}

console.log(`\n==== voice-1204: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);