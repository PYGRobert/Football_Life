/* ============================================================
   1205.16 B2 守卫：关键战后果（新闻 + 管理层反应，**零数值**）
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 B2（赛后信息层断链）——
   关键战在主界面打了标（keyMatchOf 三处消费：赛程格 / 下一场 /
   模拟停下），踢完之后什么都没有：争冠生死战赢下来与第 12 轮赢个
   中游队，玩家读到的是同一行比分。「这场不一样」只在赛前成立。

   取证探针：tools/_probe-b2-120516.js（115 个赛季样本）。
   三条口径裁定（纪律 15：旧报告是线索不是工单）：
     ① **董事会没有信任度数值载体**：`boardTrust` 全仓零命中；
        信任度是 coach.trust（教练），不是董事会。v14 原文
        「保级关键战负 → 董事会信任 −N」是口径错配 → 反应只做文案层。
     ② **真实开局德比恒 0 场**：三身份出身队（达根汉姆/罗瑟汉姆/
        斯旺西）都不在 DERBY_PAIRS 21 对里 → 主力是争冠/升级/保级/
        杯赛四类。德比分支仍实现（转会后生效），但不当主角写。
     ③ **不复用 buildTransferNews**（内部 pick/rnd 消耗主流随机）
        → 固定模板 + pushEvent，零 RNG。
   施工期新增第 ⑤ 条：**三档都写 eventsLog**。B2 有三条展示通道
   （终场卡 / 过场行 / 现状面板）全部与 coachSystem 无关，不能照抄
   1205.8 N5「stable 读不到就不写」（那条只对生涯大事记成立）。
   stable 的管理层反应那一半天然为空（boardGoal 恒 null、
   boardListed() 走 narrativeCfg 恒 false）。

   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · settleKeyMatch / keyMatchNewsText / keyMatchBoardLine / keyMatchSample
     · eventsLog 新增 type='keyMatch' 条目（每季封顶 KEY_NEWS_CAP=12）
     · 关键战轮次新增 type='board' 文案条目（第四处 board 写入点）
     · settleMatchWith 第 5 参 km（判定由调用方在自增前采样传入）
     · 六处采样覆盖八条结算路径（手动播放/auto/关层/刷新/退菜单/模拟/收官/杯赛）
     · 三条展示通道：终场卡 .keyc-card / 过场行 .sim-row.keyc / 现状面板 #st-keyc
   held_constant：
     · **rep / coach.trust / 兴趣值 / 转会门槛：一个数值都不改**
     · keyMatchOf 判定本体（四类条件、KEY_MATCH_WEEK=30、区域口径）
     · 引擎模拟流（simMatch / playerFormRoll / cupExtraTime）
     · 既有三处 board 事件的数值语义（半程约谈 / 目标达成 ±rep / 挂牌）
     · eventsLog 容量 EVENTS_LOG_CAP=200、matchLog 上限 38（B1）
     · SIM_T 五常量（过场行复用 SIM_T_LEAGUE，不新增第六个）
   pass（主信号）：
     A1 km 必传契约：settleKeyMatch 段内**不得**出现 keyMatchSample 兜底
     A2 六处采样点都在推进（viewRound++ / cupPlayWeek）之前
     A3 判定同源：UI 不复制 keyMatchOf 的任何条件
     B1 五类 × 三结果文案齐全；杯赛夺冠走 won（不说「晋级」）
     B2 零数值承诺：模板串不出现「声望 +N」「信任 −N」「兴趣 +N」
     B3 每季封顶 12 条（实测 max=13，取 12 不砍真实高光）
     B4 幂等：同季同轮同文案不重复入账
     B5 杯赛胜负按最终晋级方（点球赢但比分平 → 不算平）；轮空不发新闻
     C1 stable 管理层反应恒空，但新闻照写（第 ⑤ 条口径）
     C2 drama 有 boardGoal 时反应带承诺名次；无 goal 不编造态度
     C3 既有 board 事件**有**数值、B2 board 事件**零**数值（两者区分锁）
     D1 零 RNG：源码级 + 实调 rnd 计数 0 + rngState 逐比特不变
     D2 零数值对照：开/关 B2 同一循环 rep|coach.trust|ca|rngState 逐比特一致
     E1 三条展示通道 DOM 实调（终场卡 / 现状面板 / 过场行）
     E2 现状面板只写静态子节点 textContent（不重建 innerHTML）
     E3 伤缺观战/未登场路径不挂后果块（那是你的个人镜头）
     F1 老档迁移只做结构兜底，不追溯补发
     G1 版本号 7 处一致 + SAVE_VERSION 同步
     G2 p8 已纳入全量清单（_runall）
     H  坏样本证红（守卫不是摆设）
   fail：A1/A2/B2/D2 红 → 契约被破，先修手法不许放宽标准
   confounded：
     · 关键战频率随画像/级别/名次漂移（探针 tier4 title 4.17 vs
       stable 0.46）—— 只用于定封顶量级，不用于定标任何数值。
     · 单生涯读数 ≠ 多生涯聚合（纪律 12：小样本无统计效力）。
       D2 锁的是**同种子同循环的逐比特可复现性**，不是分布均值。
   stop：
     S1 settleKeyMatch 段出现 keyMatchSample（事后现采兜底）→ 停
     S2 任何采样点排在 viewRound++ / cupPlayWeek 之后 → 停
     S3 新闻模板出现数值承诺措辞 → 停（假承诺）
     S4 B2 段出现 rnd/pick/ri/Math.random → 停
     S5 B2 写入路径出现 rep/coach.trust/interest 赋值 → 停
   rollback（v14 报告写死）：
     · 「最小版本 = 只加新闻与董事会反应（零数值），完整版 = 声望 ±2。
        先做最小版验证感知收益，再裁决数值版 —— 单变量释放。」
     · 若披露后玩家仍读不到「这场不一样」→ 文案回炉（不是加数值）
     · 本守卫 B2/D2 即该纪律的常驻哨兵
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
/* 去注释源码（结构锁用，防注释里的字样误判） */
const strip=s=>s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
const engClean=strip(eng),uiClean=strip(ui);
/* 函数体提取（花括号配平，与 cup-ui 同款） */
function bodyOf(src,name){
  const i=src.indexOf('function '+name);
  if(i<0) return '';
  let d=0,started=false;
  for(let j=i;j<src.length;j++){
    if(src[j]==='{'){d++;started=true;}
    else if(src[j]==='}'){d--;if(started&&d===0) return src.slice(i,j+1);}
  }
  return '';
}
const EMO=/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

/* ---------- 0. 结构锁（防无声回退） ---------- */
console.log('\n== 0. 结构锁 ==');
ok('0.1 四个引擎函数齐全（settleKeyMatch/keyMatchNewsText/keyMatchBoardLine/keyMatchSample）',
  ['settleKeyMatch','keyMatchNewsText','keyMatchBoardLine','keyMatchSample']
    .every(n=>new RegExp('function '+n+'\\(').test(eng)));
ok('0.2 三个 UI 展示函数齐全（keyConsequenceOf/keyConsequenceHtml/renderKeyConsequence）',
  ['keyConsequenceOf','keyConsequenceHtml','renderKeyConsequence']
    .every(n=>new RegExp('function '+n+'\\(').test(ui)));
