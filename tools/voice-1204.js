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
      eng=read('js/engine.js'),lgs=read('js/leagues.js'),lg=read('js/league.js'),cups=read('js/cups.js'),
      data=read('js/data.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('\n-- A 结构锁 --');
ok('voiceScore 确定性话语权函数存在', /function voiceScore\(g\)\{/.test(eng));
ok('clubTopPay 俱乐部顶薪函数存在', /function clubTopPay\(g,tier,clubIdx\)\{/.test(eng));
ok('makeDemand 要求入口存在', /function makeDemand\(g,kind\)\{/.test(eng));
ok('demandChance 成功率函数存在', /function demandChance\(voice,kind\)\{/.test(eng));
/* 1204.8c：表现分加权 S=35/A=25/B=14/C=5（用户：表现占比太低，
   爆炸发挥几季也加不了薪）。满分结构 50+30+35=115，total 仍 clamp 100。 */
ok('三分量满分：薪资 50 / 年资 30 / 表现 S=35（1204.8c 表现加权）',
  /const VOICE_PAY_MAX=50;/.test(eng)&&/const VOICE_TENURE_MAX=30;/.test(eng)
  &&/const VOICE_FORM=\{S:35,A:25,B:14,C:5\};/.test(eng));
ok('年资每季 +6（5 季封顶 30）', /const VOICE_TENURE_PER_SEASON=6;/.test(eng));
ok('四档门槛 40/40/55/55（1204.7 新增加薪 + 设施降门槛）',
  /const VOICE_REQ_MIN=\{reinforce:40, payrise:40, tactics:55, facility:55\};/.test(eng));
ok('每休赛期最多谈成 2 个要求（1204.8 预算制）',
  /const VOICE_BUDGET_MAX_REQ=2;/.test(eng)
  &&/const VOICE_DEMANDS_PER_OFFSEASON=2;/.test(eng));
ok('预算制三函数存在（额度现算，不另存字段）',
  /function demandSpent\(g\)\{/.test(eng)&&/function demandGrantedCount\(g\)\{/.test(eng)
  &&/function canDemand\(g,kind\)\{/.test(eng)
  /* 1205.0：过滤键升级为 (season, win) —— 夏窗谈成的不占冬窗额度 */
  &&/\.filter\(r=>r\.season===season&&recWindow\(r\)===win&&r\.granted\)/.test(eng));
ok('预算判定：门槛之和 ≤ 话语权，超额给 noBudget',
  /if\(spent\+min>v\.total\) return \{ok:false,reason:'noBudget'/.test(eng)
  /* 1205.0：个数上限按窗口取（夏窗 2 / 冬窗 1） */
  &&/if\(demandGrantedCount\(gg\)>=demandCapOf\(gg\)\) return \{ok:false,reason:'noChance'\}/.test(eng));
ok('拒绝掉 2 点声望', /const VOICE_REFUSE_REP=2;/.test(eng));
ok('顶薪表五级 × 四档齐全',
  /const CLUB_TOP_PAY=\{/.test(eng)
  &&/1:\{title:400, upper:300, safe:220, releg:170\}/.test(eng)
  &&/5:\{title:10,  upper:7,   safe:5,   releg:4\}/.test(eng));
ok('周薪上限随俱乐部财力（小球队给不起高薪）',
  /const payCap=Math\.min\(SALARY_CEIL,clubTopPay\(G_\)\);/.test(eng));
/* 1204.8 薪资合同化：updateValue 只算身价，绝不写涨 salary。
   用户实测反馈：「不重新签合同的情况下升级工资自动上涨了」——
   根因就是这里每场按身价重算 salary，把合同变成了浮动工资。 */
ok('updateValue 不再自动涨薪（只算身价 + 天花板兜底下调）',
  /G_\.marketSalary=marketSalary\(G_\);/.test(eng)
  &&/if\(\(G_\.salary\|\|0\)>payCap\) G_\.salary=Math\.round\(payCap\*10\)\/10;/.test(eng)
  &&!/G_\.salary=Math\.round\(clamp\(v\*0\.08/.test(eng)
  &&!/salaryBonus/.test(eng.slice(eng.indexOf('function updateValue'),eng.indexOf('function marketSalary'))));
ok('marketSalary 独立为市场参考价（不写合同）',
  /function marketSalary\(g\)\{/.test(eng)
  &&/clamp\(\(gg\.marketValue\|\|0\)\*0\.08,0\.8,payCap\)/.test(eng));
ok('低起薪表五级齐全（年轻天才也拿低薪）',
  /const START_PAY=\{5:1\.2, 4:3\.5, 3:8, 2:22, 1:60\};/.test(eng)
  &&/salary:START_PAY\[origin\.tier\]\|\|START_PAY\[4\],/.test(eng));
ok('随队升级小幅跟涨 ×1.12（工资帽大涨、合同小涨）',
  /const PROMOTE_PAY_MUL=1\.12;/.test(eng)
  &&/if\(seasonSummary\.promoted\)\{/.test(eng)
  &&/clamp\(\(G_\.salary\|\|0\)\*PROMOTE_PAY_MUL,0\.8,cap\)/.test(eng));
/* 1204.8c：保底改「按上季评级分档」——S 托向市场价 70%/×1.75，
   平庸赛季仍是旧口径 35%/×1.25（升级落差保留）。 */
ok('合同保底按评级分档（S 70%/1.75 … C 35%/1.25，解加薪死循环）',
  /const PAY_FLOOR_RATIO=0\.35;/.test(eng)&&/const PAY_FLOOR_STEP=1\.25;/.test(eng)
  &&/const PAY_FLOOR_BY_GRADE=\{S:\{ratio:0\.70,step:1\.75\},A:\{ratio:0\.60,step:1\.55\}/.test(eng)
  &&/function payFloorOfGrade\(summary\)\{/.test(eng)
  &&/const pf=payFloorOfGrade\(seasonSummary\);/.test(eng)
  &&/const floor=Math\.round\(clamp\(\(G_\.marketSalary\|\|0\)\*pf\.ratio,0\.8,cap\)\*10\)\/10;/.test(eng)
  &&/const step=Math\.round\(\(G_\.salary\|\|0\)\*pf\.step\*10\)\/10;/.test(eng)
  &&/if\(\(G_\.salary\|\|0\)<floor\) G_\.salary=Math\.min\(floor,step\);/.test(eng));
/* 1204.8c：全局硬顶 250 → 400，与英超争冠档财力对齐。
   旧值让英超上游/争冠档的薪资地位分永久卡在 41.7 / 31.3（用户实测 42/50）。 */
ok('全局薪资硬顶 400（与英超争冠档财力同尺，顶薪可拿满 50/50）',
  /const SALARY_CEIL=400;/.test(eng));
/* 1205.2 第 6 问：合同年双收益。旧锁里的 `G_.salary*1.18` 已改为
   `renewPayBase(G_)*1.18` —— 剔除上季「要求续约加薪」的增量后再做基准，
   否则同一季先涨 20% 再按涨后数字 ×1.18，复利 +41.6%。
   市场参考分支（×0.9）一个字不动。 */
ok('续约报价参考市场价（不再是纯倍率）',
  /Math\.max\(\(G_\.marketSalary\|\|marketSalary\(G_\)\)\*0\.9,renewPayBase\(G_\)\*1\.18\)/.test(eng));
ok('续约基准剔除上季加薪增量（1205.2 第 6 问：合同年不再双收益）',
  /function renewPayBase\(g\)\{/.test(eng)
  &&/r\.kind==='payrise'&&r\.granted&&r\.season===lastSeason/.test(eng)
  &&/Math\.max\(0\.8,Math\.round\(\(cur-gain\)\*10\)\/10\)/.test(eng));
ok('续约加薪常量与封顶判定（1204.8 去倍率）',
  /const PAYRISE_MIN=0\.15;/.test(eng)&&/const PAYRISE_MAX=0\.25;/.test(eng)
  &&!/const PAYRISE_CAP=/.test(eng)
  &&/function payCapOf\(g\)\{/.test(eng)&&/function payRiseMaxed\(g\)\{/.test(eng)
  &&/if\(kind==='payrise'&&payRiseMaxed\(gg\)\)/.test(eng));
ok('payRiseMaxed 直接比合同与帽子（无倍率）',
  /return \(gg\.salary\|\|0\)>=payCapOf\(gg\)-0\.5;/.test(eng));
ok('转会写新合同 + 清除遗留倍率字段',
  /G\.salary=o\.salary; G\.contractYears=o\.years;/.test(eng)
  &&/delete G\.salaryBonus;/.test(eng));
ok('newGame 初始化话语权字段（预算制 demandLeft:2）',
  /tenureSeasons:0, demandLeft:2, demandTried:\[\], demandLog:\[\],/.test(eng)
  &&/clubBoost:0, tacticsTilt:false, facilityTier:0, medicalTier:0, marketSalary:0,/.test(eng));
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
ok('migrateSave 把旧倍率折进合同后删字段（保护已谈到的待遇）',
  /if\(typeof S\.salaryBonus==='number'&&S\.salaryBonus>0\)\{/.test(eng)
  &&/S\.salary=Math\.round\(clamp\(\(S\.salary\|\|0\)\*\(1\+clamp\(S\.salaryBonus,0,1\)\),0\.8,cap\)\*10\)\/10;/.test(eng)
  &&/delete S\.salaryBonus;/.test(eng)
  &&/if\(typeof S\.marketSalary!=='number'\) S\.marketSalary=0;/.test(eng));
ok('leagueStrength 接 clubBoost 第 8 参（只抬玩家队基本盘）',
  /* 1205.0：第 9 参 squadShift（班底漂移）；1205.1 P3：第 10 参 tierGapMul
     （brutal 强弱差拉大）。clubBoost 仍是第 8 参，语义不变。 */
  /function leagueStrength\(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)\{/.test(lgs)
  &&/if\(isMyClub && clubBoost>0\)\{/.test(lgs));
ok('createLeague 透传 clubBoost',
  /function createLeague\(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul\)\{/.test(lg)
  &&/playerCrestKey, clubBoost\|\|0, squadShift\|\|null, tierGapMul\|\|1\);/.test(lg));
/* 1205.0：重建时同时透传补强点数与本季班底偏移（第 9 参）；
   1205.1 P3：末尾追加 tierGapMul（stable 恒 1，行为不变） */
ok('advanceSeason 重建联赛带补强点数与班底偏移',
  /G_\.clubName, G_\.clubCrestKey, G_\.clubBoost\|\|0, G_\.squadShift\|\|null, narrativeCfg\(G_\)\.tierGapMul\|\|1\);/.test(eng));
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
  /* 1205.1 P3：xG 链追加 capXG（队长更衣室加成，stable 恒 1），
     tiltXG 语义不变，仍是 0.98 的代价。 */
  /const TILT_TEAM_XG=0\.98;/.test(eng)
  &&/const tiltXG=G_\.tacticsTilt\?TILT_TEAM_XG:1;/.test(eng)
  &&/\*tacXG\*tiltXG\*capXG,0\.45,3\.6\)/.test(eng));
ok('persScale 分母不带倾斜 + 上限放开（1204.7：否则加成被抵消/钳掉）',
  /const persRaw=persGoalRaw\(G_,oppDef,bigChance\);/.test(eng)
  &&/const tiltGoalMul=G_\.tacticsTilt\?tiltRawMul\(G_\):1;/.test(eng)
  &&/const persScale=clamp\(persXG\/persRaw,0\.15,tiltGoalMul\);/.test(eng));
ok('战术倾斜只覆盖一季（赛季推进即失效）', /G_\.tacticsTilt=false;/.test(eng));
ok('补强上限 24 / 每季流失 3 / 设施上限 3（1204.6 引援校准）',
  /const REINFORCE_CAP=24;/.test(eng)&&/const REINFORCE_DECAY=3;/.test(eng)
  &&/const FACILITY_CAP=3;/.test(eng));
ok('首次引援 4~8 点（对标下级冠军→本级保级水平）',
  /const REINFORCE_GAIN_MIN=4;/.test(eng)&&/const REINFORCE_GAIN_MAX=8;/.test(eng));
/* 1205.2 第 5 问：补强改走边际递减。旧锁 `ri(REINFORCE_GAIN_MIN,REINFORCE_GAIN_MAX)`
   已被 `ri(rg.lo,rg.hi)` 取代 —— 改为锁「递减函数存在 + 首次仍是 4~8」的正面断言。 */
ok('补强边际递减：档位表 + 现算函数 + makeDemand 接入（1205.2）',
  /const REINFORCE_DIM_STEPS=\[/.test(eng)
  &&/function reinforceGainRange\(before\)\{/.test(eng)
  &&/const rg=reinforceGainRange\(before\);/.test(eng)
  &&/const add=ri\(rg\.lo,rg\.hi\);/.test(eng));
ok('递减档位 0/4/10/16 → 1/0.7/0.45/0.25（首次满额，越买越薄）',
  /\{at:0,\s*mul:1\}/.test(eng)&&/\{at:4,\s*mul:0\.7\}/.test(eng)
  &&/\{at:10,\s*mul:0\.45\}/.test(eng)&&/\{at:16,\s*mul:0\.25\}/.test(eng));
ok('递减只改 ri 上下界、不改调用次数（随机流逐比特纪律）',
  (eng.match(/const add=ri\(rg\.lo,rg\.hi\);/g)||[]).length===1
  &&!/reinforceGainRange[\s\S]{0,400}rnd\(\)/.test(
    eng.slice(eng.indexOf('function reinforceGainRange'),eng.indexOf('function reinforceGainRange')+700)));
ok('递减可见性：reinforceDimNote + UI 要求卡/结果弹层现算（1205.2）',
  /function reinforceDimNote\(before\)\{/.test(eng)
  &&/const rfDim=kind==='reinforce'\?reinforceDimNote\(G\.clubBoost\|\|0\):null;/.test(ui)
  &&/r\.dimMul!=null&&r\.dimMul<1/.test(ui));
ok('每点补强 +1% 进攻（leagues.js 量纲）',
  /const REINFORCE_ATK_PER_PT = 0\.01;/.test(lgs));
ok('设施满级 + 医疗中心已成才拒收（maxed，掷骰前拦截）',
  /if\(kind==='facility'&&\(gg\.facilityTier\|\|0\)>=FACILITY_CAP&&\(gg\.medicalTier\|\|0\)>=1\)\s*\n\s*return \{ok:false,reason:'maxed'/.test(eng));
/* 1205.9 N2：本结构锁原先写死 `-af*1.1`。系数已提取为 DECAY_AGE_K，
   锁改为「引用常量」+「常量声明值」双查 —— 比旧锁更强：
   既防止衰退段被绕过（乘子链断裂），也防止 K 被静默改值。 */
ok('医疗中心：常量 + 衰退概率乘子 + 满级续建分支（1204.7 / 1205.9 改锁常量引用）',
  /const MEDICAL_DECAY_MUL=0\.85;/.test(eng)
  &&/const decayMul=\(G\.medicalTier\|\|0\)>0\?MEDICAL_DECAY_MUL:1;/.test(eng)
  &&/rnd\(\)<Math\.min\(0\.6,-af\*DECAY_AGE_K\)\*decayMul/.test(eng)
  &&/const DECAY_AGE_K=0\.45;/.test(data)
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
ok('低级别产量闸门 + 年轻折扣（1204.8 英甲/乙超模修复）',
  /const TIER_OUTPUT_MUL=\{1:1, 2:0\.58, 3:0\.58, 4:0\.46, 5:0\.38\};/.test(eng)
  &&/function youthOutputMul\(age\)\{/.test(eng)
  &&/raw\*=\(TIER_OUTPUT_MUL\[gg\.clubTier\]\|\|1\)\*youthOutputMul\(gg\.age\);/.test(eng));
ok('碾压尾部收紧 0.2→0.15（压满属性长尾，定标不动）',
  /const DIM_OVER_TAIL=0\.15;/.test(eng)&&/const DIM_KNEE_CA=10;/.test(eng));
ok('天才起始 CA 下调 114~118 → 92~96（用户方案：降起点）',
  /genius:  \{ca:\[92,96\], tier:5\}/.test(eng)
  &&/hometown:\{ca:\[181,186\], tier:2\}/.test(eng)
  &&/youth:   \{ca:\[156,161\], tier:3\}/.test(eng));
ok('青年期比赛成长打折（延长发展期，26 岁起全额）',
  /function matchAgeFactor\(age\)\{/.test(eng)
  &&/if\(age<=18\) return 0\.45;/.test(eng)
  &&/if\(age<=20\) return 0\.60;/.test(eng)
  &&/if\(age<=22\) return 0\.78;/.test(eng)
  &&/if\(age<=24\) return 0\.90;/.test(eng)
  &&/if\(age<=26\) return 1;/.test(eng));
ok('训练成长曲线不动（玩家主动投入该有回报）',
  /if\(age<=18\) return 1\.30;/.test(eng)&&/if\(age<=20\) return 1\.15;/.test(eng));
/* 1204.8b：起始定位分化 + 出身改名（用户：天才降为有用一员 /
   临门一脚改名中流砥柱、地位提升至核心）。 */
ok('开档定位分化：天才 squad / 中流砥柱 key / 弃子 starter',
  /G\.roleId=origin\.id==='genius'\?'squad':origin\.id==='hometown'\?'key':'starter';/.test(eng));
ok('出身改名：临门一脚→中流砥柱（id 仍 hometown，存档兼容）',
  /id:'hometown', name:'中流砥柱'/.test(data)
  &&/id:'genius'[\s\S]{0,200}有用一员/.test(data)
  &&/id:'hometown'[\s\S]{0,200}核心球员/.test(data));
ok('老档 duty 快照按 origin id 刷新（改名不丢档）',
  /if\(S\.origin\)\{[\s\S]{0,160}S\.duty=og\.name;/.test(eng));
ok('开档新闻自述按实际定位取（不再硬编码 starter）',
  /pick\(ROLE_SELF\[gg\.roleId\]\|\|ROLE_SELF\.starter\)/.test(eng));
/* 1205.6（P1 批一 M3 平台期维持 + 批二 I3 身份披露）随版 bump：
   202612055100 → 202612058100；1205.9 随版 → 202612059100；1205.10 随版 → 2026120510100；1205.11 随版 → 2026120511100 */
ok('版本号已 bump 到 2026120519100（7 处）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612055100'));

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
  ok('薪资地位 ≤50 / 年资 ≤30 / 表现 ≤35（1204.8c 表现加权）',
    v.pay<=50&&v.tenure<=30&&v.form<=35);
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
  /* 核心诉求：小球队给不起高薪。
     1204.8 合同化后**起薪**不再随身价走（各级别都是低起点，且会被保底
     小幅托起），所以「小球队给不起」要改看两件事：
       ① 市场参考价（转会能拿到的钱）随级别单调；
       ② 合同天花板 payCapOf 随级别单调 —— 这才是「给不起」的硬约束。 */
  const sal=[],mkt=[],caps=[];
  [[1,5,27,8],[3,5,24,8],[5,5,22,8]].forEach(([t,s,a,i])=>{
    run(`${MK}(${t},${s},${a},424242,${i})`);
    sal.push(run('G.salary')); mkt.push(run('G.marketSalary')); caps.push(run('payCapOf(G)'));
  });
  ok('同一个 5★ 天才：市场参考价 英超 > 英甲 > 全国联赛',
    mkt[0]>mkt[1]&&mkt[1]>mkt[2], mkt.join(' > '));
  ok('合同天花板 英超 > 英甲 > 全国联赛（小球队给不起高薪）',
    caps[0]>caps[1]&&caps[1]>caps[2], caps.join(' > '));
  ok('各级别合同都不超本级天花板', sal.every((s,i)=>s<=caps[i]+1e-9),
    sal.map((s,i)=>`${s}/${caps[i]}`).join(' '));
  ok('全国联赛 5★ 周薪 ≤ 该级顶薪（不再白拿 250）', sal[2]<=10, String(sal[2]));
  ok('英甲 5★ 周薪 ≤ 该级顶薪', sal[1]<=60, String(sal[1]));
  /* 薪资地位分：小球队更容易拿满（宁为鸡头） */
  run(`${MK}(5,4,22,424242,18)`);
  const low=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  run(`${MK}(1,5,27,424242,0)`);
  const high=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('小球队保级队薪资地位分 > 英超争冠队（宁为鸡头的取舍）',
    low.pay>high.pay, `全国联赛保级 ${low.pay.toFixed(1)} vs 英超争冠 ${high.pay.toFixed(1)}`);
  /* 表现分按评级（1204.8c 加权：S=35 / A=25 / B=14 / C=5 / D=0） */
  ok('表现分：S=35 / A=25 / B=14 / C=5 / D=0',
    run('voiceFormScore({apps:38,impact:999,avgRating:9.5,stars:5,role:"poacher"})')===35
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
  ok('advanceSeason 后要求机会重置为 2（预算制）', run('G.demandLeft')===2);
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
  /* 1204.8：合同化后「低级别老臣」的合同可能很低（薪资分只有十几），
     转会去英超拿 120 反而把薪资分抬上去，总分未必下降 —— 那是真实取舍
     （收入 vs 地位）。所以这里改锁**年资分量**归零，并单独验证
     「同级同薪转会」时总分确实下降。 */
  ok('转会后年资分量归零（30 分老臣身份没了）',
    vBefore.tenure>=24&&vAfter.tenure===0,
    `${vBefore.tenure} → ${vAfter.tenure}（总分 ${vBefore.total.toFixed(1)} → ${vAfter.total.toFixed(1)}）`);
  {
    /* 同级同薪转会：薪资分不变，总分必须因年资归零而下降 */
    run(`${MK}(3,5,24,424242,8)`);
    run('G.tenureSeasons=5; G.salary=payCapOf(G)');
    const vb=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    const keepSal=run('G.salary');
    run(`G.offers=[{kind:'approach',club:clubName(3,3),tier:3,clubIdx:3,band:'safe',
      role:ROLE_PLAN.key.name,salary:${keepSal},years:3,interest:80}]`);
    run('acceptOffer(0)');
    run(`G.salary=${keepSal}`);
    const va=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    ok('同级同薪转会：话语权下降（年资 30 分归零的代价可感）',
      va.total<vb.total, `${vb.total.toFixed(1)} → ${va.total.toFixed(1)}`);
  }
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

/* ---------- C2 章 · 升级落差（1204.8 用户反馈） ----------
   用户：「让小球队升级之后工资帽涨的多，但是球员涨的少，符合现实，
   也给了涨薪的需求（否则就转会）。」
   踩过的坑：保底若没有每季步长，升级当季合同一步跳到帽子 35%，
   涨幅反而**超过**工资帽（×2.9 vs ×2.5），落差当场反转。 */
console.log('\n-- C2 升级落差 --');
{
  const PROM=`(function(tier,stars,age,seed,idx){
    newGame('升级','前锋','genius','tech','poacher','none',seed);
    G.clubTier=tier; G.clubIdx=idx; G.roleId='key'; G.age=age;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
    const ca0=calcCA(G); const pct=(stars-3)/5+0.5;
    let zl=-4,zh=4;
    for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
    const target=leagueCAMean(tier)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
    const sc=target/ca0;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
    G.attr.stamina=Math.max(G.attr.stamina,16);
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(tier,idx,null,calcCA(G));
    G.salary=START_PAY[tier];
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<fixtures.length;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound]; if(!fx) break;
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    updateValue(G);
    const before={sal:G.salary,cap:payCapOf(G)};
    G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?100:40;t.gf=i===G.clubIdx?80:30;t.ga=20;t.pl=38;});
    const r=advanceSeason();
    return JSON.stringify({promoted:!!r.summary.promoted,before,
      after:{sal:G.salary,cap:payCapOf(G),tier:G.clubTier}});
  })`;
  let drops=0, allCapped=true, detail=[];
  for(const [tier,idx] of [[5,18],[4,10],[3,8],[2,4]]){
    const r=JSON.parse(run(`${PROM}(${tier},4.5,21,777001,${idx})`));
    if(!r.promoted){allCapped=false;detail.push(`t${tier} 未升级`);continue;}
    const payMul=r.after.sal/r.before.sal;
    const pctBefore=r.before.sal/r.before.cap, pctAfter=r.after.sal/r.after.cap;
    /* 判据一：合同单季涨幅有硬上限。
       1204.8c：保底步长改按上季评级分档（夺冠赛季通常是 S → ×1.75），
       叠加升级跟涨 ×1.12 后单季最高约 ×1.96。旧阈值 1.45 是
       「固定步长 1.25」时代的口径，已不适用。 */
    if(payMul>2.0) allCapped=false;
    /* 判据二：升级后合同仍明显低于帽子（加薪诉求始终存在）。
       S 赛季托向市场价 70%，而市场价本身受帽子钳制，
       所以占比上限从 40% 放宽到 75% —— 仍留得下加薪空间。 */
    if(pctAfter>0.75) allCapped=false;
    if(pctAfter<pctBefore) drops++;
    detail.push(`t${tier}→${r.after.tier} 合同×${payMul.toFixed(2)} 薪/帽${(pctBefore*100).toFixed(0)}%→${(pctAfter*100).toFixed(0)}%`);
  }
  /* 1204.8c 判据修订：表现加权后，**夺冠（S）赛季的合同会大幅跟涨**，
     「薪/帽占比下降」不再是必然 —— 那正是用户要的「爆炸发挥能兑现成钱」。
     现在守护的是两件事：涨幅有硬上限、升级后仍未顶薪（诉求还在）。 */
  ok('升级后合同涨幅受限且未顶薪（加薪诉求仍成立）',
    allCapped, `${drops}/4 占比下降 | `+detail.join(' | '));
  /* 升级后仍有加薪空间：合同没顶到帽子 */
  const one=JSON.parse(run(`${PROM}(3,4.5,22,777001,8)`));
  ok('升级后合同仍低于帽子（不是自动追平）',
    one.after.sal<one.after.cap*0.9,
    `${(one.before.sal/one.before.cap*100).toFixed(0)}% → ${(one.after.sal/one.after.cap*100).toFixed(0)}%`);
  ok('升级后仍有加薪空间（未顶薪）', one.after.sal<one.after.cap-0.5,
    `${one.after.sal} / ${one.after.cap}`);
  /* 保底步长：连续升级也不会一季追平帽子 */
  const chain=JSON.parse(run(`(function(){
    newGame('连升','前锋','genius','tech','poacher','none',777001);
    G.clubTier=5; G.clubIdx=18; G.roleId='key';
    G.league=createLeague(5,18,null,calcCA(G)); G.salary=START_PAY[5];
    const out=[];
    for(let s=0;s<4;s++){
      fixtures=genFixture(G); viewRound=0;
      for(let r=0;r<fixtures.length;r++){
        prepareMatchFitness();
        const fx=fixtures[viewRound]; if(!fx) break;
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,0); viewRound++; G.fitness=fitMax(G);
      }
      updateValue(G);
      out.push({tier:G.clubTier,pct:+(G.salary/payCapOf(G)*100).toFixed(0)});
      G.league.teams.forEach((t,i)=>{t.pts=i===G.clubIdx?100:40;t.gf=i===G.clubIdx?80:30;t.ga=20;t.pl=38;});
      const r=advanceSeason(); if(r.retired) break;
    }
    return JSON.stringify(out);
  })()`));
  ok('连升三级合同始终追不上帽子（不提要求就永远有诉求）',
    chain.length>=3&&chain.every(r=>r.pct<=40), JSON.stringify(chain));
}

/* ---------- D 章 · 要求机制 ---------- */
console.log('\n-- D 要求机制 --');
{
  /* 构造一个高话语权画像：低级别顶薪 + 满年资 + S 表现。
     1204.8 合同化后起薪很低，必须显式把合同谈到本队顶薪才是「老臣」画像
     （否则薪资分只有十几分，测不到高话语权分支）。 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.salary=payCapOf(G)');
  const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  ok('高话语权画像构造成功（≥70）', v.total>=70, v.total.toFixed(1));
  /* 门槛不足 */
  run('G.tenureSeasons=0; G.salary=0.8');
  const lowV=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  const lowRes=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
  ok('话语权不足时被拒（lowVoice）', !lowRes.ok&&lowRes.reason==='lowVoice', JSON.stringify(lowV.total));
  ok('门槛不足不消耗机会', run('G.demandLeft')===2);
  ok('门槛不足不写尝试记录', run('G.demandTried.length')===0);
  /* 无效种类 */
  ok('无效要求种类被拒（badKind）',
    JSON.parse(run('JSON.stringify(makeDemand(G,"nonsense"))')).reason==='badKind');
  /* 成功路径：把话语权拉满，成功率 92%，用固定 seed 找到成功的一次。
     demandLog 必须一起清空 —— 预算是从 log 现算的（1204.8）。 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.salary=payCapOf(G)');
  let granted=null,refused=null;
  for(let s=1;s<=40&&(!granted||!refused);s++){
    run(`G.rngState=${s*7919}; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.clubBoost=0; G.facilityTier=0; G.tacticsTilt=false; G.rep=50`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    if(r.ok&&r.granted&&!granted) granted={r,seed:s*7919};
    if(r.ok&&!r.granted&&!refused) refused={r,seed:s*7919};
  }
  ok('存在成功与拒绝两种结果（概率真实生效）', !!granted&&!!refused);
  if(granted){
    ok('成功时消耗一次机会', granted.r.rec.granted===true);
    ok('成功写入 demandLog（含成功率）', typeof granted.r.rec.chance==='number');
    ok('谈成时按门槛扣预算（reinforce 记 40）', granted.r.rec.budget===40);
  }
  /* 拒绝代价：不扣机会、掉声望、该种作废 */
  if(refused){
    run(`G.rngState=${refused.seed}; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.rep=50; G.clubBoost=0`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    ok('拒绝不消耗机会（可换个要求提）', !r.granted&&run('G.demandLeft')===2);
    ok('拒绝不占预算额度', run('demandSpent(G)')===0);
    ok('拒绝掉 2 点声望', run('G.rep')===48, String(run('G.rep')));
    ok('拒绝后该要求本休赛期作废（tried）',
      JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))')).reason==='tried');
    ok('拒绝后仍可提别的要求（机会还在）', run('G.demandLeft')===2);
    ok('拒绝不产生任何效果', run('G.clubBoost')===0);
  }
  /* 个数上限：谈成 2 个后第三个被拒 */
  run('G.rngState=7919; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.clubBoost=0; G.rep=50');
  let okSeed=null;
  for(let s=1;s<=60;s++){
    run(`G.rngState=${s*7919}; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.clubBoost=0`);
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"reinforce"))'));
    if(r.ok&&r.granted){okSeed=s*7919;break;}
  }
  if(okSeed!=null){
    run(`G.rngState=${okSeed}; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.clubBoost=0`);
    run('makeDemand(G,"reinforce")');
    ok('谈成 1 个后还剩 1 个名额', run('G.demandLeft')===1);
    ok('已用预算 = 40', run('demandSpent(G)')===40);
    /* 满分话语权下 40+55=95 ≤ 100，第二个应当放行（这正是用户要的兑现） */
    const second=JSON.parse(run('JSON.stringify(canDemand(G,"tactics"))'));
    ok('高话语权可再提 55 档（40+55 ≤ 总分）', second.ok, JSON.stringify(second));
    /* 人为塞满 2 个名额 → 第三个必须 noChance */
    run(`G.demandLog.push({kind:'facility',season:G.season,granted:true})`);
    const no=JSON.parse(run('JSON.stringify(makeDemand(G,"tactics"))'));
    ok('谈满 2 个后再提被拒（noChance）', !no.ok&&no.reason==='noChance', JSON.stringify(no));
    ok('谈满后剩余名额归零', run('G.demandLeft')===0||run('demandGrantedCount(G)')>=2);
  }else{ ok('构造成功样本（概率路径）',false); }
  /* 掷骰纪律：makeDemand 消耗 RNG，预览不消耗 */
  run(`${MK}(5,5,22,424242,8)`);
  run('G.tenureSeasons=5; G.salary=payCapOf(G)');
  const r0=run('G.rngState');
  run('voiceScore(G); demandChance(voiceScore(G).total,"reinforce"); canDemand(G,"reinforce"); demandSpent(G); demandGrantedCount(G)');
  ok('预览不消耗 RNG（含预算三函数）', run('G.rngState')===r0);
  run('makeDemand(G,"reinforce")');
  ok('makeDemand 消耗 RNG（掷骰只在提交时）', run('G.rngState')!==r0);
}

/* ---------- D2 章 · 预算制（1204.8 用户反馈核心） ----------
   用户：「两个40的档和两个55的档最多执行两个（40+40/40+55）不影响平衡，
   可以在不超过总量的情况下执行，否则超过55就没有意义了。」
   这里逐条锁住「门槛之和 ≤ 话语权」这条唯一约束，以及总量没有变多。 */
console.log('\n-- D2 预算制 --');
{
  /* 造一个可控画像：薪资分靠 salary/clubTopPay，年资靠 tenureSeasons，
     表现分靠伪造一份 S 级 summary（impact 与 avgRating 都拉满）。 */
  const SETV=`(function(pay,tenure,grade){
    G.demandLog=[]; G.demandTried=[]; G.demandLeft=2;
    G.facilityTier=1; G.medicalTier=0; G.tacticsTilt=false; G.clubBoost=0;
    G.tenureSeasons=tenure;
    /* MK 踢完一季后可能已随队升级（天才成长快），级别会漂到英超。
       这里显式锁回英冠 + 争冠档（帽 150），画像稳定、便于精确构造总分。
       1204.8c 起硬顶已提到 400，英超争冠也能拿满薪资分，
       但用英冠画像可以让「薪资 45 + 年资 30 + C 5 = 80」这类边界算得准。 */
    G.clubTier=2;
    if(G.league&&+G.league.tier!==2){
      G.league=createLeague(2,G.clubIdx,null,calcCA(G));
    }
    if(G.league&&G.league.teams&&G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].group='title';
    G.salary=Math.round(payCapOf(G)*(pay/50)*10)/10;
    /* grade: 'S' 满额高光 / 'C' 平庸（impact 满但评分只有 6.0）/ null 无历史 */
    G.history=grade?[{season:G.season,position:G.position,role:G.fieldRoleId,
      stars:5,apps:38,impact:99999,avgRating:grade==='S'?8.0:6.0}]:[];
    return voiceScore(G).total;
  })`;
  /* 用英冠争冠画像（帽 150）：画像稳定，总分边界算得准。
     1204.8c 硬顶提到 400 后英超争冠也能拿满薪资分（另有专门断言）。 */
  run(`${MK}(2,4,26,424242,8)`);
  /* pay=48 而非 50：合同略低于帽子，payrise 才有空间（否则天然 maxed） */
  run(`${SETV}(48,5,'S')`);
  const vv=JSON.parse(run('JSON.stringify(voiceScore(G))'));
  /* 1204.8c：S 表现 20 → 35，三分量之和 113 被 clamp 到 100 */
  ok('高话语权画像（薪资 48 + 年资 30 + S 35 = 113 → clamp 100）', vv.total>=99, JSON.stringify(vv));
  /* 40+40 = 80：两个低门槛可以同季谈成 */
  const c40=JSON.parse(run('JSON.stringify(canDemand(G,"reinforce"))'));
  ok('高话语权下第一个 40 档放行', c40.ok);
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:true}]`);
  const c40b=JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))'));
  ok('40+40=80 ≤ 98 → 第二个 40 档放行（用户要的兑现）', c40b.ok, JSON.stringify(c40b));
  ok('已用额度现算为 40', run('demandSpent(G)')===40);
  /* 40+55 = 95 ≤ 98 也放行 */
  const c55=JSON.parse(run('JSON.stringify(canDemand(G,"tactics"))'));
  ok('40+55=95 ≤ 98 → 高低搭配也放行', c55.ok, JSON.stringify(c55));
  /* 55+55 = 110 > 100 → 必须拦 */
  run(`${SETV}(50,5,'S')`);
  run(`G.demandLog=[{kind:'tactics',season:G.season,granted:true}]`);
  const c55b=JSON.parse(run('JSON.stringify(canDemand(G,"facility"))'));
  ok('55+55=110 > 100 → 被拦（noBudget，平衡未被破坏）',
    !c55b.ok&&c55b.reason==='noBudget', JSON.stringify(c55b));
  ok('noBudget 携带诊断字段（spent/left/need）',
    c55b.spent===55&&c55b.need===55&&c55b.left===45);
  /* 话语权 80 时：40+40 刚好用满，55 档挤不进。
     1204.8c：C 表现 3 → 5，所以薪资分取 45（45+30+5=80）。 */
  run(`${SETV}(45,5,'C')`);
  const v80=run('voiceScore(G).total');
  ok('中等画像总分 80（薪资 45 + 年资 30 + C 5）', v80>=79&&v80<=81, String(v80));
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:true}]`);
  const mid=JSON.parse(run('JSON.stringify(canDemand(G,"tactics"))'));
  ok('总分 80 时 40+55=95 超额被拦', !mid.ok&&mid.reason==='noBudget', JSON.stringify(mid));
  const mid2=JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))'));
  ok('总分 80 时 40+40=80 恰好用满 → 放行', mid2.ok, JSON.stringify(mid2));
  /* 再加一个就超额：80 已用满 + 名额已满，第三个必须拦（总量没变多） */
  run(`G.demandLog.push({kind:'payrise',season:G.season,granted:true})`);
  const mid3=JSON.parse(run('JSON.stringify(canDemand(G,"facility"))'));
  ok('总分 80 用满后第三个被拦（个数与预算双重护栏）',
    !mid3.ok&&(mid3.reason==='noChance'||mid3.reason==='noBudget'), JSON.stringify(mid3));
  /* 跨季不串账：上一季谈成的不占本季额度 */
  run(`G.demandLog=[{kind:'tactics',season:G.season-1,granted:true},{kind:'facility',season:G.season-1,granted:true}]`);
  ok('上一季的额度不占本季（按 season 过滤）', run('demandSpent(G)')===0);
  /* 被拒不占额度 */
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:false}]`);
  ok('被拒的要求不占额度', run('demandSpent(G)')===0&&run('demandGrantedCount(G)')===0);
}

/* ---------- D3 章 · 窗口互斥（1204.8c 用户反馈） ----------
   用户：「更衣室提条件就封死了这赛季转会的路线，应该不再允许示好其他球队；
   同时，转会之后应该刷新更衣室话语权，同时当前窗口不能操作才对。」
   两条互斥都读当季记录（demandLog / transferHistory），零新增字段。 */
console.log('\n-- D3 窗口互斥 --');
{
  /* SETV 与 D2 同款画像工厂（D2 的是块级作用域，这里重建一份） */
  const SETV=`(function(pay,tenure,grade){
    G.demandLog=[]; G.demandTried=[]; G.demandLeft=2;
    G.facilityTier=1; G.medicalTier=0; G.tacticsTilt=false; G.clubBoost=0;
    G.tenureSeasons=tenure;
    G.clubTier=2;
    if(G.league&&+G.league.tier!==2){
      G.league=createLeague(2,G.clubIdx,null,calcCA(G));
    }
    if(G.league&&G.league.teams&&G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].group='title';
    G.salary=Math.round(payCapOf(G)*(pay/50)*10)/10;
    G.history=grade?[{season:G.season,position:G.position,role:G.fieldRoleId,
      stars:5,apps:38,impact:99999,avgRating:grade==='S'?8.0:6.0}]:[];
    return voiceScore(G).total;
  })`;
  run(`${MK}(2,4,26,424242,8)`);
  run(`${SETV}(48,5,'S')`);
  /* ① 提条件（无论成败）→ 示好封死 */
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:false}]`);
  ok('提过条件（被拒也算）→ demandMadeThisWindow=true',
    run('demandMadeThisWindow(G)')===true);
  const ap1=JSON.parse(run('JSON.stringify(approachClub(G,1,3))'));
  ok('提条件后示好被拦（demandMade，掷骰前拦截）',
    !ap1.ok&&ap1.reason==='demandMade', JSON.stringify(ap1));
  ok('示好被拦不消耗机会（approachesLeft 不变）', run('G.approachesLeft')===3);
  /* 谈成的同样封死 */
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:true}]`);
  const ap2=JSON.parse(run('JSON.stringify(approachClub(G,1,3))'));
  ok('谈成条件后示好同样被拦', !ap2.ok&&ap2.reason==='demandMade');
  /* 上一季提的不封本季（按 season 过滤） */
  run(`G.demandLog=[{kind:'reinforce',season:G.season-1,granted:true}]`);
  ok('上一季的条件不封本季窗口', run('demandMadeThisWindow(G)')===false);
  /* ② 转会 → 话语权刷新 + 本窗口不能提条件 */
  run(`${MK}(2,4,26,424242,8)`);
  run(`${SETV}(48,5,'S')`);
  run(`G.demandLog=[{kind:'reinforce',season:G.season,granted:true}];
       G.demandTried=['reinforce']; G.clubBoost=8; G.facilityTier=2; G.tacticsTilt=true;`);
  const vBefore=run('voiceScore(G).total');
  run(`G.offers=[{kind:'approach',club:'测试城',tier:2,clubIdx:5,
    band:'safe',role:ROLE_PLAN.starter.name,salary:60,years:3}]`);
  run('acceptOffer(0)');
  const after=JSON.parse(run(`JSON.stringify({
    tenure:G.tenureSeasons, boost:G.clubBoost, fac:G.facilityTier,
    tilt:G.tacticsTilt, tried:G.demandTried.length, log:G.demandLog.length,
    moved:transferredThisWindow(G), voice:voiceScore(G).total,
    form:voiceScore(G).form
  })`));
  ok('转会清零年资/补强/设施/倾斜（更衣室从零开始）',
    after.tenure===0&&after.boost===0&&after.fac===0&&after.tilt===false, JSON.stringify(after));
  ok('转会清空交涉记录（旧东家的谈判不带进新更衣室）',
    after.tried===0&&after.log===0);
  ok('转会后话语权刷新（年资 30 分归零，总分下降）',
    after.voice<vBefore&&after.voice<=vBefore-30+1, `${vBefore} → ${after.voice}`);
  ok('transferredThisWindow=true（读 transferHistory 当季记录）', after.moved===true);
  const cd=JSON.parse(run('JSON.stringify(canDemand(G,"reinforce"))'));
  ok('转会后本窗口提条件被拦（moved，优先于其他判定）',
    !cd.ok&&cd.reason==='moved', JSON.stringify(cd));
  const cd2=JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))'));
  ok('四种要求全部被 moved 拦（不只补强）', !cd2.ok&&cd2.reason==='moved');
  /* ③ 反向：先示好（未提条件）不影响提条件 —— 互斥是单向触发 */
  run(`${MK}(2,4,26,424242,8)`);
  run(`${SETV}(48,5,'S')`);
  run(`G.approachLog=[{key:'1:3',tier:1,clubIdx:3,club:'测试城',interest:70,offer:true,season:G.season}]`);
  const cd3=JSON.parse(run('JSON.stringify(canDemand(G,"reinforce"))'));
  ok('只示好未提条件 → 仍可提条件（接受报价才封死）', cd3.ok, JSON.stringify(cd3));
  /* ④ 跨季后互斥解除：advanceSeason 后新窗口两条路都重开 */
  run(`${MK}(2,4,26,424242,8)`);
  run(`${SETV}(48,5,'S')`);
  run(`G.transferHistory=[{season:G.season,from:'旧队',to:'新队',kind:'approach'}]`);
  ok('当季转会记录封死窗口', run('transferredThisWindow(G)')===true);
  run(`G.season++; G.transferHistory=G.transferHistory; `);
  ok('赛季推进后旧转会记录不再封新窗口', run('transferredThisWindow(G)')===false);
}

/* ---------- D4 · 1204.8c 薪资死循环解锁（用户三条反馈） ----------
   ① 「上赛季表现占比太低，初始薪资低，爆炸发挥几季也加不了薪，
       只能转会涨薪」→ 表现分加权 + 保底按评级分档。
   ② 「薪资到英超顶薪也只有 42/50」→ 全局硬顶 250 → 400。
   守护点：爆发赛季当季就能提加薪；平庸赛季仍谈不动；
           英超各档位拿满俱乐部顶薪时地位分都能到 50。 */
console.log('\n-- D4 薪资死循环解锁 --');
{
  /* ① 表现分加权：一个 S 赛季 + 一季年资就能过 40 门槛 */
  const SETV2=`(function(pay,tenure,grade){
    G.demandLog=[]; G.demandTried=[]; G.demandLeft=2;
    G.facilityTier=1; G.medicalTier=0; G.tacticsTilt=false; G.clubBoost=0;
    G.tenureSeasons=tenure; G.clubTier=2;
    if(G.league&&+G.league.tier!==2) G.league=createLeague(2,G.clubIdx,null,calcCA(G));
    if(G.league&&G.league.teams&&G.league.teams[G.clubIdx]) G.league.teams[G.clubIdx].group='title';
    G.salary=Math.round(payCapOf(G)*(pay/50)*10)/10;
    G.history=grade?[{season:G.season,position:G.position,role:G.fieldRoleId,
      stars:5,apps:38,impact:99999,avgRating:grade==='S'?8.0:grade==='A'?7.0:6.0}]:[];
    return voiceScore(G).total;
  })`;
  run(`${MK}(2,4,26,424242,8)`);
  /* 低薪（地位分 10）+ 一季年资（6）+ S 表现（35）= 51 → 过 40 */
  run(`${SETV2}(10,1,'S')`);
  const sV=run('voiceScore(G).total');
  const sGate=JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))'));
  ok('低薪 + 一季年资 + S 赛季 → 当季就能提加薪（死循环解锁）',
    sGate.ok&&sV>=40, `总分 ${sV} · ${JSON.stringify(sGate.reason||'ok')}`);
  /* 同样低薪但表现平庸（C=5）→ 10+6+5=21，仍谈不动 */
  run(`${SETV2}(10,1,'C')`);
  const cGate=JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))'));
  ok('低薪 + 平庸赛季仍谈不动（表现不够就该攒，不是白送）',
    !cGate.ok&&cGate.reason==='lowVoice', JSON.stringify(cGate));
  /* A 赛季（25）+ 两季年资（12）+ 低薪 10 = 47 → 也能谈 */
  run(`${SETV2}(10,2,'A')`);
  ok('低薪 + 两季年资 + A 赛季 → 也能提加薪',
    JSON.parse(run('JSON.stringify(canDemand(G,"payrise"))')).ok);

  /* ② 保底按评级分档：S 的 ratio/step 明显高于 C */
  const pf=JSON.parse(run(`JSON.stringify({
    S:payFloorOfGrade({apps:38,impact:99999,avgRating:8.0,stars:5,role:'poacher'}),
    C:payFloorOfGrade({apps:38,impact:99999,avgRating:6.0,stars:5,role:'poacher'}),
    none:payFloorOfGrade(null)})`));
  ok('S 赛季保底 70% / 步长 1.75', pf.S.ratio===0.70&&pf.S.step===1.75, JSON.stringify(pf.S));
  ok('平庸赛季保底仍是旧口径 35% / 1.25（升级落差不被抹平）',
    pf.none.ratio===0.35&&pf.none.step===1.25, JSON.stringify(pf.none));
  ok('S 保底比例与步长都高于 C（表现真的兑现成合同）',
    pf.S.ratio>pf.C.ratio&&pf.S.step>pf.C.step);

  /* ③ 英超四档：拿满俱乐部顶薪 → 薪资地位分都能到 50（旧硬顶 250 时只有 31/42） */
  const tops=JSON.parse(run(`(function(){
    newGame('顶薪','前锋','hometown','none','poacher','none',4242);
    G.clubTier=1;
    const out=[];
    ['title','upper','safe','releg'].forEach(b=>{
      let idx=0; for(let i=0;i<20;i++){ if(bandOf(1,i)===b){idx=i;break;} }
      G.clubIdx=idx; G.league=createLeague(1,idx,null,calcCA(G),false,G.clubName,G.clubCrestKey,0);
      G.league.teams[idx].group=b;
      const cap=payCapOf(G); G.salary=cap;
      out.push({band:b,top:clubTopPay(G),cap,pay:+voiceScore(G).pay.toFixed(1)});
    });
    return JSON.stringify(out);
  })()`));
  ok('英超四档拿满顶薪 → 薪资地位分全部 50/50（硬顶与财力同尺）',
    tops.every(t=>t.pay>=49.9), tops.map(t=>`${t.band} ${t.cap}→${t.pay}`).join(' | '));
  ok('硬顶不再钳制英超争冠/上游档（cap == 俱乐部顶薪）',
    tops.every(t=>Math.abs(t.cap-t.top)<1e-9), tops.map(t=>`${t.cap}/${t.top}`).join(' '));
  /* 小球队仍受自己财力钳制（「给不起高薪」的设计不动） */
  const lowCap=JSON.parse(run(`(function(){
    G.clubTier=5; G.clubIdx=18;
    G.league=createLeague(5,18,null,calcCA(G),false,G.clubName,G.clubCrestKey,0);
    return JSON.stringify({cap:payCapOf(G),top:clubTopPay(G)});
  })()`));
  ok('全国联赛帽子仍远低于全局硬顶（小球队给不起高薪不变）',
    lowCap.cap<=10, JSON.stringify(lowCap));
}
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

  /* ---------- 1204.8 薪资合同化 + 续约加薪 ----------
     用户反馈：「球员不重新签合同的情况下升级工资自动上涨了，这就导致
     我如果一直不转会，我的薪资一直是封顶的，那么要求高薪就毫无意义。」
     核心风险反转了：旧版怕加薪被 updateValue 冲掉，新版怕 updateValue
     **偷偷涨薪**。这里逐条锁住「合同不动 + 加薪有效 + 天花板 + 转会换约」。 */
  run(`${MK}(2,4,24,424242,8)`);
  run('G.tenureSeasons=3; G.salary=22; updateValue(G)');
  const payBase=run('G.salary'), capNow=run('payCapOf(G)');
  ok('合同薪资不被 updateValue 改动（签字数字）', payBase===22, `${payBase} / cap ${capNow}`);
  ok('该画像确有加薪空间（合同远低于帽子）', payBase<capNow-0.5,
    `${payBase} / cap ${capNow}`);
  /* 反复重算：身价怎么涨，合同都不动（这是本次修复的核心） */
  run('G.marketValue=G.marketValue*3; updateValue(G); updateValue(G)');
  ok('身价翻 3 倍后合同仍不动（不签新约就不涨）', run('G.salary')===22,
    `合同 ${run('G.salary')} / 市场参考 ${run('G.marketSalary')}`);
  ok('市场参考价随身价上涨（与合同拉开落差）', run('G.marketSalary')>payBase,
    `市场 ${run('G.marketSalary')} > 合同 ${payBase}`);
  /* 天花板兜底：合同高于新帽子时下调（降级场景） */
  run('G.salary=999; updateValue(G)');
  ok('超出俱乐部顶薪的合同被下调（降级兜底）', run('G.salary')<=capNow+1e-9,
    `${run('G.salary')} / cap ${capNow}`);
  /* 顶薪后拒收：不消耗 RNG / 机会 / 尝试记录 */
  run(`${MK}(5,4,22,424242,8)`);
  run('G.tenureSeasons=5; G.demandLeft=2; G.demandTried=[]; G.demandLog=[]');
  const smallCap=run('payCapOf(G)');
  ok('小球队顶薪很低（加薪空间天然受限）', smallCap<=10, String(smallCap));
  run('G.salary=payCapOf(G)');
  const prRng=run('G.rngState');
  const prMax=JSON.parse(run('JSON.stringify(makeDemand(G,"payrise"))'));
  ok('顶薪后加薪被拒（maxed）', !prMax.ok&&prMax.reason==='maxed', JSON.stringify(prMax));
  ok('加薪封顶拦截不消耗 RNG', run('G.rngState')===prRng);
  ok('加薪封顶拦截不消耗机会', run('G.demandLeft')===2);
  ok('加薪封顶拦截不写尝试记录', run('G.demandTried.length')===0);
  /* 正常路径：英冠中档、合同 40（帽子 80，仍有空间）+ 满年资 → 话语权过 40 门槛 */
  run(`${MK}(2,4,24,424242,8)`);
  let prOK=null;
  for(let s=1;s<=40&&!prOK;s++){
    run(`G.rngState=${s*104729}; G.tenureSeasons=5; G.salary=40;
         G.demandLeft=2; G.demandTried=[]; G.demandLog=[]; G.rep=50`);
    const before=run('G.salary');
    const r=JSON.parse(run('JSON.stringify(makeDemand(G,"payrise"))'));
    if(r.ok&&r.granted) prOK={before,after:run('G.salary'),rec:r.rec};
  }
  ok('存在续约加薪成功样本', !!prOK);
  if(prOK){
    ok('加薪后合同真的上涨', prOK.after>prOK.before, `${prOK.before} → ${prOK.after}`);
    ok('单次涨幅落在 +15%~25%',
      prOK.after/prOK.before>=1.15-0.01&&prOK.after/prOK.before<=1.25+1e-6,
      `×${(prOK.after/prOK.before).toFixed(4)}`);
    ok('加薪写入交涉记录（含新周薪）', prOK.rec.salary===prOK.after);
    ok('加薪消耗一个名额', run('G.demandLeft')===1);
    ok('加薪占 40 预算', run('demandSpent(G)')===40);
    /* 加薪不被后续重算冲掉（合同化的另一面） */
    const kept=prOK.after;
    run('updateValue(G); updateValue(G)');
    ok('谈成的加薪不被 updateValue 冲掉', run('G.salary')===kept,
      `${kept} → ${run('G.salary')}`);
    /* 自我强化：涨薪 → 薪资地位分上升 → 话语权更高 */
    const vAfter=run('voiceScore(G).total');
    run('G.salary=22');
    ok('涨薪抬高话语权（薪资地位分自我强化）', vAfter>run('voiceScore(G).total'),
      `${run('voiceScore(G).total').toFixed(1)} → ${vAfter.toFixed(1)}`);
  }
  /* 旧档倍率折算：保护玩家已谈到的待遇，然后删字段 */
  const prMig=JSON.parse(run(`(function(){
    const S=JSON.parse(JSON.stringify(G));
    S.salary=40; S.salaryBonus=0.4;
    const m=migrateSave(S);
    return JSON.stringify({sal:m.salary,bonus:m.salaryBonus,mkt:m.marketSalary});
  })()`));
  ok('旧档倍率折进合同（40 ×1.4 = 56）', Math.abs(prMig.sal-56)<1e-9, JSON.stringify(prMig));
  ok('折算后删除 salaryBonus 字段', prMig.bonus===undefined);
  ok('marketSalary 读档兜底为数字', typeof prMig.mkt==='number');
  /* 转会换约：新东家给的合同覆盖旧合同，年资同时清零 */
  run(`${MK}(4,3,22,20260202,10)`);
  const prClear=JSON.parse(run(`(function(){
    G.salary=5; G.tenureSeasons=3; G.salaryBonus=0.4;
    G.offers=[{club:'测试新东家',tier:2,clubIdx:3,salary:120,years:3,kind:'permanent'}];
    acceptOffer(0);
    return JSON.stringify({sal:G.salary,bonus:G.salaryBonus,tenure:G.tenureSeasons});
  })()`));
  ok('转会换新合同（旧合同不带去新东家）', prClear.sal===120&&prClear.tenure===0,
    JSON.stringify(prClear));
  ok('转会清除遗留倍率字段', prClear.bonus===undefined);
}

/* ---------- E2 章 · 出身平衡与低级别产量（1204.8 用户反馈） ----------
   用户①：「现在在英甲/乙的数据太超模了，前期成长曲线压低一点」
   用户②：「降低天才球员的起始属性，延长发展的时间，自然就平衡了，
           不然天才现在对比另外两个开局的优势太大」
   这里锁住两条：低级别产量梯度单调、三出身在同龄不再碾压。 */
console.log('\n-- E2 出身平衡与低级别产量 --');
{
  /* 低级别产量梯度：各级别 5★ 27 岁定标画像（本队争冠档）。
     现实金靴量级：英超 34~36 / 英冠 25~30 / 英甲 20~25 / 英乙以下更少。 */
  const PEAKT=`(function(seed,tier,idx){
    newGame('梯度','前锋','genius','tech','poacher','none',seed);
    G.clubTier=tier; G.clubIdx=idx; G.roleId='key'; G.age=27;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
    const ca0=calcCA(G);
    const target=leagueCAMean(tier)*STAR_BASE_RATIO+1.5*PLAYER_SPREAD_CA;
    const sc=target/ca0;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
    G.attr.stamina=Math.max(G.attr.stamina,16);
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(tier,idx,null,calcCA(G));
    let g=0,a=0;
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<fixtures.length;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound]; if(!fx) break;
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++; g+=m.goals; a+=m.assists;
      G.fitness=fitMax(G);
    }
    return JSON.stringify({g:g,a:a});
  })`;
  const S6=[777001,777002,777003,777004,777005,777006];
  const av=(rows,k)=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
  const goals={};
  for(const [t,idx] of [[1,1],[2,2],[3,8],[4,10],[5,18]]){
    goals[t]=av(S6.map(s=>JSON.parse(run(`${PEAKT}(${s},${t},${idx})`))),'g');
  }
  ok('英超巅峰定标不被新闸门影响（≥32 球，用户定标 35+10）',
    goals[1]>=32, goals[1].toFixed(1)+' 球');
  ok('低级别产量梯度单调（英超 > 英冠 > 英甲/英乙/全国）',
    goals[1]>goals[2]&&goals[2]>goals[3]&&goals[2]>goals[4]&&goals[2]>goals[5],
    `英超${goals[1].toFixed(1)} 英冠${goals[2].toFixed(1)} 英甲${goals[3].toFixed(1)} 英乙${goals[4].toFixed(1)} 全国${goals[5].toFixed(1)}`);
  ok('英甲/英乙/全国 5★ 产量 ≤28 球（不再超模，贴近本级金靴）',
    goals[3]<=28&&goals[4]<=28&&goals[5]<=28,
    `${goals[3].toFixed(1)} / ${goals[4].toFixed(1)} / ${goals[5].toFixed(1)}`);
  /* 年轻折扣：同画像 18 岁必须显著低于 27 岁 */
  const y18=av(S6.map(s=>JSON.parse(run(`(function(){
    const r=${PEAKT}(${s},3,8); return r;
  })()`))),'g');
  const yYouth=av(S6.map(s=>JSON.parse(run(`(function(){
    newGame('青年','前锋','genius','tech','poacher','none',${s});
    G.clubTier=3; G.clubIdx=8; G.roleId='key'; G.age=18;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=8;});
    const ca0=calcCA(G);
    const target=leagueCAMean(3)*STAR_BASE_RATIO+1.5*PLAYER_SPREAD_CA;
    const sc=target/ca0;
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(G.attr[k]*sc)));});
    G.attr.stamina=Math.max(G.attr.stamina,16);
    G.fitness=fitMax(G); G.potential=300;
    G.league=createLeague(3,8,null,calcCA(G));
    let g=0;
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<fixtures.length;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound]; if(!fx) break;
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++; g+=m.goals;
      G.fitness=fitMax(G);
    }
    return JSON.stringify({g:g});
  })()`))),'g');
  ok('同能力 18 岁产量低于 27 岁（年轻球员还没适应）',
    yYouth<y18*0.9, `18岁 ${yYouth.toFixed(1)} vs 27岁 ${y18.toFixed(1)}`);
  /* 三出身：天才起始 CA 必须低于另两个出身的本级相对水平，
     且 24 岁时不再碾压（用户核心诉求）。 */
  const startCA={};
  for(const o of ['genius','youth','hometown']){
    startCA[o]=av(S6.map(s=>JSON.parse(run(`(function(){
      newGame('出身','前锋','${o}','tech','poacher','none',${s});
      return JSON.stringify({ca:calcCA(G),st:caStars(calcCA(G),G.clubTier)});
    })()`))),'ca');
  }
  ok('天才起始 CA 显著低于豪门弃子/中流砥柱（降起点）',
    startCA.genius<110&&startCA.genius<startCA.youth&&startCA.genius<startCA.hometown,
    `天才${startCA.genius.toFixed(0)} 弃子${startCA.youth.toFixed(0)} 中流${startCA.hometown.toFixed(0)}`);
  ok('天才起始不再是本级 4★（少年还没长开）',
    av(S6.map(s=>JSON.parse(run(`(function(){
      newGame('出身','前锋','genius','tech','poacher','none',${s});
      return JSON.stringify({st:caStars(calcCA(G),G.clubTier)});
    })()`))),'st')<3.2);
  /* 发展期延长：天才第 8 季（24 岁）CA 必须明显低于旧基线 210 */
  const g8=JSON.parse(run(`(function(){
    newGame('发展','前锋','genius','tech','poacher','none',777001);
    for(let s=0;s<8;s++){
      fixtures=genFixture(G); viewRound=0;
      for(let r=0;r<fixtures.length;r++){
        G.roundTrained=-1; G.weekFitPlan=null;
        doTraining('tech','basic',3); prepareMatchFitness();
        const fx=fixtures[viewRound]; if(!fx) break;
        const m=simMatch(G,fx.opp,fx.home,'normal');
        m.round=viewRound; applyWeekResult(m,3); viewRound++;
      }
      const r=advanceSeason(); if(r.retired) break;
    }
    return JSON.stringify({age:G.age,ca:calcCA(G)});
  })()`));
  ok('天才发展期被拉长（25 岁 CA <205，旧基线 217）',
    g8.ca<205, `${g8.age}岁 CA${g8.ca.toFixed(0)}`);
  /* 1204.8b/c：天才 squad 起步不是永远坐板凳 —— 纯表现驱动，
     升先发门槛 6.5（1204.8c 用户定案）后 1~2 季内升档、2~3 季到核心。
     首季以替补为主（可能季中升先发），场均必须明显少于 90。 */
  const climb=JSON.parse(run(`(function(){
    const out=[];
    for(const seed of [20261203,777,424242]){
      newGame('升档','前锋','genius','tech','poacher','taker',seed);
      G.attr.stamina=Math.max(G.attr.stamina,10); G.fitness=fitMax(G);
      const role0=G.roleId;
      let firstKeySeason=-1,firstUpSeason=-1,minSum=0,apps=0,s=0;
      for(s=1;s<=6&&!G.retired;s++){
        fixtures=genFixture(G); viewRound=0;
        const lines=['tech','mind','body'];
        for(let r=0;r<fixtures.length;r++){
          G.roundTrained=-1; G.weekFitPlan=null;
          doTraining(lines[r%3],'basic',3,[]); prepareMatchFitness();
          const fx=fixtures[viewRound]; if(!fx) break;
          const m=simMatch(G,fx.opp,fx.home,'normal');
          m.round=viewRound; applyWeekResult(m,3); viewRound++;
          if(G.pendingReport)G.pendingReport=null;
          if(s===1){minSum+=m.minutes||0;apps++;}
          G.fitness=Math.max(G.fitness,fitMax(G)*0.5);
        }
        if(firstUpSeason<0&&G.roleId!=='squad') firstUpSeason=s;
        if(firstKeySeason<0&&G.roleId==='key') firstKeySeason=s;
        const rr=advanceSeason(); if(rr.retired) break;
        G.offers=[]; G.fitness=fitMax(G);
        if(firstKeySeason>0) break;
      }
      out.push({role0,firstUpSeason,firstKeySeason,minAvg:Math.round(minSum/Math.max(1,apps))});
    }
    return JSON.stringify(out);
  })()`));
  ok('天才替补起步（三 seed 开档都是 squad）',
    climb.every(c=>c.role0==='squad'), JSON.stringify(climb.map(c=>c.role0)));
  /* 1205.10 I4 改锚（owner 裁决）：t4/t5 升先发门槛 6.5 → 6.3，
     天才首季升先发由 3/6 变 6/6，场均分钟 43.4 → 54.6（三 seed 56/68/66）。
     原锁「<60」是 1204.8c 时代「首季基本坐板凳」的观测口径，
     I4 的**目标就是让天才首季摸到先发**，该口径已与机制意图相反。
     新口径守两条语义（都不放宽）：
       ① 仍明显少于满场 90（首季不是绝对主力，爬坡代价保留）
       ② 不得整季零先发（I4 失效会退回 43 分钟，下界 50 会红）
     归因与候选定标见 js/engine.js ROLE_UP_MIN_LOW / tools/p2d-120510.js。 */
  ok('天才首季场均分钟 50~80（1205.10 I4 改锚：摸到先发但非绝对主力）',
    climb.every(c=>c.minAvg>=50&&c.minAvg<80), climb.map(c=>c.minAvg+'分钟').join(' / '));
  ok('天才首季仍明显少于满场（<80，爬坡代价未被 I4 抹平）',
    climb.every(c=>c.minAvg<80), climb.map(c=>c.minAvg).join('/'));
  ok('天才 2 季内升出替补席（6.5 门槛不再卡死 6.8 均分）',
    climb.every(c=>c.firstUpSeason>0&&c.firstUpSeason<=2),
    climb.map(c=>'S'+c.firstUpSeason).join(' / '));
  ok('天才靠表现 4 季内升核心（不是永远坐板凳）',
    climb.every(c=>c.firstKeySeason>0&&c.firstKeySeason<=4),
    climb.map(c=>'S'+c.firstKeySeason).join(' / '));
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
  ok('旧档要求机会给满 2（进休赛期就能用）', mig.left===2);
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
  ok('越界机会钳到 2', clampRes.l===2);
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
    G.tenureSeasons=5; G.salary=payCapOf(G);
  `);
  urun('renderOffseason()');
  ok('休赛期方格显示话语权分值', /^\d+$/.test(els['os-voice-score'].textContent),
    els['os-voice-score'].textContent);
  ok('方格副标题给出可提的要求', els['os-voice-sub'].textContent.length>0,
    els['os-voice-sub'].textContent);
  /* 打开面板 */
  urun('renderVoice()');
  ok('面板总分渲染', /^\d+$/.test(els['vo-total'].textContent));
  ok('面板预算文案（1204.8：可用分量 + 最多个数）',
    els['vo-chance'].textContent.includes('分量')&&els['vo-chance'].textContent.includes('2'),
    els['vo-chance'].textContent);
  ok('三分量条渲染 3 段', (els['vo-bar'].innerHTML.match(/<i /g)||[]).length===3);
  ok('三分量图例渲染 3 项', (els['vo-legend'].innerHTML.match(/<span>/g)||[]).length===3);
  ok('处境解释非空（讲清小球队顶薪）', els['vo-why'].textContent.length>10);
  ok('四张要求卡渲染（1204.7 含续约加薪）', els['vo-reqs'].children.length===4);
  /* 卡片内容：门槛 / 成功率 / 效果。
     1205.5 T4③ 随版校准：卡片按「可提 > 分量不足 > 已完成」分组排序，
     index 0..3 不再固定对应四种要求 → 按卡名找卡（harness 失配，非放宽）。 */
  const cards=els['vo-reqs'].children;
  const cardByName=n=>cards.find(c=>String(c.innerHTML).includes('<b>'+n));
  const cRein=cardByName('要求补强'), cPay=cardByName('要求续约加薪'),
        cTact=cardByName('要求战术倾斜'), cFac=cardByName('要求改善设施');
  ok('补强卡带门槛 40', cRein&&cRein.innerHTML.includes('门槛 40'));
  ok('加薪卡带门槛 40', cPay&&cPay.innerHTML.includes('门槛 40'));
  ok('倾斜卡带门槛 55', cTact&&cTact.innerHTML.includes('门槛 55'));
  ok('设施卡带门槛 55（1204.7 降门槛）', cFac&&cFac.innerHTML.includes('门槛 55'));
  ok('卡片展示效果说明', cRein&&cRein.innerHTML.includes('班底')&&cFac&&cFac.innerHTML.includes('恢复'));
  ok('加薪卡展示本队顶薪与涨幅区间',
    cPay&&cPay.innerHTML.includes('周薪')&&cPay.innerHTML.includes('顶薪'));
  /* 按钮状态：够门槛的可点 */
  const btnOf=c=>c.children.find(x=>x.tagName==='BUTTON');
  const vNow=JSON.parse(urun('JSON.stringify(voiceScore(G))'));
  const b0=btnOf(cRein);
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
  /* 恢复高话语权，点按钮 → 确认层 → 提交（按卡名找补强卡，T4③ 排序后 index 不稳） */
  urun('G.tenureSeasons=5; updateValue(G); renderVoice()');
  const cb=btnOf(els['vo-reqs'].children.find(c=>String(c.innerHTML).includes('<b>要求补强')));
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
    /* 重渲染：已提过的卡显示结果且禁用（按卡名找，排序后沉底） */
    urun('renderVoice()');
    const c0=els['vo-reqs'].children.find(c=>String(c.innerHTML).includes('<b>要求补强')), b=btnOf(c0);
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

  /* ---- 1204.8c 确认层按钮文案不残留（用户：「退役的时候按钮显示报价」）----
     确认层全局复用，旧实现只在 opts.yes/no 传值时才写文案 ——
     示好成功那次写的是「查看报价」，接着点退役就挂着「查看报价」。
     现在缺省回落「确定/取消」，且退役显式传专用文案。 */
  urun('openConfirm("对你很感兴趣",function(){},{yes:"查看报价",no:"稍后再看"})');
  ok('示好弹窗按钮文案生效',
    els['confirm-yes'].textContent==='查看报价'&&els['confirm-no'].textContent==='稍后再看');
  urun('openConfirm("无关弹窗",function(){},{})');
  ok('未传文案时回落确定/取消（不残留上一次的「查看报价」）',
    els['confirm-yes'].textContent==='确定'&&els['confirm-no'].textContent==='取消',
    `${els['confirm-yes'].textContent}/${els['confirm-no'].textContent}`);
  /* 退役入口：走真实绑定，检查确认层文案 */
  urun('bindOffseason()');
  const retireTile=els['os-retire'];
  if(retireTile&&retireTile.onclick){
    retireTile.onclick();
    ok('退役确认框标题正确', els['confirm-text'].textContent.includes('结束职业生涯'));
    ok('退役确认按钮不再是「查看报价」（用户实测 bug）',
      els['confirm-yes'].textContent!=='查看报价'
      &&els['confirm-yes'].textContent==='结束生涯',
      els['confirm-yes'].textContent);
    ok('退役取消按钮文案贴合语义', els['confirm-no'].textContent==='再踢一阵',
      els['confirm-no'].textContent);
    /* 关掉弹窗，别把确认层留在 show 态影响后续 */
    if(els['confirm-no'].onclick) els['confirm-no'].onclick();
  }else{
    ok('退役方格已绑定点击（构造失败）', false);
  }
}

/* ---------- H · 1204.8c 社区盾跨级别队徽 ----------
   用户：「社区盾杯现在在面对非同一级别球队时，球徽会出错」。
   根因：邀请赛分支建池时没写 crestKey，且 idx 用了 CA 排序/数组下标，
   UI 的 crestKeyOf 缺权威键就退化成现拼索引 → 徽与队名错位。 */
console.log('\n-- H 社区盾队徽 --');
{
  ok('邀请赛分支显式写 crestKey（玩家=身份键，AI=1-真实下标）',
    /crestKey:isMe\?\(g\.clubCrestKey\|\|\(g\.clubTier\+'-'\+g\.clubIdx\)\):\('1-'\+idx\)/.test(read('js/cups.js')));
  ok('idx 按队名在英超名册的真实下标取（不再用数组序号）',
    /const idxOfName=nm=>\{/.test(read('js/cups.js'))
    &&/const idx=idxOfName\(nm\);/.test(read('js/cups.js')));
  const shield=JSON.parse(run(`(function(){
    newGame('徽','前锋','genius','none','poacher','none',4242);
    G.clubTier=1; G.clubIdx=3; G.clubName='韦尔德斯通';
    G.league=createLeague(1,3,null,calcCA(G),true,G.clubName,G.clubCrestKey,0);
    G.history=[{season:1,tier:1,standing:1,club:'利物浦'}];
    G.cupHistory={fa:{champion:'韦尔德斯通'}};
    initCups(G);
    const st=G.cups.shield;
    const cw=cupWeekSummary(G);
    return JSON.stringify({pool:st.pool.map(t=>({n:t.name,idx:t.idx,key:t.crestKey,me:!!t.isPlayer})),
      oppKey:cw.oppCrestKey,opp:cw.opp,myKey:G.clubCrestKey});
  })()`));
  ok('社区盾两队都带权威 crestKey（不再为 null）',
    shield.pool.every(t=>!!t.key), JSON.stringify(shield.pool));
  /* 对手是利物浦（英超名册第 0 位）→ 键必须是 1-0 */
  ok('AI 对手队徽键 = 英超名册真实下标（利物浦 1-0）',
    shield.opp==='利物浦'&&shield.oppKey==='1-0', `${shield.opp} ${shield.oppKey}`);
  ok('跨级别玩家仍用出身身份键（升级后徽不换）',
    shield.pool.some(t=>t.me&&t.key===shield.myKey), shield.myKey);
  /* 名册里每一支队的键都必须与队名一一对应（抽查 5 支） */
  const mapOk=JSON.parse(run(`(function(){
    const pl=LEAGUE_TIERS.find(t=>t.id===1);
    const bad=[];
    [0,1,5,11,19].forEach(i=>{
      const nm=pl.clubs[i].name;
      G.history=[{season:1,tier:1,standing:1,club:nm}];
      G.cupHistory={fa:{champion:'韦尔德斯通'}};
      initCups(G);
      const t=G.cups.shield.pool.find(x=>x.name===nm);
      if(!t||t.crestKey!=='1-'+i) bad.push(nm+':'+(t?t.crestKey:'null'));
    });
    return JSON.stringify(bad);
  })()`));
  ok('抽查 5 支英超队：队徽键与队名严格对应', mapOk.length===0, JSON.stringify(mapOk));
}

/* ---------- I 章 · 1204.8d 玩家 PA 整体下调 ----------
   用户原话：「玩家的 PA 给的太高了，5 星的数据没问题，但是后面还会
   CA 持续上涨，最终到平均 19 这样的怪物时，数据就夸张的不行了。」
   并强调：「我就用的模拟，你不仅要算训练，还要算比赛。」
   ------------------------------------------------------------
   所以这一章的曲线锁必须走**真实模拟路径**（simTrainLine/simTrainDays
   反解满血天数 → doTraining → cupPlayWeek 按定位出场 → simMatchWithPlan
   → applyWeekResult 内含 matchGrowth），不能用「每周固定练 3 天 +
   体能地板作弊」的简化探针 —— 那条路量出来的峰值比真实模拟低 20 CA，
   会把怪物误判成正常。 */
console.log('\n-- I PA 下调（1204.8d）--');
ok('开档潜力：天才 17~18 / 其余 16~18（旧 18~20 / 17~19）',
  /const capBase=origin\.id==='genius'\?ri\(17,18\):ri\(16,18\);/.test(eng));
ok('旧的高 PA 档已彻底移除（不再有 ri(18,20) / ri(17,19)）',
  !/ri\(18,20\)/.test(eng)&&!/ri\(17,19\)/.test(eng));
ok('PA 下限仍是「当前 CA + 30」，上限仍是 CA_CEIL（机制不动）',
  /G\.potential=clamp\(capBase\*15,Math\.round\(ca\/15\)\*15\+30,CA_CEIL\);/.test(eng));
ok('paAttrCap 换算与 clamp(6,20) 保持不变（老档 PA300 仍可读）',
  /function paAttrCap\(\)\{\s*return clamp\(Math\.round\(\(G\.potential\|\|CA_CEIL\)\/15\),6,20\);/.test(eng));
ok('CA_CEIL 仍是 300（虚量口径不动，只动开档 PA）',
  /const CA_CEIL=300;/.test(data));
ok('突破通道仍在（潜力墙是软约束，20 级是传说不是日常）',
  /const TRAIN_BREAKTHROUGH=true;/.test(data)&&/Math\.max\(0\.05, 0\.22\*Math\.pow\(0\.55,lv-cap\)\)/.test(eng));
ok('老档迁移：3 级 8 队时代 PA 保底 17 不被下调（兼容不破坏）',
  /if\(oldTierSchema\) S\.potential=Math\.max\(S\.potential,17\*15\);/.test(eng));

/* 真实模拟生涯：6 seed × 18 季，三出身各跑一遍 */
const PA_CAREER=`(function(origin,seed,seasons){
  newGame('PA锁','前锋',origin,'tech','poacher','none',seed);
  const pa=G.potential, cap=paAttrCap();
  const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
  const rows=[];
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
    const all=Object.keys(G.attr);
    rows.push({age:G.age,tier:G.clubTier,ca:calcCA(G),
      avg:all.reduce((t,k)=>t+G.attr[k],0)/all.length,
      top5:keyAttrList(G).reduce((t,k)=>t+G.attr[k],0)/5,
      n19:all.filter(k=>G.attr[k]>=19).length,
      n20:all.filter(k=>G.attr[k]>=20).length,
      g:G.seasonStats.goals});
    const r=advanceSeason(); if(r.retired) break;
    G.offers=[]; G.fitness=fitMax(G);
  }
  const best=rows.reduce((b,r)=>r.ca>b.ca?r:b,rows[0]);
  return JSON.stringify({pa,cap,peakCA:best.ca,peakAge:best.age,
    avg:+best.avg.toFixed(2),top5:+best.top5.toFixed(2),
    n19:best.n19,n20:best.n20,
    maxG:Math.max.apply(null,rows.map(r=>r.g)),
    ca31:(rows.find(r=>r.age===31)||{ca:0}).ca,
    ca34:(rows.find(r=>r.age===34)||{ca:0}).ca});
})`;
const PA_SEEDS=[20261203,777,424242,1077,555,60221];
const paAvg=(a,k)=>a.reduce((s,r)=>s+r[k],0)/a.length;
const paRun={};
['genius','hometown','youth'].forEach(o=>{
  paRun[o]=PA_SEEDS.map(s=>JSON.parse(run(`${PA_CAREER}('${o}',${s},18)`)));
});
/* 开档 PA 区间：天才 255~270、其余 240~270（capBase×15，下限 CA+30 不会顶上去） */
ok('天才开档 PA 全部落在 255~270',
  paRun.genius.every(o=>o.pa>=255&&o.pa<=270),
  paRun.genius.map(o=>o.pa).join('/'));
ok('其余出身开档 PA 全部落在 240~270',
  ['hometown','youth'].every(o=>paRun[o].every(x=>x.pa>=240&&x.pa<=270)),
  paRun.hometown.map(o=>o.pa).join('/')+' | '+paRun.youth.map(o=>o.pa).join('/'));
ok('单属性上限不再出现 19/20（天才 17~18、其余 16~18）',
  ['genius','hometown','youth'].every(o=>paRun[o].every(x=>x.cap>=16&&x.cap<=18)),
  paRun.genius.map(o=>o.cap).join('/'));
/* 核心护栏：峰值 CA 必须贴着英超 5★ 门槛（caStars(230,1)=5★），
   不能再像旧值那样冲到 250~265（那一段没有任何星级回报，纯膨胀产量）。 */
ok('天才峰值 CA 均值 ≤240（旧值 250，5★ 门槛 230）',
  paAvg(paRun.genius,'peakCA')<=240, paAvg(paRun.genius,'peakCA').toFixed(1));
ok('天才峰值 CA 均值 ≥225（仍够得着英超 5★，没砍废）',
  paAvg(paRun.genius,'peakCA')>=225, paAvg(paRun.genius,'peakCA').toFixed(1));
ok('天才峰值全属性均 ≤16（用户：别再涨到平均 19 的怪物）',
  paAvg(paRun.genius,'avg')<=16, paAvg(paRun.genius,'avg').toFixed(2));
ok('天才峰值前五属性均 ≤16.5（长板也不许堆成怪物）',
  paAvg(paRun.genius,'top5')<=16.5, paAvg(paRun.genius,'top5').toFixed(2));
ok('天才峰值季没有任何一项 ≥19（旧值高 PA 种子能摸到 19~20）',
  paRun.genius.every(o=>o.n19===0), paRun.genius.map(o=>o.n19).join('/'));
ok('天才峰值季进球均值 ≤45（旧值 50.5，最高 64）',
  paAvg(paRun.genius,'maxG')<=45, paAvg(paRun.genius,'maxG').toFixed(1));
/* 1205.6 M3 重定标：原区间 25~28.5（原意「不再一路涨到 31 岁」）。
   M3 给 27~30 平台期释放了维持系数 MATCH_PLATEAU_KEEP=0.15，
   巅峰期延长是设计意图 —— 实测峰值年龄均值 26.0 → 29.8。
   新区间 28~31：下界 28 守住「巅峰确实延长了」（若 M3 失效会退回 26 而红），
   上界 31 守住「不超过平台期尾」（若系数被加码到 0.20，部分 seed 峰值
   会落到 31 岁并触发下一条「31岁CA低于峰值」红）。
   归因与定标表见 tools/p1c-12056.js 信号注册段 / data.js MATCH_PLATEAU_KEEP。
   1205.9 N2：本条（天才峰值年龄 28~31）**未动**，实测仍 29.8 ——
   N2 只改 31+ 的训练周衰退概率，作用域在峰值之后，峰值年龄不受影响。 */
ok('天才 CA 峰值出现在 28~31 岁（1205.6 M3：平台期维持延长巅峰）',
  paAvg(paRun.genius,'peakAge')>=28&&paAvg(paRun.genius,'peakAge')<=31,
  paAvg(paRun.genius,'peakAge').toFixed(1));
/* 1205.9 N2 护栏改锚（owner 裁决，语义不放宽）：
   原锁「天才 31 岁 CA 低于峰值」在 DECAY_AGE_K 1.1 → 0.45 后变 4/6 ——
   老将 31~34 岁不再断崖，31 岁仍可能高于 30 岁峰值前的某季读数。
   本条守的语义是「巅峰后只降不升」，观测点从 31 岁移到**老将窗口末端 34 岁**：
   实测 34 岁 6/6（33 岁也 6/6）。这不是放宽 —— 若衰退被整体关掉
   （K→0），34 岁会反超峰值而本条照样红。
   31 岁读数改为诚实披露（4/6），不再作为断言。
   归因与定标见 data.js DECAY_AGE_K / tools/p2c-12059.js。 */
ok('天才 34 岁 CA 低于峰值（1205.9 N2 改锚：老将窗口末端仍只降不升）',
  paRun.genius.every(o=>o.ca34>0&&o.ca34<o.peakCA),
  paRun.genius.map(o=>o.ca34+'<'+o.peakCA).join(' '));
ok('天才 31 岁 CA 低于峰值的 seed 数 = 4（1205.9 N2 诚实披露，非断言放宽）',
  paRun.genius.filter(o=>o.ca31>0&&o.ca31<o.peakCA).length===4,
  paRun.genius.map(o=>o.ca31+'/'+o.peakCA).join(' '));
/* 另两条出身本来就不产怪物，只降一档，保住「扛进球 / 重新证明」的爽感 */
ok('中流砥柱峰值季进球 ≥18（核心得分手没被砍废）',
  paAvg(paRun.hometown,'maxG')>=18, paAvg(paRun.hometown,'maxG').toFixed(1));
ok('豪门弃子峰值 CA ≥225（仍能爬到英超 5★ 门口）',
  paAvg(paRun.youth,'peakCA')>=225, paAvg(paRun.youth,'peakCA').toFixed(1));
ok('三出身峰值全属性均都 ≤16（怪物通道整体关闭）',
  ['genius','hometown','youth'].every(o=>paAvg(paRun[o],'avg')<=16),
  ['genius','hometown','youth'].map(o=>paAvg(paRun[o],'avg').toFixed(2)).join('/'));

console.log(`\n==== voice-1204: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);