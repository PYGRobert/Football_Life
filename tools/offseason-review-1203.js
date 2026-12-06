/* ============================================================
   1203.13 休赛期「上赛季回顾」回归
   ------------------------------------------------------------
   玩家原话：
     「在休赛期里面加一个方框，可以回顾上赛季的数据和成绩。」
     「这一块要揣摩玩家心理，玩家如果模拟了赛季，进入休赛期，
       希望在这个里面看到什么内容。」

   据此定的内容顺序（= 模拟赛季玩家的四问）：
     ① 我这季到底踢得怎么样   → 评级 + 一句人话，封面就给，不点开
     ② 我的球队成了什么事     → 冠军/升级/降级，优先于个人数据
     ③ 我变强了吗、这年没白过 → 能力/身价/评分/产量的赛季间变化
     ④ 值不值得再模拟一季     → 结尾接回报价 / 退役
   外加「高光时刻」：他一场比赛都没看过，需要故事锚点而不是流水账。

   本套件锁三件事：
     A. 结构：格子/面板 id 齐全、渲染真的被接线、快照在清空之前
     B. 数据：跑满一季 → history 末条含 motm/零封/高光/成长；第二季 growth 非 null
     C. 呈现：封面与六个分区都真的写进 DOM；防守位置不摆「0 球 0 助」；
        老存档缺字段不报错也不伪造
     D. 配色：新增底色/字色满足 WCAG AA，评级五档与情绪四色互不混淆
   运行：node tools/offseason-review-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const html=read('index.html'), ui=read('js/ui.js'),
      eng=read('js/engine.js'), css=read('assets/style.css');

let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};

/* ============================================================
   A. 结构锁（便宜，先跑，能直接指出回退）
   ============================================================ */
console.log('== A. 结构锁 ==');
{
  const needIds=['os-review','os-review-grade','os-review-head','os-review-line','os-review-sub',
    'ov-review','rv-title','rv-grade','rv-head','rv-note','rv-apps-sub',
    'rv-stats','rv-team','rv-growth','rv-best','rv-career','rv-history','rv-next'];
  needIds.forEach(id=>ok(`HTML 存在 #${id}`, html.includes(`id="${id}"`)));

  /* JS 里引用到的 rv- 与 os-review- 选择器必须都有对应元素（抓拼写错误） */
  const jsIds=[...new Set((ui.match(/\$\('#(rv-[a-z-]+|os-review[a-z-]*)'\)/g)||[])
    .map(s=>s.slice(4,-2)))];
  jsIds.forEach(id=>ok(`JS 选择器 #${id} 有对应元素`, html.includes(`id="${id}"`)));

  /* 新增类必须都有样式（抓「写了 class 但没样式」） */
  const needCss=['.tile.t-review','.rv-cover','.rv-grade','.rv-cover-txt',
    '.rv-hero','.rv-hero-grade','.rv-hero-txt','.rv-g-grid','.rv-g-cell',
    '.rv-g-lab','.rv-g-now','.rv-g-d','.rv-g-d.rv-up','.rv-g-d.rv-down','.rv-g-d.rv-flat',
    '.rv-g-note','.rv-best-card','.rv-best-top','.rv-best-score','.rv-best-opp',
    '.rv-best-rt','.rv-best-comp','.rv-best-deed','.rv-cur','.rv-next',
    '.rv-hi','.rv-lo','.rv-good','.rv-warn','.season-table.rv-table'];
  needCss.forEach(c=>ok(`CSS 定义 ${c}`, css.includes(c)));

  /* 评级五档都要有底色，否则章会全部退化成灰 */
  ['s','a','b','c','d'].forEach(g=>
    ok(`评级章 ${g.toUpperCase()} 档有底色`, css.includes(`.rv-grade.gr-${g}`)));

  ok('renderOffseason 里真的调了封面渲染',
    /function renderOffseason\(\)[\s\S]{0,1200}renderReviewCover\(\);/.test(ui));
  ok('openPanel 有 ov-review 分支', /id==='ov-review'\) renderReview\(\)/.test(ui));
  ok('bindOffseason 绑定了回顾格',
    /const rv=\$\('#os-review'\);[\s\S]{0,120}openPanel\('ov-review'\)/.test(ui));

  /* 快照必须在 seasonStats 清空之前 —— 这是整块功能的地基。
     advanceSeason 末尾会把 seasonStats 重置为全 0，快照晚一步就全是 0。 */
  const iSnap=eng.indexOf('seasonSummary.cleanSheets=');
  const iPush=eng.indexOf('G_.history.push(seasonSummary)');
  const iClear=eng.indexOf('G_.seasonCleanSheets=0; G_.seasonBest=null;');
  ok('回顾快照在 history.push 之前', iSnap>0&&iSnap<iPush, `${iSnap} < ${iPush}`);
  ok('回顾快照在赛季清零之前', iSnap>0&&iClear>iSnap, `${iSnap} < ${iClear}`);
  ok('newGame 初始化了逐场累计字段',
    /seasonCleanSheets:0, seasonBest:null/.test(eng));
  ok('migrateSave 对老存档兜底',
    /typeof S\.seasonCleanSheets!=='number'/.test(eng)&&/!\('seasonBest' in S\)/.test(eng));
  /* 联赛轮次：simMatch 返回对象没有 round，必须由 applyWeekResult 补，
     否则高光卡永远写不出「联赛第 N 轮」。 */
  ok('联赛高光场次记得住轮次（applyWeekResult 补 m.round）',
    /if\(typeof viewRound==='number' && !m\.cupId\) m\.round=viewRound;/.test(eng));
  /* 静态面板复用 .rp-row，而它的基础样式是 opacity:0（成绩单逐行落下）。
     不带 dropped 整块战绩/生涯坐标会完全看不见。 */
  ok('战绩行带 dropped（否则 opacity:0 看不见）',
    /class="rp-row dropped"><span class="rp-k">\$\{k\}<\/span><b class="rp-v\$\{hi/.test(ui));
  ok('生涯坐标行同样带 dropped',
    /rp-row dropped[\s\S]{0,160}isBest&&k===/.test(ui));
}