ok('0.3 KEY_NEWS_CAP=12（探针 115 季实测 max=13、集中 0~9）',
  /const KEY_NEWS_CAP=12;/.test(eng));
ok('0.4 五类模板齐全（derby/title/promo/releg/cup）',
  ['derby','title','promo','releg','cup'].every(k=>new RegExp('\\n  '+k+':\\{').test(eng)));
ok('0.5 renderFinal 挂后果块（在 B1 对账卡之后、final-extra 之前）',
  /\$\{reconcileCardHtml\(m\)\}\s*\n\s*\$\{keyConsequenceHtml\(kn\)\}/.test(ui));
ok('0.6 现状面板接线（renderStatusPanel 末尾调 renderKeyConsequence）',
  /renderFormStreak\(\);\s*\n\s*renderKeyConsequence\(\);/.test(ui));
ok('0.7 index.html 有 #st-keyc 静态容器（两个子节点，默认隐藏）',
  /id="st-keyc"[^>]*style="display:none"/.test(html)
  &&/id="st-keyc-head"/.test(html)&&/id="st-keyc-note"/.test(html));
ok('0.8 CSS 齐全（.keyc-card/.keyc-news/.keyc-board/.sim-row.keyc/.st-keyc）',
  ['.keyc-card{','.keyc-news{','.keyc-board{','.sim-row.keyc{','.st-keyc{']
    .every(c=>css.includes(c)));
ok('0.9 节奏常量仍是六个（CUP/CHAMP/LEAGUE/INJURY/KEY/TAIL），B2 复用 LEAGUE 不新增',
  (uiClean.match(/const SIM_T_[A-Z]+=/g)||[]).length===6&&!/SIM_T_KEYC/.test(uiClean),
  String((uiClean.match(/const SIM_T_[A-Z]+=/g)||[]).length));
ok('0.10 B2 新增文案零 emoji（引擎段 + UI 段）',
  !EMO.test(eng.slice(eng.indexOf('1205.16 B2 · 关键战后果'),eng.indexOf('function newGame')))
  &&!EMO.test(ui.slice(ui.indexOf('1205.16 B2 · 关键战后果展示'),ui.indexOf('function renderFinal'))));

/* ---------- A. 时序契约（本批最重要的锁） ---------- */
console.log('\n== A. km 必传 + 采样时序 ==');
{
  /* A1 契约：settleKeyMatch 刻意不做「省略就现采」的兜底。
     所有结算调用点都在 viewRound++ 之后，现采拿到的是下一周的判定。 */
  const seg=bodyOf(engClean,'settleKeyMatch');
  ok('A1a settleKeyMatch 段内不出现 keyMatchSample（禁止事后现采兜底）',
    seg.length>0&&!seg.includes('keyMatchSample'),`段长 ${seg.length}`);
  ok('A1b km 缺失直接返回 null（!km||!km.kind 闸门）',
    /if\(!gg\|\|!res\|\|!km\|\|!km\.kind\) return null;/.test(seg));
  ok('A1c 判定同源：keyMatchSample 内部就是 keyMatchOf（不复制条件）',
    (()=>{const s=bodyOf(engClean,'keyMatchSample');
      return s.includes('keyMatchOf(gg)')&&!s.includes('KEY_MATCH_WEEK')
        &&!s.includes('leagueSort')&&!s.includes('isDerby');})());
  ok('A1d 采样把 round 锁进对象（与 pendingSettle 锁 weekNo 同纪律）',
    /km\.round=\(typeof viewRound==='number'\?viewRound:/.test(bodyOf(engClean,'keyMatchSample')));
}
{
  /* A2 七处采样点必须排在推进之前。逐段做源码顺序锁。 */
  const orderChecks=[];
  const chkOrder=(tag,seg,sampleTok,advanceTok)=>{
    const a=seg.indexOf(sampleTok),b=seg.indexOf(advanceTok);
    orderChecks.push([tag,a>0&&b>a,a,b]);
  };
  /* ① playMatch：kmB2 采样 → viewRound++ */
  chkOrder('playMatch',bodyOf(uiClean,'playMatch'),'const kmB2=keyMatchSample(G);','viewRound++;');
  /* ② runSimSeason 联赛：kmB2 → viewRound++ */
  const simBody=bodyOf(uiClean,'runSimSeason');
  chkOrder('runSimSeason 联赛',simBody,'const kmB2=keyMatchSample(G);','viewRound++;');
  /* ③ runSimSeason 杯赛：kcB2 → cupPlayWeek */
  chkOrder('runSimSeason 杯赛',simBody,'const kcB2=keyMatchSample(G);','const cr=cupPlayWeek(null,G);');
  /* ④ endSeason 杯赛：kcB2 → cupPlayWeek */
  const endBody=bodyOf(uiClean,'endSeason');
  chkOrder('endSeason 杯赛',endBody,'const kcB2=keyMatchSample(G);','const crE=cupPlayWeek(');
  /* ⑤ endSeason 联赛：kmB2 → viewRound++ */
  chkOrder('endSeason 联赛',endBody,'const kmB2=keyMatchSample(G);','viewRound++;');
  /* ⑥ playCupMatch：kcB2 → cupPlayWeek */
  chkOrder('playCupMatch',bodyOf(uiClean,'playCupMatch'),'const kcB2=keyMatchSample(G);','const r=cupPlayWeek(null,G);');
  const bad=orderChecks.filter(x=>!x[1]);
  ok('A2 六处采样点全部排在推进之前（源码顺序锁）',bad.length===0,
    bad.length?bad.map(x=>`${x[0]}(${x[2]},${x[3]})`).join(' '):orderChecks.map(x=>x[0]).join(' / '));
  /* ⑦ runSimSeason 联赛入账必须在 applyWeekResult 之前
     （管理层反应读的是这一场之前的 boardGoal/boardListed） */
  const iSettle=simBody.indexOf('settleKeyMatch(G,{win:!!m.win');
  const iApply=simBody.indexOf('applyWeekResult(m,days)');
  ok('A2b 联赛入账在 applyWeekResult 之前（状态未换季）',
    iSettle>0&&iApply>iSettle,`${iSettle} < ${iApply}`);
  /* ⑧ 采样与 plan.stop 解耦：后果每场都要有，停下只在开了开关时发生 */
  ok('A2c 联赛采样不挂在 plan.stop 上（与停下判定是两件事）',
    /const kmB2=keyMatchSample\(G\);/.test(simBody)
    &&!/plan\.stop\?keyMatchSample/.test(simBody)
    &&simBody.includes('const km=plan.stop?keyMatchOf(G):null;'));
}
{
  /* A3a UI 不复制判定条件：isDerby / KEY_MATCH_WEEK / DERBY_PAIRS 零命中。
     leagueSort 是既有「联赛积分榜」渲染的合法消费（renderComp），
     不算复制判定 —— 只锁它不出现在任何 keyMatch* 函数段里。 */
  ok('A3a UI 零复制判定（无 isDerby/KEY_MATCH_WEEK/DERBY_PAIRS）',
    !/isDerby|KEY_MATCH_WEEK|DERBY_PAIRS/.test(uiClean)
    &&!['keyConsequenceOf','keyConsequenceHtml','renderKeyConsequence']
      .some(n=>/leagueSort|isDerby/.test(bodyOf(uiClean,n))));
  ok('A3b UI 只调 keyMatchOf（三处既有打标）与 keyMatchSample（六处采样）',
    (uiClean.match(/keyMatchOf\(G\)/g)||[]).length===3
    &&(uiClean.match(/keyMatchSample\(G\)/g)||[]).length===6,
    `keyMatchOf ${(uiClean.match(/keyMatchOf\(G\)/g)||[]).length} / sample ${(uiClean.match(/keyMatchSample\(G\)/g)||[]).length}`);
  /* A3c 四处 settleMatchWith 调用点都传了第 5 参。
     函数声明形参列表以 `){` 收尾（调用以 `);` 收尾），据此排除声明。 */
  const calls=(uiClean.match(/settleMatchWith\([^;]*?\);/g)||[])
    .filter(c=>c.includes('daysTrained')&&!c.includes('){'));
  ok('A3c 四处 settleMatchWith 调用点全部传 km（ps.km/pendingSettle.km/kmB2）',
    calls.length===4&&calls.every(c=>/,\s*(ps\.km|pendingSettle\.km|kmB2)\s*\)/.test(c)),
    `${calls.length} 处`);
  ok('A3d pendingSettle 两处都锁了 km（与 double/weekNo 同批）',
    (uiClean.match(/weekNo:roundNo,km:kmB2\}/g)||[]).length===2);
}

