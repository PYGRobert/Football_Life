/* ============================================================
   1203 Phase C：杯赛 UI 冒烟验证（DOM 桩，无需浏览器）
   ------------------------------------------------------------
   目的不是像素级校验，而是抓「点了没反应」这类真问题：
     · 选择器拼错 / HTML 里没这个 id → 渲染函数静默跳过
     · null 引用 → 整个 renderAll 中断，后面所有格子停在占位符
     · 四条周循环（doWeek / playMatch / runSimSeason / endSeason）
       是否都真的把杯赛插进去了
   做法：用最小 DOM 桩加载真实 ui.js，调真实渲染函数，
   检查关键容器有没有被写入内容。
   运行：node tools/cup-ui-1203.js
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

/* ---------- 1. 静态检查：HTML 里的 id 与 JS 里的选择器对得上 ---------- */
const html=read('index.html');
const ui=read('js/ui.js');
const css=read('assets/style.css');
const needIds=['ov-comps','comp-opt-league','comp-cups','comp-cup-fa','comp-cup-lc','comp-cup-shield',
  'comp-fa-status','comp-lc-status','comp-shield-status','tile-cup-sum','comp-stats',
  /* 1203.10：三项杯赛各自独立面板（不再共用混排的 ov-cup） */
  'ov-cup-fa','ov-cup-lc','ov-cup-shield',
  'cup-fa-hero','cup-fa-stats','cup-fa-duel','cup-fa-log',
  'cup-lc-hero','cup-lc-stats','cup-lc-duel','cup-lc-log',
  'cup-shield-hero','cup-shield-stats','cup-shield-duel','cup-shield-log',
  'train-cap-note','train-week-cal',
  'week-cal','fx-cal-note','fx-cup-card','fx-nextweek',
  'data-comp-btns','data-comp-detail',
  'sim-cine','sim-round','sim-bar-fill','sim-key','sim-feed',
  /* 1203.14：跳过动画拆成「加速 ×2」+「回到游戏」两个按钮 + 状态说明行 */
  'sim-speed','sim-exit','sim-note'];
needIds.forEach(id=>{
  ok(`HTML 存在 #${id}`, html.includes(`id="${id}"`));
});
/* JS 引用到的杯赛 id 必须都在 HTML 里（抓拼写错误） */
const jsIds=[...new Set((ui.match(/\$\('#(cup-[a-z-]+|comp-[a-z-]+|tile-cup[a-z-]*|cw-[a-z-]+|btn-cup-[a-z-]+|train-cap-note|train-week-cal|week-cal|fx-[a-z-]+|data-comp-[a-z-]+|sim-[a-z-]+)'\)/g)||[])
  .map(s=>s.slice(4,-2)))];
const dynIds=new Set(['cup-app-opts','btn-cup-play','btn-cup-bye','fx-cup-go','btn-newseason']); /* 动态生成，不在静态 HTML */
jsIds.forEach(id=>{
  ok(`JS 选择器 #${id} 有对应元素`, html.includes(`id="${id}"`)||dynIds.has(id),
    dynIds.has(id)?'（动态生成）':'');
});
/* CSS 类必须有定义（抓写了 class 但没样式） */
const needCss=['.comp-card.cup','.comp-cards','.cc-hero-num','.cc-draw-head',
  '.cl-bar','.pen-dot','.et-badge','.cup-outcome','.train-cap-note',
  '.week-cal','.wc-day','.twc-day','.fxn-key','.fxc-card','.fxnw-row',
  '.dcb-btn','.dcd-card','.cw-confirm-note',
  '.sim-cine','.sc-panel','.sim-row','.sc-bar',
  /* 1203.14：底栏改上下两段 + 两按钮各自的态 */
  '.sc-foot','.sc-acts','.sc-speed','.sc-speed.on','.sc-exit','.sc-note'];
needCss.forEach(c=>{
  ok(`CSS 定义 ${c}`, css.includes(c));
});

/* ---------- 2. DOM 桩：真实调用渲染函数 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
  setInterval,clearInterval,
  requestAnimationFrame:f=>f()});
/* 最小元素桩：只实现 ui.js 真正用到的那几个成员 */
function mkEl(id){
  const el={
    id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},
    style:{setProperty:()=>{},removeProperty:()=>{},getPropertyValue:()=>''},
    children:[],disabled:false,onclick:null,
    get textContent(){return this._text;},
    set textContent(v){this._text=String(v);},
    get innerHTML(){return this._html;},
    /* 真实 DOM 里 innerHTML='' 会清掉所有子节点。桩必须照做 ——
       否则第二次 playTrainingCinematic 的 7 格会叠在上一次后面，
       数出 14 格，误判成「日历建重了」。 */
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
    /* 标签选择器：返回一个共享子桩（月报里 tSeg.querySelector('b'/'span') 用）。
       同一标签复用同一个桩，textContent 写入可被断言读到。 */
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
    closest:()=>null,
    getPropertyValue:()=>'',removeProperty:()=>{},setProperty:()=>{},
    scrollTop:0,
    getContext:()=>null
  };
  return el;
}
const els={};
/* 把 HTML 里所有 id 都建成桩元素，这样渲染函数不会因为缺元素而静默跳过 */
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{
  els[id]=mkEl(id);
});
/* 由 JS 动态写进 innerHTML 的 id（真实浏览器里存在，桩不解析 HTML）：
   不补的话半场战术屏 $('#ht-desc') 拿到 null，转播层在 halftime 拍抛错，
   端到端就走不完「揭幕战转播 → 关层续播」这条真实路径。 */