/* ============================================================
   B/C. DOM 桩 + 端到端：真跑一季，真渲染
   ============================================================ */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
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
    querySelectorAll:()=>[],
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el.dataset[k]=String(v);},
    getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,
    removeAttribute:k=>{delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{if(el.onclick)el.onclick({target:el});},
    closest:()=>null,scrollTop:0,getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{ if(!els[id]) els[id]=mkEl(id); });
ctx.document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{},
  body:mkEl('body')
};
ctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null,scrollTo:()=>{}};
const store={};
ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
ctx.location={reload:()=>{}};
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
  .map(f=>read('js/'+f)).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);
const T=id=>els[id]?els[id].textContent:'';
const H=id=>els[id]?els[id].innerHTML:'';

/* 跑满一季（含杯赛与揭幕周），然后 advanceSeason。
   注意 newGame 不建全局 fixtures —— 必须自己 genFixture，否则
   fixtures 是 undefined，第一轮就抛错（这是本项目测试的既有陷阱）。 */
const PLAY_SEASON=`(function(pos,role,seed){
  newGame('回顾',pos,'genius','tech',role,'none',seed);
  G.roleId='key'; G.attr.stamina=16; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  G.trainPlan={line:'body',nature:'basic',days:3,picks:[]};
  let guard=0;
  while(viewRound<fixtures.length && guard<200){
    guard++;
    if(!weekTrained(G)) doTraining('body','basic',3,[]);
    const shieldWk=shieldPending(G);
    if(cupWeekPreview(G)) cupPlayWeek(cupAutoAppearance(G),G);
    if(shieldWk) continue;
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    applyWeekResult(m,3);
    G.pendingReport=null;
    updateValue(G);
  }
  const before={apps:G.seasonStats.apps,cs:G.seasonCleanSheets,
    best:G.seasonBest?G.seasonBest.rating:null,motm:G.seasonStats.motm||0};
  const res=advanceSeason();
  return JSON.stringify({before:before,s:res.summary,
    histLen:G.history.length,
    afterApps:G.seasonStats.apps, afterCs:G.seasonCleanSheets, afterBest:G.seasonBest});
})`;