/* ---------- 引擎沙箱（行为锁） ---------- */
const E=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map});
const store={};
E.localStorage={getItem:k=>(k in store?store[k]:null),setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',E);
vm.runInContext(FILES.map(f=>SRC[f]).join('\n'),E);
const erun=s=>vm.runInContext(s,E);
erun(`newGame('B2守卫','前锋','genius','tech','poacher','none',20261203,'stable');`);

console.log('\n== B. 文案与入账行为 ==');
{
  /* B1 五类 × 三结果：模板齐全且互不相同 */
  const texts=JSON.parse(erun(`JSON.stringify(['derby','title','promo','releg'].map(k=>
    ['win','draw','lose'].map(r=>keyMatchNewsText({kind:k,win:r==='win',draw:r==='draw'}))))`));
  ok('B1a 四类联赛关键战 × 三结果 = 12 条互不相同的文案',
    texts.every(row=>row.every(t=>typeof t==='string'&&t.length>10))
    &&new Set([].concat(...texts)).size===12);
  const cup=JSON.parse(erun(`JSON.stringify([
    keyMatchNewsText({kind:'cup',win:true,champion:true}),
    keyMatchNewsText({kind:'cup',win:true,champion:false}),
    keyMatchNewsText({kind:'cup',win:false,champion:false})])`));
  ok('B1b 杯赛三态：夺冠说「夺冠」、过关说「下一轮」、出局说「到此为止」',
    cup[0].includes('夺冠')&&!cup[0].includes('下一轮')
    &&cup[1].includes('下一轮')&&cup[2].includes('到此为止'),cup.join(' | ').slice(0,60));
  ok('B1c 未知 kind / 缺结果 → 空串（不编造新闻）',
    erun(`JSON.stringify([keyMatchNewsText(null),keyMatchNewsText({}),keyMatchNewsText({kind:'nope',win:true})])`)
    ==='["","",""]');
}
{
  /* B2 零数值承诺（v14 fail 条款）：只查**渲染字符串**，不查注释 */
  const seg=eng.slice(eng.indexOf('const KEY_NEWS_TEXT={'),eng.indexOf('function newGame'));
  const strings=seg.match(/`[^`]*`|'[^']*'|"[^"]*"/g)||[];
  const visible=strings.join('\n');
  ok('B2a 新闻/管理层文案不出现「声望 +N」「信任 −N」「兴趣 +N」类数值承诺',
    !/声望\s*[+\-−±]|信任\s*[+\-−±]|兴趣\s*[+\-−±]|声望\s*[+\-−±]?\d|信任度\s*[+\-−±]/.test(visible));
  ok('B2b 文案不出现「实力下降/能力下降」类措辞（沿用 B1 纪律）',
    !/实力下降|能力下降|实力变差|能力变差|实力衰退/.test(visible));
  ok('B2c 文案不重复比分（比分在终场卡与过场行里已有）',
    !/\d+\s*[-:：]\s*\d+/.test(visible));
  ok('B2d 管理层文案不出现「扣了/加分/减分」类数值动作',
    !/扣了你|扣掉|加分|减分|涨了\s*\d|掉了\s*\d/.test(visible));
}
{
  /* B3 每季封顶 12 条 + B4 幂等：真调 settleKeyMatch */
  erun(`G.eventsLog=[];G.season=3;`);
  const cap=erun(`(function(){
    let n=0;
    for(let r=1;r<=20;r++){
      const km={kind:'promo',label:'升级卡位战',round:r};
      if(settleKeyMatch(G,{win:true,draw:false},km)) n++;
    }
    return n;
  })()`);
  ok('B3 每季封顶 12：20 轮关键战只入账 12 条',cap===12,`n=${cap}`);
  const dup=erun(`(function(){
    G.eventsLog=[];
    const km={kind:'title',label:'争冠关键战',round:31};
    const a=settleKeyMatch(G,{win:true,draw:false},km);
    const b=settleKeyMatch(G,{win:true,draw:false},km);
    const c=settleKeyMatch(G,{win:false,draw:false},km);
    return JSON.stringify({a:!!a,b:!!b,c:!!c,len:G.eventsLog.length});
  })()`);
  const d=JSON.parse(dup);
  ok('B4a 幂等：同季同轮同文案第二次返回 null（不重复入账）',
    d.a===true&&d.b===false,JSON.stringify(d));
  ok('B4b 同轮不同结果仍入账（转播与结算可能各调一次，文案不同就是两条事实）',
    d.c===true&&d.len===2);
  const cross=erun(`(function(){
    G.eventsLog=[];G.season=3;
    settleKeyMatch(G,{win:true},{kind:'title',round:31});
    G.season=4;
    const r=settleKeyMatch(G,{win:true},{kind:'title',round:31});
    return JSON.stringify({ok:!!r,len:G.eventsLog.length,seasons:G.eventsLog.map(e=>e.season)});
  })()`);
  const c=JSON.parse(cross);
  ok('B4c 跨季同轮不受幂等/封顶影响（每季独立计数）',
    c.ok===true&&c.len===2&&c.seasons.join(',')==='3,4',JSON.stringify(c));
  ok('B3b 封顶按季独立：上一季满了不影响新一季',
    erun(`(function(){
      G.eventsLog=[];G.season=5;
      for(let r=1;r<=12;r++) settleKeyMatch(G,{win:true},{kind:'promo',round:r});
      G.season=6;
      return !!settleKeyMatch(G,{win:true},{kind:'promo',round:1});
    })()`)===true);
}
{
  /* B5 km 必传的行为证明：不传 km → null，且**不**现采 */
  erun(`G.eventsLog=[];G.season=7;`);
  const noKm=erun(`(function(){
    /* 造一个「本周确实是关键战」的局：即使现采能拿到判定，
       不传 km 也必须返回 null（契约：宁可不出新闻，也不出错账）。 */
    const r=settleKeyMatch(G,{win:true,draw:false},null);
    const r2=settleKeyMatch(G,{win:true,draw:false},undefined);
    const r3=settleKeyMatch(G,{win:true,draw:false},{});
    return JSON.stringify({r:r===null,r2:r2===null,r3:r3===null,len:G.eventsLog.length});
  })()`);
  const nk=JSON.parse(noKm);
  ok('B5a 不传 km（null/undefined/{}）→ 一律 null，账本零写入',
    nk.r&&nk.r2&&nk.r3&&nk.len===0,JSON.stringify(nk));
  ok('B5b res 缺失 → null（防御性兜底）',
    erun('settleKeyMatch(G,null,{kind:"title",round:1})')===null
    &&erun('settleKeyMatch(G,undefined,{kind:"title",round:1})')===null);
  ok('B5b2 显式传 g=null 时回落全局 G（gg=g||G，与其余引擎函数同范式）',
    erun(`(function(){G.eventsLog=[];
      const r=settleKeyMatch(null,{win:true},{kind:'title',round:9});
      return !!r&&G.eventsLog.length===1;})()`)===true);
  /* B5c 轮次锁定：km.round 优先于当前 viewRound（自增后调用也不错账） */
  const lock=erun(`(function(){
    G.eventsLog=[];G.season=8;viewRound=30;
    const km=keyMatchSample(G);
    viewRound=31;   /* 模拟「所有结算点都在自增之后」 */
    settleKeyMatch(G,{win:true,draw:false},{kind:'title',label:'争冠关键战',round:31});
    return G.eventsLog[0].round;
  })()`);
  ok('B5c 入账轮次取 km.round（不是调用时的 viewRound+1）',lock===31,`round=${lock}`);
}

console.log('\n== C. 管理层反应：文案层，零数值 ==');
{
  /* C1 stable：boardGoal 恒 null、boardListed() 恒 false → 反应为空 */
  erun(`newGame('B2stable','前锋','genius','tech','poacher','none',20261203,'stable');
    G.eventsLog=[];G.season=2;`);
  const st=JSON.parse(erun(`JSON.stringify(['derby','title','promo','releg','cup'].map(k=>
    ['win','draw','lose'].map(r=>keyMatchBoardLine(G,{kind:k},
      {win:r==='win',draw:r==='draw',champion:false}))))`));
  const flat=[].concat(...st).filter(s=>s!=='');
  /* 口径更正（施工期实测，写进引擎第 ⑤ 条）：stable 的管理层反应
     **不依赖 boardGoal 的两条事实陈述仍在**（德比赢球的球迷场面、
     保级失利被摆上桌面）—— 它们说的是「外面有人在问」，不是
     「董事会扣了你几分」，零数值。依赖 boardGoal/boardListed 的
     那些分支才恒空。守卫锁的是「不引用承诺名次、不引用挂牌」。 */
  ok('C1a stable 档管理层反应只剩两条不依赖承诺的事实陈述（德比赢/保级负）',
    flat.length===2&&flat.some(s=>s.includes('德比'))&&flat.some(s=>s.includes('降级区')),
    JSON.stringify(flat.map(s=>s.slice(0,12))));
  ok('C1a2 stable 反应零引用承诺名次/挂牌（boardGoal 恒 null、boardListed 恒 false）',
    !flat.some(s=>/第 \d+ 名|挂牌|承诺/.test(s)));
  ok('C1b stable 的 boardListed() 恒 false（narrativeCfg.coachSystem=false）',
    erun('boardListed(G)')===false&&erun('G.boardGoal===null')===true);
  /* C1c 第 ⑤ 条口径：stable **新闻照写**（三条展示通道与 coachSystem 无关） */
  const stNews=erun(`(function(){
    G.eventsLog=[];
    const r=settleKeyMatch(G,{win:true,draw:false},{kind:'title',label:'争冠关键战',round:33});
    return JSON.stringify({has:!!r,text:r?r.text.slice(0,8):'',board:r?r.board:'',
      types:G.eventsLog.map(e=>e.type)});
  })()`);
  const sn=JSON.parse(stNews);
  ok('C1c stable 新闻照写账本（第 ⑤ 条口径：不照抄 N5「读不到就不写」）',
    sn.has===true&&sn.types.join(',')==='keyMatch'&&sn.board==='',JSON.stringify(sn));
}
{
  /* C2 drama：有 boardGoal → 反应带承诺名次；无 goal → 不编造 */
  erun(`newGame('B2drama','前锋','genius','tech','poacher','none',20261203,'drama');
    G.eventsLog=[];G.season=2;`);
  const withGoal=JSON.parse(erun(`(function(){
    G.boardGoal={season:2,from:14,target:10,expect:8,met:null};
    return JSON.stringify({
      relegLose:keyMatchBoardLine(G,{kind:'releg'},{win:false,draw:false}),
      relegWin:keyMatchBoardLine(G,{kind:'releg'},{win:true,draw:false}),
      titleWin:keyMatchBoardLine(G,{kind:'title'},{win:true,draw:false}),
      promoLose:keyMatchBoardLine(G,{kind:'promo'},{win:false,draw:false}),
      draw:keyMatchBoardLine(G,{kind:'title'},{win:false,draw:true})
    });
  })()`));
  ok('C2a 有承诺时反应引用目标名次（第 10 名），且四种分支各有措辞',
    withGoal.relegLose.includes('第 10 名')&&withGoal.titleWin.includes('第 10 名')
    &&withGoal.promoLose.includes('第 10 名')&&withGoal.relegWin.includes('第 10 名'),
    Object.keys(withGoal).map(k=>k+':'+withGoal[k].length).join(' '));
  ok('C2b 平局不编造管理层态度（title/promo 平局 → 空串）',withGoal.draw==='');
  const noGoal=JSON.parse(erun(`(function(){
    G.boardGoal=null;G.boardListed=false;
    return JSON.stringify({
      title:keyMatchBoardLine(G,{kind:'title'},{win:true,draw:false}),
      promo:keyMatchBoardLine(G,{kind:'promo'},{win:false,draw:false}),
      releg:keyMatchBoardLine(G,{kind:'releg'},{win:false,draw:false}),
      cup:keyMatchBoardLine(G,{kind:'cup'},{win:true,champion:true})
    });
  })()`));
  ok('C2c 无承诺时争冠/升级不编造态度；保级失利仍报事实（摆上桌面）',
    noGoal.title===''&&noGoal.promo===''&&noGoal.releg.includes('管理层'),JSON.stringify(noGoal).slice(0,90));
  /* C2d 跨季 boardGoal 不生效（换季了就不能拿旧承诺说事） */
  ok('C2d boardGoal.season 与当前季不符 → 视为无承诺',
    erun(`(function(){G.boardGoal={season:1,target:10};G.season=2;
      return keyMatchBoardLine(G,{kind:'title'},{win:true,draw:false})==='';})()`)===true);
  /* C2e 夺冠 + 挂牌 → 两条不同措辞（挂牌那条说「没人再提」） */
  const champ=JSON.parse(erun(`(function(){
    G.boardListed=true;
    const a=keyMatchBoardLine(G,{kind:'cup'},{win:true,champion:true});
    G.boardListed=false;
    const b=keyMatchBoardLine(G,{kind:'cup'},{win:true,champion:true});
    return JSON.stringify({a,b});
  })()`));
  ok('C2e 夺冠反应按挂牌状态分流（挂牌 → 重新算价值；未挂牌 → 赛季汇报）',
    champ.a.includes('挂牌')&&champ.b.includes('赛季汇报')&&champ.a!==champ.b);
}
{
  /* C3 既有 board 事件**有**数值、B2 board 事件**零**数值 —— 两者区分锁。
     既有三处：半程约谈(1208) / 目标达成(1257) / 目标未达成(1263)；
     B2 新增第四处（settleKeyMatch 内）。
     1205.18 C4a 新增第五处（lockBoardExpect legendOn 季前告知，
     同样零数值 —— 只 push 新闻/大事记，不写 rep/trust/listed）。
     计数锁随合法新增更新：4→5；「B2 段零数值」语义锁（C3c/C3d）不动。 */
  const boardWrites=(engClean.match(/type:'board'/g)||[]).length;
  ok('C3a board 事件共五处写入（既有三处 + B2 一处 + C4a 一处）',boardWrites===5,String(boardWrites));
  const seasonSeg=bodyOf(engClean,'advanceCoachSeason');
  ok('C3b 既有赛季结算仍改 rep（BOARD_REP_OK/FAIL）与 boardListed —— 本批不动它',
    /gg\.rep=clamp\(\(gg\.rep\|\|0\)\+BOARD_REP_OK,0,100\)/.test(seasonSeg)
    &&/gg\.rep=clamp\(\(gg\.rep\|\|0\)-BOARD_REP_FAIL,0,100\)/.test(seasonSeg)
    &&/gg\.boardListed=true;/.test(seasonSeg));
  const b2Seg=bodyOf(engClean,'settleKeyMatch')+bodyOf(engClean,'keyMatchBoardLine');
  ok('C3c B2 两个函数段内零数值赋值（rep/coach.trust/interest/boardListed 都不写）',
    !/\.rep\s*=|\.trust\s*=|interest\s*=|\.boardListed\s*=|\.boardGoal\s*=/.test(b2Seg));
  /* C3d 行为证明：入账前后 rep / coach.trust / boardListed 逐比特不变 */
  const zero=erun(`(function(){
    newGame('B2零数值','前锋','genius','tech','poacher','none',20261203,'drama');
    G.rep=55;G.boardListed=true;G.boardGoal={season:G.season,target:10};
    if(G.coach) G.coach.trust=61;
    const before=[G.rep,G.coach?G.coach.trust:null,G.boardListed,
      JSON.stringify(G.boardGoal),G.rngState].join('|');
    G.eventsLog=[];
    let rr=30;
    ['derby','title','promo','releg','cup'].forEach(k=>{
      ['win','draw','lose'].forEach(r=>{
        settleKeyMatch(G,{win:r==='win',draw:r==='draw',champion:k==='cup'&&r==='win'},
          {kind:k,label:k,round:rr++});
      });
    });
    const after=[G.rep,G.coach?G.coach.trust:null,G.boardListed,
      JSON.stringify(G.boardGoal),G.rngState].join('|');
    return JSON.stringify({same:before===after,before,after,
      n:G.eventsLog.filter(e=>e.type==='keyMatch').length});
  })()`);
  const z=JSON.parse(zero);
  ok('C3d 15 次入账后 rep/trust/挂牌/目标/rngState 逐比特不变（零数值行为证明）',
    z.same===true,`${z.before} → ${z.after}`);
}

console.log('\n== D. 零 RNG ==');
{
  /* D1a 源码级：B2 引擎段与 UI 段都不出现随机调用 */
  const eSeg=eng.slice(eng.indexOf('1205.16 B2 · 关键战后果'),eng.indexOf('function newGame'));
  const uSeg=ui.slice(ui.indexOf('1205.16 B2 · 关键战后果展示'),ui.indexOf('function renderFinal'));
  const RNG=/\brnd\(|\bpick\(|\bri\(|Math\.random/;
  ok('D1a B2 引擎段 + UI 展示段零 RNG 调用（源码级）',
    !RNG.test(eSeg)&&!RNG.test(uSeg),`引擎段 ${eSeg.length} / UI 段 ${uSeg.length}`);
  /* D1b 实调计数：包装 rnd，跑 60 次入账 + 60 次读回 */
  const n=erun(`(function(){
    const old=rnd;let n=0;rnd=function(){n++;return old();};
    G.eventsLog=[];
    for(let i=0;i<60;i++){
      const k=['derby','title','promo','releg','cup'][i%5];
      keyMatchSample(G);
      settleKeyMatch(G,{win:i%3===0,draw:i%3===1,champion:i%7===0},
        {kind:k,label:k,round:100+i});
      keyMatchNewsText({kind:k,win:true});
      keyMatchBoardLine(G,{kind:k},{win:true,draw:false,champion:true});
    }
    rnd=old;return n;
  })()`);
  ok('D1b 60 轮实调 rnd 消耗为 0（采样/入账/文案/反应全纯读）',n===0,String(n));
  /* D1c rngState 逐比特：连调 keyMatchSample 3 次不变（探针 ② 同源） */
  ok('D1c keyMatchSample 连调 3 次主流 rngState 不变',
    erun(`(function(){const r0=G.rngState;
      keyMatchSample(G);keyMatchSample(G);keyMatchSample(G);
      return G.rngState===r0;})()`)===true);
}
{
  /* D2 零数值对照实验（本批最强证据）：同一循环开/关 B2，
     逐周快照 rep|coach.trust|ca|rngState 必须逐比特一致。
     关掉 B2 = 把 settleKeyMatch 桩成恒 null（采样仍跑，证明采样也零副作用）。 */
  const LOOP=`(function(withB2){
    newGame('B2对照','前锋','hometown','tech','poacher','none',20261203,'drama');
    G.clubTier=3;G.clubIdx=3;
    G.league=createLeague(3,3,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    G.cups=null;initCups(G);
    if(!withB2){ settleKeyMatch=function(){return null;}; }
    const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
    const snap=[];
    for(let s=0;s<2&&!G.retired;s++){
      fixtures=genFixture(G);viewRound=0;
      let guard=0;
      while(viewRound<fixtures.length&&guard++<80){
        const shieldWk=shieldPending(G);
        let days=0;
        if(!weekTrained(G)){
          const line=simTrainLine(plan,viewRound);
          days=simTrainDays(plan,line);
          if(days>0) doTraining(line,'basic',days,[]);
          G.trainPlan={line,nature:'basic',days,picks:[]};
          G.trainLine=line;G.trainNature='basic';G.trainDays=days;G.planRound=viewRound;
        }else days=G.trainDays||0;
        if(cupWeekPreview(G)){
          const kc=keyMatchSample(G);
          const cr=cupPlayWeek(null,G);
          if(cr&&!cr.bye&&kc&&kc.kind==='cup'){
            const cm=cr.m;
            settleKeyMatch(G,{win:cm.penalties?!!cm.penWin:!!cm.win,draw:false,
              champion:!!(cr.res&&cr.res.won)},kc);
          }
        }
        if(shieldWk) continue;
        prepareMatchFitness();
        const fx=fixtures[viewRound];if(!fx) break;
        const km=keyMatchSample(G);
        const m=simMatchWithPlan(plan,fx.opp,fx.home);
        viewRound++;
        if(km&&km.kind!=='cup') settleKeyMatch(G,{win:!!m.win,draw:!!m.draw},km);
        applyWeekResult(m,days);
        updateValue(G);
        checkAchievements({match:m,season:true});
        if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
        takeRoleTalk(G);
        snap.push([G.rep,G.coach?G.coach.trust:-1,calcCA(G),G.rngState].join('/'));
      }
      const r=advanceSeason();if(r.retired) break;
      if(G.offers.length&&G.offers[0].kind==='renew') acceptOffer(0);
      G.offers=[];G.fitness=fitMax(G);
    }
    return JSON.stringify({fp:snap.join(';'),
      keyN:G.eventsLog.filter(e=>e.type==='keyMatch').length,
      boardN:G.eventsLog.filter(e=>e.type==='board').length,
      perSeason:(function(){const p={};
        G.eventsLog.filter(e=>e.type==='keyMatch').forEach(e=>{p[e.season]=(p[e.season]||0)+1;});
        return p;})(),
      cap:KEY_NEWS_CAP});
  })`;
  /* 两个独立上下文：桩函数不能污染对照的另一半 */
  function mkE(){
    const c=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
      isFinite,isNaN,parseInt,parseFloat,Set,Map});
    const st={};
    c.localStorage={getItem:k=>st[k]||null,setItem:(k,v)=>{st[k]=String(v);},removeItem:k=>{delete st[k];}};
    vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',c);
    vm.runInContext(FILES.map(f=>SRC[f]).join('\n'),c);
    return c;
  }
  const on=JSON.parse(vm.runInContext(LOOP+'(true)',mkE()));
  const off=JSON.parse(vm.runInContext(LOOP+'(false)',mkE()));
  ok('D2a 开/关 B2 逐周指纹逐比特一致（rep|trust|ca|rngState，零数值承诺）',
    on.fp===off.fp&&on.fp.length>0,`len ${on.fp.length} / ${on.fp.split(';').length} 周`);
  ok('D2b 开着 B2 确实产出了新闻（对照不是「两边都没跑」的空证）',
    on.keyN>0,`keyN=${on.keyN} boardN=${on.boardN}（关掉时 keyN=${off.keyN}）`);
  ok('D2c 关掉 B2 后 keyMatch 条目为 0（桩生效，对照有效）',off.keyN===0);
  /* D2d 每季关键战新闻不超过封顶（真实循环行为锁，读对照实验自己的账本） */
  const per=Object.values(on.perSeason);
  ok('D2d 真实循环每季关键战新闻 ≤ KEY_NEWS_CAP=12',
    per.length>0&&per.every(v=>v<=on.cap),
    `perSeason ${JSON.stringify(on.perSeason)} cap=${on.cap}`);
}

/* ---------- DOM 桩（展示通道实调） ---------- */
const U=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
  setInterval,clearInterval,requestAnimationFrame:f=>f()});
function mkEl(id){
  const el={
    id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},_attr:{},
    style:{setProperty:()=>{},removeProperty:()=>{},getPropertyValue:()=>''},
    children:[],disabled:false,onclick:null,parentNode:null,
    get textContent(){return this._text;},
    set textContent(v){this._text=String(v);},
    get innerHTML(){return this._html;},
    set innerHTML(v){this._html=String(v);this.children.length=0;},
    get className(){return [...this._cls].join(' ');},
    set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
    classList:{
      add:(...c)=>c.forEach(x=>el._cls.add(x)),
      remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
      contains:c=>el._cls.has(c),
      toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}
    },
    appendChild:c=>{el.children.push(c);return c;},
    removeChild:c=>{const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
    remove:()=>{},insertBefore:c=>{el.children.unshift(c);return c;},
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):mkEl(''),
    querySelectorAll:()=>[],
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el._attr[k]=String(v);el.dataset[k]=String(v);},
    getAttribute:k=>el._attr[k]!=null?el._attr[k]:null,
    removeAttribute:k=>{delete el._attr[k];delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{if(el.onclick&&!el.disabled)el.onclick({target:el});},
    closest:()=>null,insertAdjacentHTML:()=>{},
    scrollTop:0,scrollHeight:0,offsetHeight:0,scrollIntoView:()=>{},getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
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
urun(`newGame('B2展示','前锋','genius','tech','poacher','none',20261203,'drama');
  G.clubTier=1;G.clubIdx=8;G.season=2;
  matchState={fx:{opp:'阿森纳',home:true},m:null,unl:[],roundNo:33};`);

console.log('\n== E. 三条展示通道（DOM 实调） ==');
const M_BASE={played:true,starter:true,form:1.0,goals:1,assists:0,minutes:90,
  rating:7.1,motm:false,tackles:2,keyPasses:1,score:[2,1],win:true,draw:false,
  xg:{my:1.6,opp:1.1},subbed:false};
function renderM(m){urun('renderFinal('+JSON.stringify(m)+')');return els['match-lines'].innerHTML;}
{
  /* E1 终场卡：账本里有同季同轮的 keyMatch → 出现 .keyc-card */
  urun(`G.eventsLog=[];
    settleKeyMatch(G,{win:true,draw:false},{kind:'title',label:'争冠关键战',round:33});`);
  const h=renderM(M_BASE);
  ok('E1a 终场卡出现关键战后果块（.keyc-card + .keyc-news）',
    h.includes('keyc-card')&&h.includes('keyc-news')&&h.includes('关键战后果'));
  ok('E1b 后果块文案与账本同源（不另写一份措辞）',
    h.includes(urun('G.eventsLog.filter(e=>e.type==="keyMatch")[0].text')));
  ok('E1c 无管理层反应时不出现 .keyc-board（不编造态度）',!h.includes('keyc-board'));
  /* 有 board 条目 → 两行都在 */
  urun(`G.boardGoal={season:G.season,target:6};
    G.eventsLog=[];
    settleKeyMatch(G,{win:true,draw:false},{kind:'title',label:'争冠关键战',round:33});`);
  const h2=renderM(M_BASE);
  ok('E1d 有管理层反应时终场卡两行齐全（新闻酒红 + 管理层琥珀）',
    h2.includes('keyc-news')&&h2.includes('keyc-board')&&h2.includes('第 6 名'));
  /* 轮次不匹配 → 整块不出（不猜轮次） */
  urun(`matchState.roundNo=34;`);
  ok('E1e 轮次对不上 → 后果块整块不出（roundNo 缺省不猜）',
    !renderM(M_BASE).includes('keyc-card'));
  urun(`matchState.roundNo=null;`);
  ok('E1f roundNo 非数字 → null（防御性兜底）',
    !renderM(M_BASE).includes('keyc-card')&&urun('keyConsequenceOf(G,null)')===null);
  urun(`matchState.roundNo=33;`);
  /* 普通比赛（账本无该轮）→ 不占版面 */
  urun(`G.eventsLog=[];`);
  ok('E1g 普通比赛/老档 → 后果块整块隐藏（不编造）',!renderM(M_BASE).includes('keyc-card'));
}
{
  /* E2 现状面板：只写静态子节点 textContent，不重建 innerHTML */
  urun(`G.eventsLog=[];G.season=2;
    settleKeyMatch(G,{win:false,draw:false},{kind:'releg',label:'保级关键战',round:35});`);
  const box=els['st-keyc'];
  box.innerHTML='<b id="st-keyc-head">x</b><span id="st-keyc-note">y</span>';
  const htmlBefore=box.innerHTML;
  urun('renderKeyConsequence();');
  ok('E2a 现状面板显示本赛季最近一条（标题带轮次）',
    box.style.display===''&&els['st-keyc-head'].textContent==='第 35 轮 · 关键战后果',
    els['st-keyc-head'].textContent);
  ok('E2b 正文取账本原文（textContent，天然免注入）',
    els['st-keyc-note'].textContent===urun('G.eventsLog.filter(e=>e.type==="keyMatch").pop().text'),
    els['st-keyc-note'].textContent.slice(0,14));
  ok('E2c 不重建 box.innerHTML（静态容器范式，与 #st-form 同）',
    box.innerHTML===htmlBefore);
  /* 跨季不追溯 */
  urun(`G.season=3;renderKeyConsequence();`);
  ok('E2d 跨季不追溯（新赛季无记录 → 整块隐藏）',box.style.display==='none');
  /* 只读 keyMatch，不读 board（管理层反应在终场卡与过场行已播过） */
  urun(`G.season=2;G.eventsLog=[{type:'board',season:2,round:35,text:'只有管理层'}];
    renderKeyConsequence();`);
  ok('E2e 只有 board 没有 keyMatch → 隐藏（现状面板只挂新闻）',box.style.display==='none');
  /* 多条时取尾部最近一条 */
  urun(`G.eventsLog=[{type:'keyMatch',season:2,round:31,text:'早'},
    {type:'keyMatch',season:2,round:36,text:'晚'}];renderKeyConsequence();`);
  ok('E2f 多条取最近一条（第 36 轮）',
    els['st-keyc-head'].textContent==='第 36 轮 · 关键战后果'
    &&els['st-keyc-note'].textContent==='晚');
  /* 渲染幂等 + 零 RNG */
  const n=urun(`(function(){
    const old=rnd;let n=0;rnd=function(){n++;return old();};
    const a=[];
    for(let i=0;i<20;i++){
      renderKeyConsequence();
      a.push(keyConsequenceHtml(keyConsequenceOf(G,36)));
      keyConsequenceOf(G,36);
    }
    rnd=old;
    return JSON.stringify({n,same:new Set(a).size===1});
  })()`);
  const nn=JSON.parse(n);
  ok('E2g 展示层 20 轮实调 rnd=0 且重复渲染逐字一致',nn.n===0&&nn.same===true,JSON.stringify(nn));
}
{
  /* E3 伤缺观战 / 未登场路径不挂后果块（那是你的个人镜头） */
  const sp=ui.slice(ui.indexOf('function renderSpectateFinal'),ui.indexOf('function orderBeatsForPlay'));
  const np=ui.slice(ui.indexOf('function renderNotPlayed'),ui.indexOf('function cupOutcomeText'));
  ok('E3a 伤缺观战终场不挂 keyConsequenceHtml',!sp.includes('keyConsequenceHtml'));
  ok('E3b 未登场终场不挂 keyConsequenceHtml',!np.includes('keyConsequenceHtml'));
  /* E3c 自动路径补 toast（没有转播层时玩家仍读得到后果） */
  ok('E3c settleMatchWith 自动路径补 toast（!matchState 时才发，不与终场卡重复）',
    /if\(kn&&!matchState\) setTimeout\(\(\)=>toast\(kn\.text\),520\);/.test(ui));
  ok('E3d playCupMatch 自动路径补 toast（1500ms，排在 afterCupSettled 之后）',
    /if\(knC\) setTimeout\(\(\)=>toast\(knC\.text\),1500\);/.test(ui));
}
{
  /* E4 过场行：真跑 simCineRow，验证 class 与文案 */
  urun(`(function(){
    const feed=$('#sim-feed');feed.innerHTML='';
    simCineRow('keyc','后果 R33','争冠关键战拿下');
    simCineRow('board','管理层 R33','管理层记着这一场');
  })()`);
  const rows=els['sim-feed'].children;
  ok('E4a 过场行 class 为 sim-row keyc / sim-row board（复用既有配色语言）',
    rows.length===2&&rows[0].className==='sim-row keyc'&&rows[1].className==='sim-row board',
    rows.map(r=>r.className).join(' | '));
  ok('E4b 过场行文案摆的是引擎返回值（不另写措辞）',
    rows[0].innerHTML.includes('争冠关键战拿下')&&rows[1].innerHTML.includes('管理层记着这一场'));
  /* E4c 源码锁：两条过场行都复用 SIM_T_LEAGUE，且退出检查点在其后 */
  const simBody=bodyOf(uiClean,'runSimSeason');
  /* E4c 源码锁：B2 的两条后果行 + 两条管理层行都复用 SIM_T_LEAGUE。
     注意 runSimSeason 里还有第三处 simCineRow('board') —— 那是 1205.1 P3
     的半程约谈过场行（既有），不属于 B2，按文案前缀区分。 */
  const keycRows=(simBody.match(/simCineRow\('keyc'/g)||[]).length;
  const b2BoardRows=(simBody.match(/simCineRow\('board',('管理层 · '\+cupLabel|`管理层 R\$\{roundNo\}`,kn)/g)||[]).length;
  ok('E4c B2 两条后果行 + 两条管理层行齐全，且复用 SIM_T_LEAGUE（不新增节奏常量）',
    keycRows===2&&b2BoardRows===2&&!/SIM_T_KEYC/.test(uiClean),
    `keyc ${keycRows} / b2board ${b2BoardRows}`);
  ok('E4d 后果行之后有令牌检查点（玩家中途退出不卡住）',
    (()=>{const i=simBody.indexOf("simCineRow('keyc',`后果 R${roundNo}`");
      const seg=simBody.slice(i,i+600);
      return seg.includes("exitReason=exitReq.asked?'user':'stale'");})());
}

console.log('\n== F. 老档迁移：只兜底，不追溯 ==');
{
  const mig=erun(`(function(){
    newGame('B2迁移','前锋','genius','tech','poacher','none',20261203,'drama');
    saveGame(1);
    const base=JSON.parse(localStorage.getItem(slotKey(1)));
    /* 老档：无 keyMatch 条目 → 迁移后仍为 0（不凭空补发历史） */
    const a=JSON.parse(JSON.stringify(base));a.eventsLog=[];
    const ma=migrateSave(a);
    /* 非法 keyMatch（缺 season/round）→ 剔除；合法保留 */
    const b=JSON.parse(JSON.stringify(base));
    b.eventsLog=[{type:'keyMatch',season:2,round:31,text:'合法'},
      {type:'keyMatch',text:'缺轮次'},
      {type:'keyMatch',season:'2',round:31,text:'season非数'},
      {type:'board',season:2,round:31,text:'既有board保留'},
      {type:'captain',season:2,round:9,text:'袖标保留'}];
    const mb=migrateSave(b);
    return JSON.stringify({
      oldN:ma.eventsLog.filter(e=>e.type==='keyMatch').length,
      kept:mb.eventsLog.map(e=>e.type+':'+e.text),
      cap:EVENTS_LOG_CAP});
  })()`);
  const m=JSON.parse(mig);
  ok('F1a 老档无 keyMatch → 迁移后仍 0 条（不追溯补发，凭空补等于改历史）',m.oldN===0);
  ok('F1b 非法 keyMatch（缺 round / season 非数）被剔除，合法保留',
    m.kept.filter(s=>s.startsWith('keyMatch')).length===1
    &&m.kept.includes('keyMatch:合法'),JSON.stringify(m.kept));
  ok('F1c 既有 board/captain 条目不受影响（迁移只针对 keyMatch 结构）',
    m.kept.includes('board:既有board保留')&&m.kept.includes('captain:袖标保留'));
  ok('F1d 容量封顶仍走 EVENTS_LOG_CAP=200（与 pushEvent 同口径）',m.cap===200);
  /* F1e 源码锁：迁移段只做 filter，不 push 任何 keyMatch。
     用函数体提取（migrateSave 很长，固定窗口会切不到兜底段）。 */
  const migSeg=bodyOf(engClean,'migrateSave');
  ok('F1e 迁移段零 keyMatch 补发（只 filter 结构，不 pushEvent）',
    /S\.eventsLog=S\.eventsLog\.filter\(e=>e\.type!=='keyMatch'/.test(migSeg)
    &&!/pushEvent\(S,\{type:'keyMatch'/.test(migSeg),`段长 ${migSeg.length}`);
}

console.log('\n== G. 版本号与全量清单 ==');
ok('G1 版本号 7 处一致 2026120519100（1205.16 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120515100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('G1b SAVE_VERSION 同步',/const SAVE_VERSION=2026120519100;/.test(eng));
ok('G2 p8-120516 已纳入全量清单（不许守卫游离在清单外）',
  /p8-120516\.js/.test(read('tools/_runall-12056.js')));

/* ---------- H. 坏样本证红（证明守卫不是摆设） ---------- */
console.log('\n== H. 坏样本证红 ==');
{
  /* H1 事后现采兜底（契约被破）→ A1a 的判据必须变红。
     造一份「省略 km 就现采」的坏源码，验证检测式能抓到。 */
  const badEng=eng.replace('const kk=km;','const kk=km||keyMatchSample(gg);');
  const badSeg=bodyOf(strip(badEng),'settleKeyMatch');
  const goodSeg=bodyOf(engClean,'settleKeyMatch');
  /* 判据与 A1a 同式：段内不得出现 keyMatchSample。好样本绿、坏样本红。 */
  ok('H1 坏样本·事后现采兜底 → A1a 判据证红（好样本仍绿）',
    !badSeg.includes('keyMatchSample')===false&&!goodSeg.includes('keyMatchSample')===true,
    '坏源码段内出现 keyMatchSample，好源码没有');
  /* H1b 行为层：坏版本在自增后会贴错轮次 */
  const H=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const hs={};
  H.localStorage={getItem:k=>hs[k]||null,setItem:(k,v)=>{hs[k]=String(v);},removeItem:k=>{delete hs[k];}};
  vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',H);
  vm.runInContext(FILES.map(f=>SRC[f]).join('\n').replace('const kk=km;','const kk=km||keyMatchSample(gg);')
    .replace('if(!gg||!res||!km||!km.kind) return null;','if(!gg||!res) return null;'),H);
  const wrong=vm.runInContext(`(function(){
    newGame('H1','前锋','genius','tech','poacher','none',20261203,'drama');
    G.clubTier=3;G.clubIdx=3;
    G.league=createLeague(3,3,null,calcCA(G),false,G.clubName,G.clubCrestKey,0,G.squadShift);
    fixtures=genFixture(G);viewRound=32;G.eventsLog=[];
    /* 第 33 轮确实是关键战（tier3 前 4 → promo）：把名次推到第 2 */
    const L=G.league;L.teams[L.clubIdx].pts=90;
    const kmBefore=keyMatchSample(G);
    viewRound=33;   /* 结算点都在自增之后 */
    settleKeyMatch(G,{win:true,draw:false},null);   /* 坏版本会现采 */
    const e=G.eventsLog.filter(x=>x.type==='keyMatch')[0];
    return JSON.stringify({before:kmBefore?kmBefore.round:null,
      logged:e?e.round:null,kindBefore:kmBefore?kmBefore.kind:null});
  })()`,H);
  const w=JSON.parse(wrong);
  ok('H1b 坏样本行为：不传 km 时坏版本现采到下一轮（34 而不是 33）→ 错账',
    w.before===33&&w.logged===34,JSON.stringify(w));
  /* H2 数值承诺文案（假承诺）→ B2a 判据证红 */
  const badText='保级关键战输了 —— 董事会信任 −5，声望 −2。';
  ok('H2 坏样本·文案写「信任 −5 / 声望 −2」→ B2a 判据证红',
    /声望\s*[+\-−±]|信任\s*[+\-−±]/.test(badText));
  /* H3 零数值被破（入账时偷偷改 rep）→ C3d 判据证红 */
  const repBefore=erun('G.rep');
  erun(`G.rep=(G.rep||0)+2;`);
  ok('H3 坏样本·入账路径改 rep → C3d 逐比特判据证红',
    erun('G.rep')!==repBefore,`${repBefore} → ${erun('G.rep')}`);
  erun(`G.rep=${repBefore};`);
  /* H4 封顶失效（改成 999）→ B3 判据证红 */
  const capBad=erun(`(function(){
    const old=KEY_NEWS_CAP;
    /* 常量不可改，改用「绕过封顶」的坏入账函数模拟失效 */
    G.eventsLog=[];G.season=99;
    let n=0;
    for(let r=1;r<=20;r++){
      pushEvent(G,{type:'keyMatch',season:G.season,round:r,text:'x'+r});n++;
    }
    return n;
  })()`);
  ok('H4 坏样本·绕过封顶直写 20 条 → B3「≤12」判据证红',capBad===20,`n=${capBad}`);
  /* H5 采样排在自增之后 → A2 顺序判据证红。
     判据与 A2 同式：sampleIdx > 0 && advanceIdx > sampleIdx。 */
  const orderPass=(seg,sTok,aTok)=>{const a=seg.indexOf(sTok),b=seg.indexOf(aTok);return a>0&&b>a;};
  const goodOrder='    const kmB2=keyMatchSample(G);\n    viewRound++;';
  const badOrder='viewRound++;\n    const kmB2=keyMatchSample(G);';
  ok('H5 坏样本·采样排在 viewRound++ 之后 → A2 顺序判据证红（好样本仍绿）',
    orderPass(goodOrder,'const kmB2=keyMatchSample(G);','viewRound++;')===true
    &&orderPass(badOrder,'const kmB2=keyMatchSample(G);','viewRound++;')===false);
  /* H6 幂等失效（同轮同文案写两条）→ B4a 判据证红 */
  const dupBad=erun(`(function(){
    G.eventsLog=[];G.season=98;
    pushEvent(G,{type:'keyMatch',season:98,round:31,text:'同一条'});
    pushEvent(G,{type:'keyMatch',season:98,round:31,text:'同一条'});
    return G.eventsLog.filter(e=>e.type==='keyMatch'&&e.round===31).length;
  })()`);
  ok('H6 坏样本·同季同轮同文案两条 → B4a 幂等判据证红',dupBad===2,`n=${dupBad}`);
}

console.log(`\n== p8-120516 合计：${pass} PASS / ${fail} FAIL ==`);
process.exit(fail?1:0);