['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{
  if(!els[id]) els[id]=mkEl(id);
});
const document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>{
    if(sel&&sel[0]==='#') return els[sel.slice(1)]||null;
    return null;
  },
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{},
  body:mkEl('body')
};
ctx.document=document;
ctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
ctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
ctx.location={reload:()=>{}};

vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
  .map(f=>read('js/'+f)).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);

/* 建一局并推进到第一个杯赛周 */
run(`
  newGame('UI冒烟','边后卫','youth','none','wingback','taker',31337);
  G.roleId='key'; G.attr.stamina=15; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  G.trainPlan={line:'body',nature:'basic',days:3,picks:[]};
  G.planRound=0;
  let guard=0;
  while(!cupPendingThisWeek(G)&&viewRound<38&&guard<40){
    guard++;
    doTraining('body','basic',3,[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    if(G.pendingReport) G.pendingReport=null;
  }
`);
const hasCupWeek=run('!!cupWeekPreview(G)');
ok('冒烟局已推进到杯赛周', hasCupWeek===true);

/* 渲染赛事中心：renderCupTile 必须真的写进选项面板 + 主格摘要 */
let err=null;
try{ run('renderCupTile()'); }catch(e){ err=e.message; }
ok('renderCupTile 无异常', !err, err||'');
/* 1203.11：卡片三行分工 —— 大字=轮次名，注脚=对阵/周次（不写判词），
   状态全靠颜色。无资格 → 灰卡 disabled 且注脚为空。 */
const faNum=els['comp-fa-num']?els['comp-fa-num'].textContent:'';
const lcNum=els['comp-lc-num']?els['comp-lc-num'].textContent:'';
const shieldNum=els['comp-shield-num']?els['comp-shield-num'].textContent:'';
const faStatus=els['comp-fa-status']?els['comp-fa-status'].textContent:'';
const lcStatus=els['comp-lc-status']?els['comp-lc-status'].textContent:'';
const shieldStatus=els['comp-shield-status']?els['comp-shield-status'].textContent:'';
ok('三张杯赛卡都写入了轮次名', faNum.length>0&&lcNum.length>0&&shieldNum.length>0,
  `fa=${faNum} lc=${lcNum} shield=${shieldNum}`);
ok('杯赛卡大字不是 7/9 式分数进度',
  ![faNum,lcNum,shieldNum].some(s=>/^\d+\/\d+$/.test(s)),
  `fa=${faNum} lc=${lcNum} shield=${shieldNum}`);
ok('杯赛卡注脚不写出局/无资格判词',
  ![faStatus,lcStatus,shieldStatus].some(s=>s.includes('出局')||s.includes('无此赛事')||s.includes('无资格')),
  `fa=${faStatus} lc=${lcStatus} shield=${shieldStatus}`);
/* 冒烟局是第 5 级出身 → 社区盾无资格：必须灰卡 + 真禁用 + 空注脚 */
const shieldEl=els['comp-cup-shield'];
ok('无资格杯赛为灰卡且不可点开',
  shieldEl&&shieldEl._cls.has('none')&&shieldEl.disabled===true&&shieldEl.onclick===null,
  shieldEl?`none=${shieldEl._cls.has('none')} disabled=${shieldEl.disabled}`:'无元素');
ok('无资格杯赛注脚留空（不写本级别无此赛事）', shieldStatus==='', `shield="${shieldStatus}"`);
const liveCup=run('(cupWeekPreview(G)||{}).cupId');
ok('本周杯赛对应选项标为 live', liveCup&&els['comp-cup-'+liveCup]&&els['comp-cup-'+liveCup]._cls.has('live'),
  `live=${liveCup}`);
/* 状态配色：进行中黄 / 夺冠绿 / 出局红 / 无资格灰，四态样式都要在 */
ok('四种状态配色均已定义',
  css.includes('.comp-card.cup.alive')&&css.includes('.comp-card.cup.won')
  &&css.includes('.comp-card.cup.out')&&css.includes('.comp-card.cup.none'));
const cupSum=els['tile-cup-sum']?els['tile-cup-sum'].textContent:'';
ok('主界面格写入杯赛摘要', cupSum.length>0, cupSum);
const lgSub=els['comp-lg-sub']?els['comp-lg-sub'].textContent:'';
ok('联赛卡写入级别与轮次', lgSub.includes('轮'), lgSub);
/* 1203.10：赛事中心上排 = 数据面板同款 6 张 stat-card */
const compStats=els['comp-stats']?els['comp-stats'].innerHTML:'';
ok('赛事中心上排 6 张数据卡（与数据面板同款）',
  (compStats.match(/stat-card/g)||[]).length===6,
  `${(compStats.match(/stat-card/g)||[]).length} 张`);
ok('赛事中心数据卡含场均分钟与全场最佳',
  compStats.includes('场均分钟')&&compStats.includes('全场最佳'));

/* 1203.10：三项杯赛各自独立面板（对阵情况 / 最近 5 场历史对战） */
err=null;
try{ run("renderCupCompPanel('fa'); renderCupCompPanel('lc'); renderCupCompPanel('shield');"); }
catch(e){ err=e.message; }
ok('renderCupCompPanel 三项均无异常', !err, err||'');
const liveId0=run('(cupWeekPreview(G)||{}).cupId')||'fa';
const duelHtml=els['cup-'+liveId0+'-duel']?els['cup-'+liveId0+'-duel'].innerHTML:'';
ok('本周杯赛面板给出对阵情况', duelHtml.includes('cw-head')&&duelHtml.includes('vs'),
  `live=${liveId0}`);