console.log('\n== B. 数据层：一季跑完 → 归档 ==');
let first=null;
{
  const r=JSON.parse(run(`${PLAY_SEASON}('前锋','poacher',20261203)`));
  first=r;
  const s=r.s;
  ok('赛季真的踢完了（出场 >30）', r.before.apps>30, `${r.before.apps} 场`);
  ok('归档带上了全场最佳', typeof s.motm==='number', `${s.motm}`);
  ok('归档带上了出场分钟', typeof s.minutes==='number'&&s.minutes>0, `${s.minutes}`);
  ok('归档带上了零封计数', typeof s.cleanSheets==='number', `${s.cleanSheets}`);
  ok('归档带上了高光场次', !!s.best&&typeof s.best.rating==='number',
    s.best?`${s.best.rating} vs ${s.best.opp}`:'无');
  ok('高光场次是整季最高分', s.best&&s.best.rating>=6.0, s.best?`${s.best.rating}`:'—');
  ok('高光场次带得出赛事名/轮次',
    !!(s.best&&(s.best.cupName||s.best.round)),
    s.best?`cup=${s.best.cupName} round=${s.best.round}`:'—');
  ok('归档带上了能力星级与身价',
    typeof s.stars==='number'&&typeof s.value==='number', `${s.stars}★ / ${s.value}万`);
  ok('首季 growth 为 null（没有上一季可比）', s.growth===null);
  ok('归档后赛季统计已清零（快照必须先于清零）',
    r.afterApps===0&&r.afterCs===0&&r.afterBest===null,
    `apps=${r.afterApps} cs=${r.afterCs} best=${r.afterBest}`);
  ok('快照里的出场数与清零前一致', s.apps===r.before.apps, `${s.apps} vs ${r.before.apps}`);
  ok('快照里的零封与清零前一致', s.cleanSheets===r.before.cs, `${s.cleanSheets} vs ${r.before.cs}`);
}

console.log('\n== C. 呈现：封面 + 六个分区 ==');
{
  let err=null;
  try{ run('renderOffseason(); renderReview();'); }catch(e){ err=e.message+'\n'+e.stack; }
  ok('renderOffseason / renderReview 无异常', !err, err||'');

  /* 封面：不点开就能扫到结论 */
  const g=T('os-review-grade'), hd=T('os-review-head'), ln=T('os-review-line'), sb=T('os-review-sub');
  ok('封面印出了评级', /^[SABCD]$/.test(g), g);
  ok('封面评级章带上了档位色类', /gr-[sabcd]/.test(els['os-review-grade'].className),
    els['os-review-grade'].className);
  ok('封面印出了球队成绩（不是占位符）', hd.length>0&&hd!=='—', hd);
  ok('封面印出了一句人话（不是数值堆）', ln.length>8&&!/^\d/.test(ln), ln);
  ok('封面脚注给出三个硬数字', /\d+ 场/.test(sb)&&/场均/.test(sb), sb);
  ok('前锋封面写球/助', /球/.test(sb)&&/助/.test(sb), sb);

  /* 面板英雄区 */
  ok('面板标题带赛季与球队', /第 \d+ 赛季回顾/.test(T('rv-title')), T('rv-title'));
  ok('面板评级与封面一致', T('rv-grade')===g, `${T('rv-grade')} vs ${g}`);
  ok('面板结论行带级别与年龄', /岁/.test(T('rv-head')), T('rv-head'));
  ok('面板注脚是一句人话', T('rv-note').length>8, T('rv-note'));

  /* 我的数据：六张 stat-card，与数据面板同款 */
  const stats=H('rv-stats');
  ok('我的数据 6 张卡', (stats.match(/stat-card/g)||[]).length===6,
    `${(stats.match(/stat-card/g)||[]).length} 张`);
  ok('数据卡含全场最佳', stats.includes('全场最佳'));
  ok('前锋第 6 张是进攻贡献', stats.includes('进攻贡献'));
  ok('出场副标注明联赛/杯赛拆分或场均分钟',
    /联赛/.test(T('rv-apps-sub'))||/分钟/.test(T('rv-apps-sub')), T('rv-apps-sub'));

  /* 球队战绩：情绪最大的落点，必须有名次 */
  const team=H('rv-team');
  ok('球队战绩有联赛名次行', team.includes('联赛名次'));
  ok('球队战绩行全部可见（带 dropped）',
    (team.match(/rp-row dropped/g)||[]).length===(team.match(/rp-row/g)||[]).length,
    `${(team.match(/rp-row dropped/g)||[]).length}/${(team.match(/rp-row/g)||[]).length}`);
  ok('球队战绩列出杯赛或说明无资格',
    /足总杯|联赛杯|社区盾|没有参赛资格/.test(team));

  /* 成长：四格 */
  const grow=H('rv-growth');
  ok('成长四格', (grow.match(/rv-g-cell/g)||[]).length===4,
    `${(grow.match(/rv-g-cell/g)||[]).length} 格`);
  ok('成长含能力/身价/场均评分', grow.includes('能力')&&grow.includes('身价')&&grow.includes('场均评分'));
  ok('首季四格都标「首季」而不是编造涨跌',
    (grow.match(/首季/g)||[]).length===4, `${(grow.match(/首季/g)||[]).length} 个`);
  ok('前锋成长第 4 格看进球', grow.includes('进球'));

  /* 高光时刻 */
  const best=H('rv-best');
  ok('高光卡渲染出来了', best.includes('rv-best-card'));
  ok('高光卡有比分与对手', /\d+-\d+/.test(best)&&/vs /.test(best));
  ok('高光卡有评分徽标', best.includes('rv-best-rt'));
  ok('高光卡讲清了是什么比赛', best.includes('rv-best-comp')&&/联赛|杯/.test(best));
  ok('高光卡讲清了他干了什么', best.includes('rv-best-deed'));

  /* 生涯坐标 */
  const career=H('rv-career');
  ok('生涯坐标有第 N 季', /第 \d+ 季/.test(career));
  ok('生涯坐标有累计冠军', career.includes('累计冠军'));
  ok('生涯坐标行可见（带 dropped）',
    (career.match(/rp-row dropped/g)||[]).length===(career.match(/rp-row/g)||[]).length);
  ok('首季不画历年表（只有一季没有走势）', H('rv-history')===''&&els['rv-history'].children.length===0);

  /* 结尾：把回顾接回决策 */
  const next=T('rv-next');
  /* 1204.3：被动市场移除后，无报价时的结尾改接「主动示好」 */
  ok('结尾一句接回报价或主动示好', /报价|留在这里|主动.*示好/.test(next), next);
}

console.log('\n== C2. 防守位置：封面不能永远写 0 球 0 助 ==');
{
  const r=JSON.parse(run(`${PLAY_SEASON}('后卫','stopper',770031)`));
  /* 1203.16：C3 的「第一季」必须取这局中卫自己的首季。
     旧版误用 B 段前锋档的 first —— 跨位置比评分差，以前碰巧
     落在容差内，评分曲线一动就露馅。 */
  first=r;
  let err=null;
  try{ run('renderOffseason(); renderReview();'); }catch(e){ err=e.message; }
  ok('中卫回顾渲染无异常', !err, err||'');
  const sb=T('os-review-sub');
  ok('中卫封面脚注写关键防守/零封', /关键防守/.test(sb)&&/零封/.test(sb), sb);
  ok('中卫封面不写「0 球 0 助」', !/0 球 0 助/.test(sb), sb);
  const stats=H('rv-stats');
  ok('中卫第 6 张卡是零封场次', stats.includes('零封场次'));
  ok('中卫成长第 4 格看关键防守', H('rv-growth').includes('关键防守'));
  ok('中卫确实攒到了零封（快照有效）', r.s.cleanSheets>0, `${r.s.cleanSheets} 场`);
}