ok('面板不再给出三选一（出场按定位自动）',
  (duelHtml.match(/data-app="/g)||[]).length===0,
  `${(duelHtml.match(/data-app="/g)||[]).length} 个选项`);
ok('面板说明出场按球员定位安排', duelHtml.includes('定位')&&duelHtml.includes('教练'));
ok('面板标出双赛周训练上限 3 天', duelHtml.includes('cw-cap')&&duelHtml.includes('3 天'));
ok('面板说明回主界面点继续自动开打', duelHtml.includes('cw-confirm-note')&&duelHtml.includes('继续'));
ok('面板只画自己这一条进度（不再三项混排）',
  (duelHtml.match(/cl-row/g)||[]).length===1,
  `${(duelHtml.match(/cl-row/g)||[]).length} 条`);
const heroHtml=els['cup-'+liveId0+'-hero']?els['cup-'+liveId0+'-hero'].innerHTML:'';
ok('面板英雄区写出赛事进度', heroHtml.includes('cc-hero-num')&&heroHtml.includes('轮'),
  heroHtml.slice(0,60));
const statsHtml=els['cup-'+liveId0+'-stats']?els['cup-'+liveId0+'-stats'].innerHTML:'';
ok('面板数据卡 6 张（与数据面板同款 dcd-card）',
  (statsHtml.match(/dcd-card/g)||[]).length===6,
  `${(statsHtml.match(/dcd-card/g)||[]).length} 张`);
/* 另外两项的面板必须独立：本周没踢它们 → 不出现本周对阵卡 */
const otherId=['fa','lc','shield'].find(x=>x!==liveId0);
const otherDuel=els['cup-'+otherId+'-duel']?els['cup-'+otherId+'-duel'].innerHTML:'';
ok('非本周赛事面板不混入别项对阵', !otherDuel.includes('cw-confirm-note'),
  `other=${otherId}`);

/* ---- 1203.11：返回导航真实走一遍 ----
   玩家原话：「点开赛事中心里的联赛，应该可以单独关掉联赛的积分榜回到
   赛事中心……而不是像现在这样直接全关了」。
   这里真开面板、真点关闭按钮，验证父面板没被关掉。 */
err=null;
let navDetail='';
try{
  run(`
    openPanel('ov-comps');
    openPanel('ov-league',{from:'ov-comps'});
  `);
  const lgShown=els['ov-league']._cls.has('show');
  const compsStillShown=els['ov-comps']._cls.has('show');
  ok('打开联赛子面板时赛事中心仍在下面', lgShown&&compsStillShown,
    `league=${lgShown} comps=${compsStillShown}`);
  const backBtn=els['ov-league'].querySelector('.panel-close');
  ok('子面板右上角切换为返回箭头', backBtn&&backBtn.textContent==='‹'&&backBtn._cls.has('back'),
    backBtn?`text=${backBtn.textContent}`:'无按钮');
  run("dismissPanel('ov-league')");
  const lgClosed=!els['ov-league']._cls.has('show');
  const compsBack=els['ov-comps']._cls.has('show');
  ok('返回只收起子面板，赛事中心露出来', lgClosed&&compsBack,
    `leagueClosed=${lgClosed} compsShown=${compsBack}`);
  /* 杯赛子面板同理 */
  run(`openPanel('ov-cup-${liveId0}',{from:'ov-comps'});`);
  const cupBackBtn=els['ov-cup-'+liveId0].querySelector('.panel-close');
  ok('杯赛子面板同样是返回箭头', cupBackBtn&&cupBackBtn.textContent==='‹');
  run(`dismissPanel('ov-cup-${liveId0}')`);
  ok('杯赛返回后赛事中心仍在',
    !els['ov-cup-'+liveId0]._cls.has('show')&&els['ov-comps']._cls.has('show'));
  /* 从主界面直接点开的面板不该有返回箭头（没有上一层可回） */
  run("closePanel('ov-comps'); openPanel('ov-league');");
  const directBtn=els['ov-league'].querySelector('.panel-close');
  ok('主界面直接点开的面板仍是关闭 ×', directBtn&&directBtn.textContent==='×'&&!directBtn._cls.has('back'),
    directBtn?`text=${directBtn.textContent}`:'无按钮');
  run("closePanel('ov-league')");
}catch(e){ err=e.message; }
ok('返回导航全流程无异常', !err, err||navDetail);

/* 训练面板：双赛周上限自动缩到 3 天（1203.9） */
err=null;
try{ run('renderTrainUI()'); }catch(e){ err=e.message; }
ok('renderTrainUI 无异常', !err, err||'');
const dayHtml=els['day-row']?els['day-row'].innerHTML:'';
ok('双赛周训练上限 3 天（1~3 可选，无 4/5）', (dayHtml.match(/locked/g)||[]).length===0
  &&(dayHtml.match(/data-days="/g)||[]).length===3
  &&dayHtml.includes('data-days="1"')&&dayHtml.includes('data-days="3"')
  &&!dayHtml.includes('data-days="4"')&&!dayHtml.includes('data-days="5"'),
  `${(dayHtml.match(/data-days="/g)||[]).length} 个天数按钮`);
const capNote=els['train-cap-note']?els['train-cap-note'].innerHTML:'';
ok('训练面板说明双赛周上限 3 天', capNote.includes('一周双赛')&&capNote.includes('3 天'), capNote.slice(0,60));
const twcHtml=els['train-week-cal']?els['train-week-cal'].innerHTML:'';
ok('训练面板给出本周逐日日历', (twcHtml.match(/twc-day/g)||[]).length===7,
  `${(twcHtml.match(/twc-day/g)||[]).length} 天`);
ok('双赛周日历标出杯赛日与联赛日', twcHtml.includes('cup')&&twcHtml.includes('league'));

/* 1203.9：出场按定位自动安排，状态不带「已安排」后缀。
   1203.11：注脚改成「主/客 + 对手名」（不再写 vs），判词与出场信息都不出现。 */
run("renderCupTile(); renderCupCompPanel('fa'); renderCupCompPanel('lc'); renderCupCompPanel('shield');");
const liveId=run('(cupWeekPreview(G)||{}).cupId');
const tile2=els['comp-'+liveId+'-status']?els['comp-'+liveId+'-status'].textContent:'';
const liveOpp=run('(cupWeekPreview(G)||{}).opp')||'';
ok('本周杯赛注脚给出主客与对手（不带手选出场）',
  tile2.includes(liveOpp)&&/^(主|客)/.test(tile2)&&!tile2.includes('轮换'), tile2);

/* 结算一场杯赛（按定位自动出场），检查该项的历史对战表被写入 */
err=null;
try{ run(`cupPlayWeek(null,G); renderCupCompPanel('${liveId}');`); }catch(e){ err=e.message; }
ok('杯赛结算 + 面板刷新无异常', !err, err||'');
const logHtml=els['cup-'+liveId+'-log']?els['cup-'+liveId+'-log'].innerHTML:'';
ok('历史对战表写入本场记录（season-table）',
  logHtml.includes('season-table')&&logHtml.includes('<tr>'), `${logHtml.length} 字符`);
ok('历史对战表只含本项赛事（不混入别项）',
  !logHtml.includes('足总杯')||liveId==='fa', `live=${liveId}`);

/* 无杯赛周：选项退回进度摘要（不再 live） */
run(`
  let g2=0;
  while(cupWeekPreview(G)&&viewRound<38&&g2<40){
    g2++;
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++; applyWeekResult(m,3);
    if(G.pendingReport) G.pendingReport=null;
  }
  renderCupTile();
`);
const anyLive=['fa','lc','shield'].some(id=>els['comp-cup-'+id]&&els['comp-cup-'+id]._cls.has('live'));
ok('无杯赛周选项不再 live', !anyLive);
const faStatus3=els['comp-fa-status']?els['comp-fa-status'].textContent:'';
ok('无杯赛周选项显示进度摘要', faStatus3.length>0, faStatus3);

/* ---------- 3. 四条周循环都插入了杯赛 ---------- */
const stripComments=s=>s.replace(/\/\*[\s\S]*?\*\//g,'');
const uiClean=stripComments(ui);
const bodyOf=(name)=>{
  const i=uiClean.indexOf('function '+name+'(');
  if(i<0) return '';
  let d=0,started=false;
  for(let j=i;j<uiClean.length;j++){
    if(uiClean[j]==='{'){d++;started=true;}
    else if(uiClean[j]==='}'){d--; if(started&&d===0) return uiClean.slice(i,j+1);}
  }
  return '';
};
[['doWeek','playTrainingCinematic'],['playMatch','cupWeekPreview'],
 ['runSimSeason','cupPlayWeek'],['endSeason','cupPlayWeek']].forEach(([fn,token])=>{
  ok(`${fn} 已接入杯赛`, bodyOf(fn).includes(token));
});
/* 1203.9：模拟赛季杯赛出场按定位（不再按杯赛态度）+ 关键战前停下 */
ok('runSimSeason 杯赛按定位自动出场', bodyOf('runSimSeason').includes('cupPlayWeek(null'));
ok('runSimSeason 关键战前停下', bodyOf('runSimSeason').includes('keyMatchOf')&&bodyOf('runSimSeason').includes('plan.stop'));
/* 1203.2：模拟赛季逐轮动画 + 延迟 + 跳过 */
const simBody=bodyOf('runSimSeason');
ok('runSimSeason 接入过场层 sim-cine', simBody.includes('sim-cine'));
ok('runSimSeason 逐轮延迟（simWait）', simBody.includes('await simWait'));
ok('runSimSeason 写入结果行（simCineRow）', simBody.includes('simCineRow'));
/* 1203.11：杯赛行个人产出与联赛行同口径（球/助 + 评分，未登场明说） */
ok('模拟杯赛行带评分（与联赛行同口径）',
  simBody.includes('cm.rating.toFixed(1)')&&simBody.includes('未登场'));
/* 1203.14：速度模型从「布尔归零」改成「倍率」。
   玩家原话：「跳过动画现在应该做成两个按钮：加速（播放速度X2）和回到游戏。
   同时把播放速率调低一点」。这里锁住三件事：
     ① 倍率模型（ms/simSpeed），不再是 simFast?Promise.resolve()
     ② 基础时长比 1203.11 更长（调慢），且 ×2 后不快于旧常速太多
     ③ 退出走令牌作废，且退出分支绝不调 endSeason */
ok('速度是倍率模型（ms/simSpeed）',
  uiClean.includes('ms/simSpeed')&&!uiClean.includes('simFast?Promise.resolve()'));
ok('加速只在 1↔2 两档切换', uiClean.includes('simSpeed=simSpeed>1?1:2'));
ok('加速按钮同步文案与按下态',
  uiClean.includes("b.classList.toggle('on',simSpeed>1)")&&uiClean.includes('恢复常速'));
ok('旧的单按钮跳过已移除', !html.includes('id="sim-skip"')&&!uiClean.includes("$('#sim-skip')"));
{
  const num=n=>{const m=uiClean.match(new RegExp('const SIM_T_'+n+'=(\\d+)'));return m?+m[1]:0;};
  const now={CUP:num('CUP'),CHAMP:num('CHAMP'),LEAGUE:num('LEAGUE'),KEY:num('KEY'),TAIL:num('TAIL')};
  const old={CUP:560,CHAMP:1500,LEAGUE:620,KEY:900,TAIL:650};
  ok('基础节奏比 1203.11 更慢', Object.keys(now).every(k=>now[k]>old[k]),
    Object.keys(now).map(k=>`${k} ${old[k]}→${now[k]}`).join(' '));
  ok('×2 后不快于旧常速的 0.6 倍（加速仍看得清）',
    Object.keys(now).every(k=>now[k]/2>=old[k]*0.6));
  ok('联赛行常速 ≥800ms（够读完比分+个人数据）', now.LEAGUE>=800, `${now.LEAGUE}ms`);
}
ok('回到游戏走令牌作废（requestSimExit）',
  uiClean.includes('function requestSimExit')&&uiClean.includes('simCineToken++'));
ok('两个按钮都绑定了 onclick',
  simBody.includes("$('#sim-speed')")&&simBody.includes("$('#sim-exit')"));
{
  /* 退出分支必须在 endSeason 之前 return —— 否则「回到游戏」
     反而把剩下的轮次一次性自动踢完，等于替玩家把赛季做完了。 */
  const iUser=simBody.indexOf("exitReason==='user'");
  const iEnd=simBody.lastIndexOf('endSeason()');
  ok('玩家中途退出不触发赛季结算', iUser>0&&iEnd>iUser&&simBody.slice(iUser,iEnd).includes('return'));
}
/* 四种结束原因：null=跑满 / key=关键战 / user=玩家接管 / stale=被新模拟顶掉。
   令牌作废时必须按本轮闭包 exitReq 分流 user 与 stale ——
   读全局 #sim-exit.disabled 会被新一轮重置，导致旧循环误判（见 sim-controls 套件）。 */
ok('退出区分四种原因（跑满/关键战/玩家/被顶掉）',
  simBody.includes('let exitReason=null')&&simBody.includes("exitReason=exitReq.asked?'user':'stale'")
  &&simBody.includes("'key'")&&simBody.includes("exitReason==='user'"));
ok('退出意图存本轮闭包（不读共享 DOM）',
  simBody.includes('const exitReq={asked:false}')&&simBody.includes('exitReq.asked=true'));
ok('被新模拟顶掉时静默退场（不收层不存档）',
  simBody.includes("if(exitReason==='stale') return;"));
ok('ESC 等价于回到游戏', uiClean.includes("if(top.id==='sim-cine')")&&uiClean.includes("$('#sim-exit')"));
ok('点遮罩不再误触发速度/退出', /if\(ov\.id==='sim-cine'\) return;/.test(uiClean));
/* 1203.10：赛事中心单格入口，面板与数据面板同构，三项杯赛各自独立 */
ok('主界面赛事中心格指向 ov-comps', html.includes('data-panel="ov-comps"'));
ok('主界面不再有三个杯赛小格', !html.includes('id="cup-tiles"'));
ok('赛事中心含联赛卡与三杯赛卡', html.includes('comp-card league')&&html.includes('comp-cups'));
ok('三项杯赛各有独立 overlay',
  ['fa','lc','shield'].every(id=>html.includes(`id="ov-cup-${id}"`)));
ok('混排的旧杯赛面板已移除', !html.includes('id="ov-cup"')&&!ui.includes('function renderCupPanel'));
ok('杯赛卡点击路由到各自面板', ui.includes("openPanel('ov-cup-'+id,{from:'ov-comps'})"));
/* 1203.11：子面板压一层而非换一层 —— 关它回到赛事中心，不是全关 */
ok('杯赛/联赛卡带来源打开（父面板保留）',
  ui.includes("openPanel('ov-cup-'+id,{from:'ov-comps'})")
  &&ui.includes("openPanel('ov-league',{from:'ov-comps'})"));
ok('关闭按钮走 dismissPanel（可返回上一层）',
  ui.includes('b.onclick=()=>dismissPanel(b.dataset.close)'));
ok('ESC 与点遮罩同样走 dismissPanel',
  (ui.match(/dismissPanel\(/g)||[]).length>=4);
ok('返回态样式已定义', css.includes('.panel-close.back'));
ok('openPanel 路由三项杯赛面板',
  ['fa','lc','shield'].every(id=>ui.includes(`id==='ov-cup-${id}'`)));
ok('每项面板都有对阵情况与最近 5 场',
  ['fa','lc','shield'].every(id=>html.includes(`id="cup-${id}-duel"`)&&html.includes(`id="cup-${id}-log"`)));
/* 1203.9：杯赛结束后从后一天续播训练日历到联赛日（不再停住） */
ok('closeMatchLayer 杯赛后续播训练日历', bodyOf('closeMatchLayer').includes('pendingCupSettle')
  &&bodyOf('closeMatchLayer').includes('playTrainingCinematic')
  &&bodyOf('closeMatchLayer').includes('resumeFrom'));
ok('closeMatchLayer 杯赛后不直接续踢联赛', !/setTimeout\(\(\)=>\{[^}]*playMatch/.test(bodyOf('closeMatchLayer')));

/* ---------- 1203.11：社区盾揭幕战（联赛第一场之前） ----------
   玩家原话：「社区盾杯有一个问题，这个是在联赛第一场之前发生的，
   对应调整一下逻辑。」这里守三条：动画能在揭幕周开打、模拟不会把
   揭幕周和联赛第 1 周压成一周、各处文案不写「第 0 周」。 */
const cineBody=bodyOf('playTrainingCinematic');
ok('训练过场揭幕周也能开打（开打条件带 shield）',
  cineBody.includes('(dbl||shield)')&&cineBody.includes("raw==='cup'"),
  cineBody.includes('(dbl||shield)')?'(dbl||shield)':'缺 shield 分支');
ok('训练过场标题区分揭幕周（不写第 1 轮）',
  cineBody.includes('揭幕周')&&cineBody.includes('opts.title'));
ok('doWeek 把揭幕周状态锁进过场', bodyOf('doWeek').includes('shield:shieldPending(G)'));
ok('doWeek 抽签已播标记用 cupWeekNow（揭幕周与首轮不串）',
  bodyOf('doWeek').includes('const week=cupWeekNow(G)'));
const simClean=bodyOf('runSimSeason');
ok('模拟主循环识别揭幕周并单独走一轮',
  simClean.includes('shieldPending(G)')&&simClean.includes('if(shieldWk)'));
ok('模拟训练排在杯赛之前（否则杯赛消耗被整周恢复抹掉）',
  simClean.indexOf('doTraining(line')<simClean.indexOf('cupPlayWeek(null'),
  `train@${simClean.indexOf('doTraining(line')} cup@${simClean.indexOf('cupPlayWeek(null')}`);
ok('模拟揭幕周标题不写第 0 轮', bodyOf('simCineHead').includes('揭幕周'));
ok('endSeason 揭幕周单独走一轮且训练先行',
  bodyOf('endSeason').includes('if(shieldWk) continue')
  &&bodyOf('endSeason').indexOf('doTraining(')<bodyOf('endSeason').indexOf('cupPlayWeek('));
ok('playCupMatch 锁定揭幕周快照（续播到周日而非联赛日）',
  bodyOf('playCupMatch').includes('shield?SHIELD_MATCH_DAY+1:CUP_MATCH_DAY+1'));
ok('playCupMatch 揭幕周自动模式不立刻续踢联赛',
  bodyOf('playCupMatch').includes('auto && !shield'));
ok('closeMatchLayer 揭幕周只点亮周日收尾',
  bodyOf('closeMatchLayer').includes('weekSnap.shield')
  &&bodyOf('closeMatchLayer').includes('resumeFrom:SHIELD_MATCH_DAY+1'));
ok('赛程格揭幕周改写对手与难度（不显示联赛对手）',
  bodyOf('renderFixtureTile').includes('cupTileDifficulty')
  &&bodyOf('renderFixtureTile').includes("'揭幕战'"));
ok('训练面板揭幕周说明不写一周双赛',
  bodyOf('renderTrainUI').includes('揭幕周')&&bodyOf('renderTrainUI').includes('shieldWk'));
ok('杯赛周次文案统一走 cupWeekLabel（不写第 0 周）',
  ui.includes('function cupWeekLabel')&&!ui.includes('第 ${c.nextWeek} 周'));
ok('cupWeekNow / shieldPending 引擎接口存在',
  run('typeof cupWeekNow')==='function'&&run('typeof shieldPending')==='function');
ok('weekTrained 区分揭幕周与联赛首轮', run('typeof weekTrained')==='function');
/* 加时/点球拍有渲染分支 */
['etStart','etGoal','etEnd','pens'].forEach(t=>{
  ok(`转播层渲染 ${t} 拍`, uiClean.includes(`b.type==='${t}'`));
});
/* 成绩单有杯赛行 */
ok('成绩单包含杯赛战绩行', uiClean.includes("k:'杯赛战绩'"));

/* ---------- 4. 端到端：真实跑一遍异步 runSimSeason（测试极速通道） ---------- */
(async()=>{
  let e2eErr=null;
  try{
    run(`
      newGame('模拟冒烟','前锋','youth','none','poacher','none',20261203);
      G.roleId='key'; G.attr.stamina=16; G.fitness=fitMax(G);
      fixtures=genFixture(G); viewRound=0;
      G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]}; G.planRound=0;
    `);
    /* 1203.14：simTestNoWait=true 是测试专用极速通道（simWait 直接 resolve），
       逐轮逻辑全走但不真等。不再借用玩家可见的加速档 —— 那只有 1×/2×，
       跑满一季仍要十几秒，而且会把「加速」的语义混进测试。 */
    await run('simTestNoWait=true; runSimSeason(normalizeSimPlan({stop:false}))');
    /* 等收尾定时器（toast 链）落定 */
    await new Promise(r=>setTimeout(r,120));
  }catch(e){ e2eErr=e.message; }
  ok('runSimSeason 端到端无异常', !e2eErr, e2eErr||'');
  const vr=run('viewRound'), flen=run('fixtures.length');
  ok('模拟跑满全部轮次', vr>=flen, `${vr}/${flen}`);
  const feedN=els['sim-feed']?els['sim-feed'].children.length:0;
  ok('过场层写入了结果行', feedN>0, `${feedN} 行`);
  const cineShown=els['sim-cine']&&els['sim-cine']._cls.has('show');
  ok('模拟结束后过场层已收起', !cineShown);

  /* ---------- 5. 端到端：已安排杯赛出场 → 训练过场（双赛周日历） ----------
     回归 1203.3b：双赛周分支里 const cal=weekCalendar(...) 遮蔽外层
     日历容器 $('#tc-cal')，cal.appendChild 调到数组上 → 点「继续」抛错。
     这里真实 await 一遍过场，确认 7 天日历建得出来、已安排不再弹选择面板。 */
  let cineErr=null;
  try{
    run(`
      newGame('过场冒烟','前锋','youth','none','poacher','none',31337);
      G.roleId='key'; G.attr.stamina=15; G.fitness=fitMax(G);
      fixtures=genFixture(G); viewRound=0;
      let g3=0;
      while(!cupPendingThisWeek(G)&&viewRound<38&&g3<40){
        g3++;
        doTraining('body','basic',3,[]);
        prepareMatchFitness();
        const fx=fixtures[viewRound];
        const m=simMatch(G,fx.opp,fx.home,'normal');
        viewRound++; applyWeekResult(m,3);
        if(G.pendingReport) G.pendingReport=null;
      }
      G.roundTrained=-1;
    `);
    await run('playTrainingCinematic(3,{autoMatch:false})');
  }catch(e){ cineErr=e.message; }
  ok('双赛周训练过场无异常（cal 遮蔽回归）', !cineErr, cineErr||'');
  const tcKids=els['tc-cal']?els['tc-cal'].children.length:0;
  ok('双赛周过场建出 7 天日历', tcKids===7, `${tcKids} 格`);
  const cupCell=els['tc-cal']&&els['tc-cal'].children.some(c=>c._cls.has('cupday'));
  ok('过场日历标出杯赛日', !!cupCell);
  const ovCupShown=['fa','lc','shield'].some(id=>els['ov-cup-'+id]&&els['ov-cup-'+id]._cls.has('show'));
  ok('过场不再弹杯赛面板（出场按定位自动）', !ovCupShown);

  /* ---------- 6. 1203.11 端到端：真踢一遍揭幕周 ----------
     构造有社区盾资格的开局（玩家 = 英超 CA 榜首那家），
     真调渲染函数 + 真跑过场 + 真跑模拟，验证揭幕周在联赛首轮之前。 */
  /* 注意：必须包 IIFE：vm 上下文是全局作用域，裸 const pl/topIdx
     第二次 run 同一段代码会抛「Identifier 'pl' has already been declared」。 */
  const mkShield=`(function(){
    newGame('揭幕冒烟','前锋','hometown','none','poacher','none',5);
    G.clubTier=1;
    const pl=LEAGUE_TIERS.find(t=>t.id===1);
    const topIdx=pl.clubs.findIndex(c=>c.name===pl.clubs.slice().sort((a,b)=>b.ca-a.ca)[0].name);
    G.clubIdx=topIdx;
    G.league=createLeague(1,topIdx,null,calcCA(G));
    G.clubName=G.league.teams[topIdx].name;
    G.roleId='key'; G.attr.stamina=17;
    initCups(G); G.shieldDone=false;
    G.doubleWeekCache=-1; G.doubleWeekValue=false;
    G.fitness=fitMax(G);
    fixtures=genFixture(G); viewRound=0;
    G.trainPlan={line:'tech',nature:'basic',days:5,picks:[]}; G.planRound=0;
  })()`;
  let shErr=null;
  try{
    run(mkShield);
    run('renderAll(); renderTrainUI(); renderFixturePanel(); renderCupTile(); renderCupCompPanel("shield");');
  }catch(e){ shErr=e.message; }
  ok('揭幕周渲染全链路无异常', !shErr, shErr||'');
  const shFxOpp=els['tile-fx-opp']?els['tile-fx-opp'].textContent:'';
  const shFxRound=els['tile-fx-round']?els['tile-fx-round'].textContent:'';
  const shCupOpp=run('(cupWeekSummary(G)||{}).opp')||'';
  ok('揭幕周赛程格写「揭幕战」+ 社区盾对手（不是联赛第 1 轮对手）',
    shFxRound==='揭幕战'&&shFxOpp===shCupOpp&&shFxOpp.length>0,
    `round=${shFxRound} opp=${shFxOpp}`);
  const shTrainWeek=els['train-week']?els['train-week'].textContent:'';
  ok('训练面板标题写揭幕周（不写第 1 轮赛前）',
    shTrainWeek.includes('揭幕周')&&!shTrainWeek.includes('第 1 轮'), shTrainWeek);
  const shCapNote=els['train-cap-note']?els['train-cap-note'].innerHTML:'';
  ok('揭幕周训练说明给 5 天上限、不说一周双赛',
    shCapNote.includes('揭幕周')&&shCapNote.includes('5 天')&&!shCapNote.includes('一周双赛'),
    shCapNote.slice(0,70));
  const shTwc=els['train-week-cal']?els['train-week-cal'].innerHTML:'';
  ok('揭幕周训练日历：周六揭幕战、本周无联赛日',
    shTwc.includes('揭幕战')&&!shTwc.includes('联赛日'), shTwc.slice(0,80));
  const shDuel=els['cup-shield-duel']?els['cup-shield-duel'].innerHTML:'';
  ok('社区盾面板写揭幕周周六、训练上限 5 天',
    shDuel.includes('揭幕周')&&shDuel.includes('5 天')&&!shDuel.includes('第 0 周'),
    shDuel.slice(0,90));
  const shCalNote=els['fx-cal-note']?els['fx-cal-note'].innerHTML:'';
  ok('赛程面板揭幕周说明（联赛下周才开打）',
    shCalNote.includes('揭幕周')&&shCalNote.includes('下周'), shCalNote.slice(0,70));
  const shNextWeek=els['fx-nextweek']?els['fx-nextweek'].innerHTML:'';
  ok('揭幕周的下周预告指向联赛第 1 轮',
    shNextWeek.includes('第 1 轮'), shNextWeek.slice(0,90));

  /* 真跑一遍揭幕周训练过场：周六那格必须触发开打（autoMatch:true） */
  let shCineErr=null;
  try{
    run(mkShield);
    run("doTraining('tech','basic',5,[]);");
    await run('playTrainingCinematic(5,{autoMatch:true,double:false,shield:true,weekNo:1})');
  }catch(e){ shCineErr=e.message; }
  ok('揭幕周训练过场无异常', !shCineErr, shCineErr||'');
  const shTcKids=els['tc-cal']?els['tc-cal'].children.length:0;
  ok('揭幕周过场建出 7 天日历', shTcKids===7, `${shTcKids} 格`);
  const shTcTitle=els['tc-title']?els['tc-title'].textContent:'';
  ok('揭幕周过场标题写揭幕周', shTcTitle.includes('揭幕周'), shTcTitle);
  /* 过场播到周六开打 → 社区盾已结算（shieldDone），且联赛还没踢 */
  const shDone=run('G.shieldDone===true');
  const shVR=run('viewRound');
  ok('揭幕周过场真的开打了社区盾（结算后 viewRound 仍 0）',
    shDone===true&&shVR===0, `shieldDone=${shDone} viewRound=${shVR}`);
  const shCupApps=run('G.seasonStats.cupApps||0');
  const shLgApps=run('G.seasonStats.apps||0');
  ok('揭幕战计入杯赛出场、不算联赛出场', shCupApps===1&&shLgApps===1,
    `cup=${shCupApps} total=${shLgApps}`);

  /* 关层续播：揭幕战播完只点亮周日休息日，不能跳到联赛日。
     先把转播层跳过（skipMatchPlayback → renderFinal），再 closeMatchLayer。 */
  let shCloseErr=null;
  try{
    run(mkShield);
    run("doTraining('tech','basic',5,[]);");
    await run('playTrainingCinematic(5,{autoMatch:true,double:false,shield:true,weekNo:1})');
    run('skipMatchPlayback();');
    const finalHtml=els['match-lines']?els['match-lines'].innerHTML:'';
    ok('揭幕战转播结论写「夺冠/晋级/出局」而不是联赛胜平负',
      /夺冠|晋级|出局/.test(finalHtml), finalHtml.slice(0,60));
    run('closeMatchLayer();');
    await new Promise(r=>setTimeout(r,600));
  }catch(e){ shCloseErr=e.message; }
  ok('揭幕战关层续播无异常', !shCloseErr, shCloseErr||'');
  const shAfterVR=run('viewRound');
  ok('揭幕战关层后仍停在联赛第 1 轮之前（viewRound=0）', shAfterVR===0, `viewRound=${shAfterVR}`);
  const shTcTitle2=els['tc-title']?els['tc-title'].textContent:'';
  ok('揭幕战续播标题仍是揭幕周（不是第 1 轮）',
    shTcTitle2.includes('揭幕周'), shTcTitle2);
  const shOnCells=els['tc-cal']?els['tc-cal'].children.filter(c=>c._cls.has('on')).length:0;
  ok('揭幕战续播把整周点亮收尾（7 格全亮）', shOnCells===7, `${shOnCells} 格已亮`);
  const shRecRound=run('G.cupRecoveredRound');
  ok('揭幕周不写 cupRecoveredRound（避免联赛首轮跳过纯恢复）',
    shRecRound===-1, `cupRecoveredRound=${shRecRound}`);

  /* 真跑一遍模拟：揭幕周必须是独立一轮，社区盾先于联赛第 1 轮 */
  let shSimErr=null;
  try{
    run(mkShield);
    await run('simTestNoWait=true; runSimSeason(normalizeSimPlan({stop:false}))');
    await new Promise(r=>setTimeout(r,120));
  }catch(e){ shSimErr=e.message; }
  ok('含揭幕周的模拟赛季端到端无异常', !shSimErr, shSimErr||'');
  const shSimVR=run('viewRound'), shSimLen=run('fixtures.length');
  ok('含揭幕周的模拟跑满全部联赛轮次', shSimVR>=shSimLen, `${shSimVR}/${shSimLen}`);
  const shSimCupApps=run('G.seasonStats.cupApps||0');
  const shSimShieldLog=run('(G.cupLog.filter(x=>x.cup==="shield")[0]||{}).week');
  ok('模拟里社区盾记 week 0 且真的踢了',
    shSimCupApps>=1&&shSimShieldLog===0, `cupApps=${shSimCupApps} week=${shSimShieldLog}`);
  const shSimLgRounds=run('G.league.round');
  ok('模拟里联赛轮次没被揭幕周吃掉（38 轮照常）',
    shSimLgRounds>=shSimLen, `league.round=${shSimLgRounds}`);

  console.log(`\n== cup-ui: ${pass} passed, ${fail} failed ==`);
  process.exit(fail?1:0);
})();