console.log('\n== C3. 第二季：成长必须真的算出来 ==');
{
  /* 接着上面那局中卫再踢一季（G 已在第二季初） */
  const r2=JSON.parse(run(`(function(){
    G.roleId='key'; G.attr.stamina=16; G.fitness=fitMax(G);
    fixtures=genFixture(G); viewRound=0;
    let guard=0;
    while(viewRound<fixtures.length && guard<200){
      guard++;
      if(!weekTrained(G)) doTraining('body','basic',3,[]);
      const shieldWk=shieldPending(G);
      if(cupWeekPreview(G)) cupPlayWeek(cupAutoAppearance(G),G);
      if(shieldWk) continue;
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      viewRound++; applyWeekResult(m,3);
      G.pendingReport=null; updateValue(G);
    }
    const res=advanceSeason();
    return JSON.stringify({s:res.summary,histLen:G.history.length});
  })()`));
  const s2=r2.s, gr=s2.growth;
  ok('第二季 growth 非 null', !!gr);
  ok('growth 含星级/评分/进球/关键防守四项差值',
    gr&&typeof gr.stars==='number'&&typeof gr.rating==='number'
      &&typeof gr.goals==='number'&&typeof gr.tackles==='number',
    gr?`★${gr.stars} 评分${gr.rating} 球${gr.goals} 防守${gr.tackles}`:'—');
  ok('growth 的评分差与两季快照一致',
    gr&&Math.abs(gr.rating-Math.round((s2.avgRating-first.s.avgRating)*10)/10)<0.15,
    gr?`${gr.rating}`:'—');
  let err=null;
  try{ run('renderOffseason(); renderReview();'); }catch(e){ err=e.message; }
  ok('第二季回顾渲染无异常', !err, err||'');
  const grow=H('rv-growth');
  ok('第二季不再全部标「首季」', (grow.match(/首季/g)||[]).length<4,
    `${(grow.match(/首季/g)||[]).length} 个`);
  ok('第二季出现涨跌箭头或持平',
    /▲|▼|持平/.test(grow));
  ok('第二季画出历年走势表', els['rv-history'].children.length===1);
  const tbl=els['rv-history'].children[0];
  ok('历年表当季行高亮', tbl&&tbl.children.some(tr=>tr._cls.has('rv-cur')),
    tbl?`${tbl.children.length} 行`:'无表');
  ok('历年表级别列写「N 级」（窄表不被英文全名撑开）',
    tbl&&tbl.children.every(tr=>/\d 级/.test(tr.innerHTML)));
}

console.log('\n== C4. 边界：空生涯 / 老存档缺字段 ==');
{
  /* 全新开档、一季没踢：封面与面板都要给「生涯首季」而不是崩 */
  run(`newGame('新档','中场','youth','mind','AM','none',4242);
       fixtures=genFixture(G); viewRound=0;`);
  let err=null;
  try{ run('renderOffseason(); renderReview();'); }catch(e){ err=e.message; }
  ok('零赛季回顾不抛错', !err, err||'');
  ok('零赛季封面写生涯首季', T('os-review-head')==='生涯首季', T('os-review-head'));
  ok('零赛季封面评级为占位符', T('os-review-grade')==='—');
  ok('零赛季面板各分区清空（不残留上一局数据）',
    H('rv-stats')===''&&H('rv-team')===''&&H('rv-best')==='');

  /* 老存档：history 末条只有基础字段，没有 motm/minutes/cleanSheets/best/growth */
  run(`(function(){
    newGame('老档','前锋','genius','tech','poacher','none',99);
    fixtures=genFixture(G); viewRound=0;
    G.history=[{season:1,age:18,club:'测试队',tier:5,position:'前锋',
      apps:34,goals:12,assists:5,avgRating:6.6,impact:40,impactAtk:25,impactOrg:10,impactDef:5,
      standing:8,teamPts:48,cups:{}}];
    delete G.seasonCleanSheets; delete G.seasonBest;
  })()`);
  err=null;
  try{ run('renderOffseason(); renderReview();'); }catch(e){ err=e.message+'\n'+e.stack; }
  ok('老存档（缺全部新字段）回顾不抛错', !err, err||'');
  ok('老存档封面仍能给出评级与结论', /^[SABCD]$/.test(T('os-review-grade')), T('os-review-grade'));
  ok('老存档缺高光时写「没有留下高光记录」而不是伪造一场',
    H('rv-best').includes('没有留下高光记录'), H('rv-best'));
  ok('老存档零封缺失按 0 显示（不 NaN）', !/NaN|undefined/.test(H('rv-stats')), H('rv-stats').slice(0,80));
  ok('老存档成长格全部标首季（不编涨幅）',
    (H('rv-growth').match(/首季/g)||[]).length===4);
  /* migrateSave 兜底 */
  const mig=JSON.parse(run(`(function(){
    const S=JSON.parse(JSON.stringify(G));
    delete S.seasonCleanSheets; delete S.seasonBest;
    const M=migrateSave(S);
    return JSON.stringify({cs:M.seasonCleanSheets,best:M.seasonBest,has:('seasonBest' in M)});
  })()`));
  ok('migrateSave 补零封计数为 0', mig.cs===0, `${mig.cs}`);
  ok('migrateSave 补高光字段为 null', mig.best===null&&mig.has===true);
}

console.log('\n== C5. 球队结论优先级：冠军 > 升级 > 杯冠 > 降级 ==');
{
  const cases=[
    [{standing:1,tier:1,cups:{fa:{name:'足总杯',joined:true,won:true}}},'双冠王','rv-hi'],
    /* 1203.21：多冠按总数动态命名，不再把三冠/四冠压成双冠 */
    [{standing:1,tier:1,cups:{fa:{name:'足总杯',joined:true,won:true},lc:{name:'联赛杯',joined:true,won:true}}},'三冠王','rv-hi'],
    [{standing:1,tier:1,cups:{shield:{name:'社区盾',joined:true,won:true},fa:{name:'足总杯',joined:true,won:true},lc:{name:'联赛杯',joined:true,won:true}}},'四冠王','rv-hi'],
    [{standing:5,tier:1,cups:{fa:{name:'足总杯',joined:true,won:true},lc:{name:'联赛杯',joined:true,won:true}}},'双冠王','rv-hi'],
    [{standing:1,tier:1,cups:{fa:{name:'足总杯',joined:true,won:false},lc:{name:'联赛杯',joined:true,won:true}}},'双冠王','rv-hi'],
    [{standing:1,tier:2,cups:{}},'联赛冠军','rv-hi'],
    [{standing:2,tier:3,promoted:true,cups:{}},'升级成功','rv-hi'],
    [{standing:6,tier:2,cups:{lc:{name:'联赛杯',joined:true,won:true}}},'联赛杯冠军','rv-hi'],
    [{standing:19,tier:2,relegated:true,cups:{}},'不幸降级','rv-lo'],
    /* 1205.4 M5：英超前三/前六不再写「欧冠区/欧战区」（金字塔世界无
       欧战赛事，假承诺），改为真实回报。rv-good 情绪色保留。 */
    [{standing:3,tier:1,cups:{}},'英超前三 · 豪门关注','rv-good'],
    [{standing:6,tier:1,cups:{}},'英超上游集团','rv-good'],
    [{standing:17,tier:5,cups:{}},'惊险保级','rv-warn'],
    [{standing:10,tier:3,cups:{}},'联赛第 10 名','']
  ];
  cases.forEach(([s,txt,cls])=>{
    const r=JSON.parse(run(`JSON.stringify(seasonTeamHeadline(${JSON.stringify(s)}))`));
    ok(`球队结论「${txt}」`, r.txt===txt&&r.cls===cls, `${r.txt}/${r.cls}`);
  });
  /* 一句人话：评级 × 球队结果交叉，不能只报数值 */
  const liner=run(`seasonOneLiner({apps:30,standing:1,promoted:false,relegated:false},{g:'A'})`);
  ok('A 级 + 夺冠 → 说他是主角', liner.includes('主角'), liner);
  const liner2=run(`seasonOneLiner({apps:30,standing:19,relegated:true},{g:'A'})`);
  ok('A 级 + 降级 → 承认一个人拦不住整队', liner2.includes('没能拦住'), liner2);
  const liner3=run(`seasonOneLiner({apps:0},{g:'D'})`);
  ok('零出场 → 说数据栏一片空白', liner3.includes('出场机会'), liner3);
}

/* ============================================================
   D. 配色：WCAG AA + 语义色互不混淆
   ============================================================ */
console.log('\n== D. 配色核算 ==');
{
  const V={};
  for(const m of css.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)){ if(!V[m[1]]) V[m[1]]=m[2]; }
  const hx=h=>{h=h.replace('#','');return [0,2,4].map(i=>parseInt(h.substr(i,2),16));};
  const lum=h=>{const s=hx(h).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
    return .2126*s[0]+.7152*s[1]+.0722*s[2];};
  const cr=(a,b)=>{const l1=lum(a),l2=lum(b);return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05);};
  const lab=h=>{let [r,g,b]=hx(h).map(v=>v/255).map(v=>v>0.04045?Math.pow((v+0.055)/1.055,2.4):v/12.92);
    let x=(r*0.4124+g*0.3576+b*0.1805)/0.95047,y=(r*0.2126+g*0.7152+b*0.0722),z=(r*0.0193+g*0.1192+b*0.9505)/1.08883;
    const f=t=>t>0.008856?Math.cbrt(t):(7.787*t+16/116);x=f(x);y=f(y);z=f(z);
    return [116*y-16,500*(x-y),200*(y-z)];};
  const dE=(a,b)=>{const A=lab(a),B=lab(b);return Math.hypot(A[0]-B[0],A[1]-B[1],A[2]-B[2]);};
  /* 从 CSS 抓真实取值，不在脚本里抄第二份 */
  const grab=(sel,prop)=>{
    const i=css.indexOf(sel+'{'); if(i<0) return null;
    const seg=css.slice(i,css.indexOf('}',i));
    const m=seg.match(new RegExp(prop+'\\s*:\\s*(#[0-9a-fA-F]{6})'));
    return m?m[1]:null;
  };
  const tileBg=(css.match(/\.tile\.t-review\{--tc:(#[0-9a-f]{6})/)||[])[1];
  ok('回顾格底色能从 CSS 读到', !!tileBg, tileBg);
  ok('回顾格：墨字压得住（≥4.5）', cr(V.ink,tileBg)>=4.5, cr(V.ink,tileBg).toFixed(2)+':1');
  ok('回顾格：金胶囊与卡底分得开（ΔE≥40）', dE(tileBg,V.sun)>=40, 'ΔE '+dE(tileBg,V.sun).toFixed(1));
  ok('回顾格：胶囊墨字可读', cr(V.ink,V.sun)>=4.5, cr(V.ink,V.sun).toFixed(2)+':1');
  /* 与同屏三格（数据/训练/生涯）的薄染色距：薄染不靠色距区分，
     但不能比既有七格内部最小值（5.0）还低 */
  const others={'数据':'#e6f6ec','训练':'#fff2dc','生涯':'#fde9ec'};
  Object.keys(others).forEach(n=>{
    const d=dE(tileBg,others[n]);
    ok(`回顾格 ↔ ${n}格 薄染可辨（ΔE≥5）`, d>=5, 'ΔE '+d.toFixed(1));
  });

  /* 评级章：白字 on 五档底色 */
  const GRADES={};
  ['s','a','b','c','d'].forEach(g=>{
    GRADES[g]=(css.match(new RegExp('\\.rv-grade\\.gr-'+g+'[^{]*\\{background:(#[0-9a-f]{6})'))||[])[1];
  });
  ok('五档章底色都能读到', Object.keys(GRADES).every(k=>!!GRADES[k]), JSON.stringify(GRADES));
  Object.keys(GRADES).forEach(g=>{
    if(!GRADES[g]) return;
    ok(`评级 ${g.toUpperCase()} 章白字可读（≥4.5）`, cr(GRADES[g],'#ffffff')>=4.5,
      cr(GRADES[g],'#ffffff').toFixed(2)+':1');
  });
  const gk=Object.keys(GRADES);
  let gMin=999,gPair='';
  for(let i=0;i<gk.length;i++)for(let j=i+1;j<gk.length;j++){
    if(!GRADES[gk[i]]||!GRADES[gk[j]]) continue;
    const d=dE(GRADES[gk[i]],GRADES[gk[j]]);
    if(d<gMin){gMin=d;gPair=gk[i]+'/'+gk[j];}
  }
  ok('评级五档两两可区分（最小 ΔE≥25）', gMin>=25, `${gPair} ΔE ${gMin.toFixed(1)}`);

  /* 情绪文本色：纸白面板底 + 金英雄区底都要 ≥4.5 */
  const EMO={};
  ['hi','lo','good','warn'].forEach(k=>{ EMO[k]=grab('.rv-'+k,'color'); });
  ok('四种情绪色都能读到', Object.keys(EMO).every(k=>!!EMO[k]), JSON.stringify(EMO));
  const heroBg=(css.match(/\.rv-hero\{[\s\S]{0,200}?background:(#[0-9a-f]{6})/)||[])[1];
  Object.keys(EMO).forEach(k=>{
    if(!EMO[k]) return;
    ok(`情绪色 ${k} 在纸白上可读`, cr(EMO[k],V.paper)>=4.5, cr(EMO[k],V.paper).toFixed(2)+':1');
    ok(`情绪色 ${k} 在金底上可读`, cr(EMO[k],heroBg)>=4.5, cr(EMO[k],heroBg).toFixed(2)+':1');
  });
  const ek=Object.keys(EMO);
  let eMin=999,ePair='';
  for(let i=0;i<ek.length;i++)for(let j=i+1;j<ek.length;j++){
    if(!EMO[ek[i]]||!EMO[ek[j]]) continue;
    const d=dE(EMO[ek[i]],EMO[ek[j]]);
    if(d<eMin){eMin=d;ePair=ek[i]+'/'+ek[j];}
  }
  ok('四种情绪两两可区分（最小 ΔE≥25）', eMin>=25, `${ePair} ΔE ${eMin.toFixed(1)}`);

  /* 涨跌药丸：字色 on 各自底色 */
  const PILL=[['rv-up','#0a5c30','#e8f5ee'],['rv-down','#9b1c31','#ffe8ea'],['rv-flat','#4a5060','#f1f1f4']];
  PILL.forEach(([n,fg,bg])=>{
    ok(`涨跌药丸 ${n} 可读`, cr(fg,bg)>=4.5, cr(fg,bg).toFixed(2)+':1');
  });
  ok('涨跌方向色可区分（绿↔红 ΔE≥25）', dE('#0a5c30','#9b1c31')>=25,
    'ΔE '+dE('#0a5c30','#9b1c31').toFixed(1));

  /* 高光卡 / 历年当季行 */
  ok('高光评分徽标：白字 on 墨底', cr('#ffffff',V.ink)>=4.5, cr('#ffffff',V.ink).toFixed(2)+':1');
  ok('历年当季行：墨字 on 主队黄', cr(V.ink,V.sun)>=4.5, cr(V.ink,V.sun).toFixed(2)+':1');
  ok('当季行黄与纸白成条（ΔE≥25）', dE(V.sun,V.paper)>=25, 'ΔE '+dE(V.sun,V.paper).toFixed(1));
  ok('英雄区金底与纸白面板成块（ΔE≥12）', dE(heroBg,V.paper)>=12, 'ΔE '+dE(heroBg,V.paper).toFixed(1));
  ok('封面说明文字（ink-2）在金底上可读', cr(V['ink-2'],tileBg)>=4.5,
    cr(V['ink-2'],tileBg).toFixed(2)+':1');
}

console.log('\n'+'='.repeat(50));
console.log('  '+pass+' 通过 ／ '+fail+' 失败');
console.log('='.repeat(50));
process.exit(fail?1:0);