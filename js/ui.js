/* ============================================================
   足球人生 · UI 交互层
   ------------------------------------------------------------
   负责：DOM 绑定、面板开关、渲染、Toast、比赛逐步播放、存档槽。
   依赖：js/data.js 中的配置、js/engine.js 暴露的全局函数与 G。
   ============================================================ */
'use strict';

const $=s=>document.querySelector(s);
const $$=s=>document.querySelectorAll(s);

let toastTimer=null;
let trainLine='tech';     /* 训练方向：body / tech / mind */
let trainNature='basic';  /* 练习性质：basic / focus（1203.5 专精已移除）*/
let trainDays=3;          /* 本周训练天数选择 1~5（1203.5）*/
let trainPicks=[];        /* 专项 / 专精 手动选中的子项 */
let slotMode='load';      /* 存档槽面板模式：load=读取 / replace=替换或放弃 */

/* ============================================================
   Phase D · 队徽统一入口
   ------------------------------------------------------------
   真实队徽：assets/crests/<tier>-<idx>.png（tools/fetch-crests.js
   从 football-logos.cc 下载，粉丝/非商业用途，商标属各俱乐部）。
   兜底：低级别缺失或加载失败时，onerror 给外壳挂 .no-img，
   露出本地生成的风格化盾徽（队名哈希取配色 + 首字），纯 CSS 零依赖。

   两条查找路径：
     · 有 tier+idx（联赛 teams / 杯赛 slim 已透传）→ 直接拼文件名
     · 只有队名（cupLog/matchLog 历史记录）→ CREST_BY_NAME 反查
       （100 队中文名全局唯一，已验证无跨级别重名）

   注意：crestHtml 只产出 HTML 片段，调用方负责插进 innerHTML。
   需要保持 textContent 纯净的元素（如 #tile-fx-opp，测试断言
   纯队名）用兄弟节点挂徽，不要把徽塞进文字元素里。 */
const CREST_BY_NAME={};
LEAGUE_TIERS.forEach(t=>t.clubs.forEach((c,i)=>{ CREST_BY_NAME[c.name]=t.id+'-'+i; }));
/* 1203.19：身份键优先 —— 队对象/摘要里带的 crestKey 是权威来源
   （玩家队升级后 = 出身队徽，AI 队 = 池位）。
   调用口径：crestHtml(tier,idx,name,size,crestKey)。
   有 crestKey 直接用；否则 tier+idx 拼；再否则队名反查；都没有落兜底盾。 */
function crestKeyOf(tier,idx,name,crestKey){
  if(crestKey) return crestKey;
  if(tier!=null&&idx!=null) return tier+'-'+idx;
  return CREST_BY_NAME[name]||null;
}
function crestColors(name){
  let h=0;
  for(let i=0;i<name.length;i++) h=(h*31+name.charCodeAt(i))>>>0;
  const P=[['#d63447','#7e0f1e'],['#1f5fbf','#0d2f6b'],['#1fa75c','#0a5c30'],
    ['#f07300','#8a3d00'],['#7b3fbf','#3d1a6b'],['#0e8a8a','#064d4d'],
    ['#b8860b','#6b4a00'],['#333a4d','#141824']];
  const p=P[h%P.length];
  return {c1:p[0],c2:p[1]};
}
function crestHtml(tier,idx,name,size,crestKey){
  const s=size||18;
  const key=crestKeyOf(tier,idx,name,crestKey);
  const ini=(name||'?').slice(0,1);
  const c=crestColors(name||'');
  /* 1203.19：去掉 loading="lazy" —— 徽只有几 KB~几十 KB，懒加载的
     收益远小于「滚动到才发请求」的首屏空白代价；配合启动预加载，
     所有徽在首次渲染前就进缓存。 */
  const img=key
    ?`<img src="assets/crests/${key}.png" alt="" onerror="this.parentNode.classList.add('no-img');this.remove()">`
    :'';
  return `<span class="crest${key?'':' no-img'}" style="--cs:${s}px;--c1:${c.c1};--c2:${c.c2}">${img}<i class="crest-fb">${ini}</i></span>`;
}
/* 1203.19：启动预加载 —— 100 张徽全部提前进浏览器缓存。
   页面一加载就发请求（不等 DOMContentLoaded 的渲染链），
   玩家开档/读档/进面板时徽已在缓存里，不再「初始化慢」。
   用 Image 对象而非 <link rel=preload>：后者对未立即使用的资源
   会报 console 警告，且 100 条 link 标签污染 head。
   并发交给浏览器（HTTP/1.1 同域 6 连接排队），总量 ~4MB 可接受。 */
let crestPreloaded=false;
let crestIdentityWarmed=null;
function preloadCrests(){
  try{
    const warm=key=>{ const img=new Image(); img.src='assets/crests/'+key+'.png'; };
    if(!crestPreloaded){
      crestPreloaded=true;
      Object.keys(CREST_BY_NAME).forEach(name=>warm(CREST_BY_NAME[name]));
    }
    /* 身份键可能不在名字反查表里（自定义队名/老档迁移键）。
       开档/读档/转会后键会变 —— 每次调用补热当前键，只热一次。 */
    if(typeof G!=='undefined'&&G&&G.clubCrestKey&&G.clubCrestKey!==crestIdentityWarmed){
      crestIdentityWarmed=G.clubCrestKey;
      warm(G.clubCrestKey);
    }
  }catch(e){ /* 预加载失败不影响功能：渲染时仍会正常请求 */ }
}
/* 脚本一执行就预热（ui.js 在 body 末尾，DOM 已就绪）——
   不等 DOMContentLoaded 的绑定链，开档面板亮出来时徽已在路上。
   typeof Image 守卫：vm 测试桩没有 Image 构造器，跳过即可。 */
if(typeof Image!=='undefined') preloadCrests();

/* 当前训练模块 */
function currentModule(){
  return findTrainModule(trainLine,trainNature)||findTrainModule('tech','basic');
}
/* 把 picks 修正到合法状态：数量必须等于该性质的 picks 数 */
function normalizePicks(){
  const module=currentModule();
  const keys=lineAttrs(module.line);
  const need=Math.min(module.picks,keys.length);
  trainPicks=trainPicks.filter(k=>keys.indexOf(k)>=0);
  if(trainPicks.length>need) trainPicks=trainPicks.slice(0,need);
  if(trainPicks.length<need){
    const w=weightsOf(G);
    const sorted=keys.slice().sort((a,b)=>(w[b]||0)-(w[a]||0));
    sorted.forEach(k=>{ if(trainPicks.length<need && trainPicks.indexOf(k)<0) trainPicks.push(k); });
  }
  return trainPicks;
}
/* 该位置在这条线里有哪些属性（没有则该方向不可选） */
function lineAttrs(lineId){
  if(!G) return [];
  return (ATTRS_BY_POS[G.position]||[]).filter(k=>ATTR_DOMAIN[k]===lineId);
}

/* 比赛播放状态 */
let matchToken=0;
let matchState=null;

/* 错误兜底：任何报错都弹 toast，避免"点了没反应" */
window.onerror=function(msg,src,line){
  try{ toast('脚本错误: '+msg+' @line '+line); }catch(e){}
};

/* ---------- 初始化 ---------- */
document.addEventListener('DOMContentLoaded',()=>{
  preloadCrests();   /* 读档/开档后再补一次：身份键徽（自定义队名）此时才确定 */
  importLegacySave();
  bindCreate();
  bindPanels();
  bindActions();
  bindOffseason();
  bindSlots();
  bindDemoteUI();
  bindSimSeason();
  $('#btn-match-close').onclick=()=>{
    if(matchState && matchState.playing){
      /* 半场选择阶段按钮显示「确认」：点它是交战术，不是跳过整场。
         halfConfirm 只在这一屏存在，resolve 后立刻置空。 */
      if(matchState.halfConfirm){ matchState.halfConfirm(); return; }
      skipMatchPlayback();
    }
    else closeMatchLayer();
  };
  const againBtn=$('#btn-again');
  if(againBtn) againBtn.onclick=()=>location.reload();
  refreshMenuButtons();
  /* 退出（关闭/刷新）时自动保存当前存档槽 */
  window.addEventListener('beforeunload',()=>{
    /* 比赛播放中途刷新：先把这场按当前版本结算，避免 viewRound 已自增、
       比赛数据却没入账（读档后会少一场）。 */
    if(pendingSettle && matchState){
      const ps=pendingSettle; pendingSettle=null;
      settleMatchWith(matchState.m, ps.daysTrained, ps.fx, ps.roundNo, ps.km);
    }
    if(G && G.saveSlot!=null) saveChecked(G.saveSlot);
  });
});

/* ============================================================
   1205.12 F2：弹层「视觉栈顶」判定 + 焦点管理
   ------------------------------------------------------------
   病因（tools/_probe-f2b-120512.js 实测复现，生产零改动）：
   旧 Esc/遮罩用 `shown[shown.length-1]` 取栈顶 —— 那是 **DOM 顺序**，
   而 z-index 是手工排布的，两者不一致：
     inj-layer   z58  dom4      board-layer z58  dom5
     sim-cine    z56  dom7      confirm-layer z70 dom8
     train-cine  z55  dom9      其余 30 层 z50
   35 个 overlay 两两组合 595 组，**133 组 Esc 会作用错层**。三条真实路径：
     ① 存档槽(dom34) 点删除 → openConfirm(dom8,z70)：确认框视觉在最上，
        Esc 却收走存档槽 → 玩家对着一个孤立的确认框（背景空了）。
     ② 转会市场(dom32) / 话语权(dom33) 上弹确认框：同上。
     ③ 模拟过场(dom7,z56) 中弹队医报告(dom4,z58)：Esc 取到 sim-cine，
        触发「退出模拟」而不是「知道了」—— 玩家想关报告却结束了整段模拟。
        这正是 1205.0d 那次死锁热修只抬 z-index 没治根因留下的尾巴。
   对照组（ov-train dom1 + confirm dom8）DOM 顺序恰好与 z 一致 → 正确，
   所以这个 bug 只在部分路径出现，不是必现，难被手工测出来。

   手法（owner 裁决「只修栈顶判定 + 焦点/aria」）：
   新增 layerTop() 按 **computed z-index 优先、同 z 时 DOM 靠后者在上**
   计算真实视觉栈顶（CSS 层叠规范），Esc 与遮罩共用它。
   **35 个弹层的开关散点一处不动**，引擎零改动 —— 最小爆炸半径。
   z-index 手工排布本身也不动（它是 1205.0d/1205.1 两次热修的产物，
   语义正确：确认框永远最上、报告压过过场），错的只是「谁来读它」。

   焦点（U2 顺路）：打开弹层把焦点移入首个可聚焦元素，关闭归还给
   打开前的 activeElement。toast 加 aria-live 让读屏能听到。
   ============================================================ */
/* 真实视觉栈顶：z 大者在上；同 z 时 DOM 靠后者在上（CSS 层叠顺序）。
   不缓存 z —— getComputedStyle 每次现读，改 CSS 不需要改这里。 */
function layerTop(){
  const shown=[...$$('.overlay.show')];
  if(!shown.length) return null;
  const zOf=el=>{
    const v=parseInt(getComputedStyle(el).zIndex,10);
    return isFinite(v)?v:0;
  };
  let top=shown[0],tz=zOf(top);
  for(let i=1;i<shown.length;i++){
    const z=zOf(shown[i]);
    /* shown 已是 DOM 顺序，故「>=」天然实现「同 z 时靠后者在上」 */
    if(z>=tz){ top=shown[i]; tz=z; }
  }
  return top;
}
/* 焦点归还表：弹层 id → 打开前的 activeElement。
   只记一层（与 panelFrom 同风格），不做无限历史。 */
const layerReturnFocus={};
function focusIntoLayer(id){
  const el=$('#'+id); if(!el) return;
  const cur=document.activeElement;
  /* 已经在层内就不重复记（避免父子面板互相覆盖归还目标） */
  if(!(cur&&el.contains(cur))) layerReturnFocus[id]=cur;
  const f=el.querySelector('.panel-close,button:not([disabled]),[href],input,select,textarea');
  if(f&&typeof f.focus==='function') f.focus();
}
function focusReturnFrom(id){
  const back=layerReturnFocus[id];
  delete layerReturnFocus[id];
  if(back&&typeof back.focus==='function'&&document.contains(back)) back.focus();
}

/* ---------- 面板开关 ----------
   1203.11：面板来源栈。玩家原话：「点开赛事中心里的联赛，应该可以单独
   关掉联赛的积分榜回到赛事中心，或者右上角变为返回箭头回到赛事中心，
   而不是像现在这样直接全关了」。

   旧版 closePanel('ov-comps') + openPanel('ov-league') 是「换一层」，
   关掉子面板就什么都不剩。现在改成「压一层」：
     openPanel(id,{from:'ov-comps'}) → 记住来源，父面板留在下面（不关）
     子面板右上角 × 变成 ‹ 返回箭头，点它 / ESC / 点遮罩 → 只收起子面板，
     父面板自然露出来（它从来没被关过）。
   栈只记「谁把我打开的」，不做无限历史 —— 玩家要的是「回到上一处」，
   不是浏览器式的前进后退。 */
const panelFrom={};                 /* 子面板 id → 父面板 id */
function panelBackTarget(id){ return panelFrom[id]||null; }
/* 把面板右上角的按钮在「× 关闭」与「‹ 返回」之间切换。
   返回态额外挂 aria-label 与 title，读屏与悬停都能知道它回哪去。 */
function syncPanelCloseBtn(id){
  const el=$('#'+id); if(!el) return;
  const btn=el.querySelector('.panel-close'); if(!btn) return;
  const back=panelBackTarget(id);
  if(back){
    btn.textContent='‹';
    btn.classList.add('back');
    btn.setAttribute('aria-label','返回上一层');
    btn.title='返回上一层';
  }else{
    btn.textContent='×';
    btn.classList.remove('back');
    btn.setAttribute('aria-label','关闭');
    btn.title='关闭';
  }
}
/* 收起最上层面板：有来源就只收自己（父面板露出来），没有就正常关。
   ESC 与点遮罩共用这一条路径，保证三种关法行为一致。 */
function dismissPanel(id){
  const back=panelBackTarget(id);
  closePanel(id);
  if(back){
    delete panelFrom[id];
    const p=$('#'+back);
    /* 父面板正常还在下面亮着；万一被别处关掉了，补开一次 */
    if(p&&!p.classList.contains('show')) openPanel(back);
    else if(p) syncPanelCloseBtn(back);
  }
}
function bindPanels(){
  $$('.tile[data-panel]').forEach(t=>{ t.onclick=()=>openPanel(t.dataset.panel); });
  $$('.panel-close').forEach(b=>{ b.onclick=()=>dismissPanel(b.dataset.close); });
  $('#btn-achv').onclick=()=>openPanel('ov-achv');
  const rpOk=$('#rp-ok'); if(rpOk) rpOk.onclick=()=>closeMonthReport();
  /* 每次打开月报都重置确认回调：赛季训练汇总那次会临时改成「关闭后继续赛季结算」，
     不重置的话下一份普通月报点「知道了」会误触发结算 */
  const _origShowMonthReport=showMonthReport;
  showMonthReport=function(rep){
    if(rpOk) rpOk.onclick=()=>closeMonthReport();
    _origShowMonthReport(rep);
  };
  const reroll=$('#btn-reroll');
  if(reroll) reroll.onclick=()=>{ renderConfirm(); toast('已重新生成属性'); };
  /* 数据面板里的「个人影响」小砖：点开完整内容。
     它嵌在 .panel-body 里，不是 .tile，所以不走 data-panel 那套自动绑定。 */
  const ibBtn=$('#btn-impact-open'); if(ibBtn) ibBtn.onclick=()=>openPanel('ov-impact',{from:'ov-data'});
  $$('.overlay').forEach(ov=>{
    ov.addEventListener('click',e=>{
      if(e.target!==ov) return;
      /* 1205.12 F2：只有关闭「视觉栈顶」那一层才生效。
         真实鼠标点击由浏览器命中测试保证落在 z 最高的层上，这条是
         防御程序化 click / 无障碍工具触发时穿透到下层遮罩。
         与 Esc 共用 layerTop()，三种关法口径一致。 */
      const top=layerTop();
      if(top&&top!==ov) return;
      if(ov.id==='match-layer'){ closeMatchLayer(); return; }
      /* 1203.14：模拟过场点背景不做任何事。
         旧版等价于「跳过动画」（只改速度，无副作用）；现在两个按钮里
         一个是加速、一个是中断，误触背景就替玩家选一个都不合适 ——
         尤其「回到游戏」会结束这次模拟，不该由一次空白点击触发。
         要加速或退出，明确点那两个按钮（或按 ESC 退出）。 */
      if(ov.id==='sim-cine') return;
      /* 1205.0c：队医报告点背景 = 点「知道了」（模拟循环在等这个回调） */
      if(ov.id==='inj-layer'){ const b=$('#inj-ok'); if(b) b.click(); return; }
      /* 1205.1 P3：管理层谈话同理 —— 模拟循环在 await 这个回调 */
      if(ov.id==='board-layer'){ const b=$('#bd-ok'); if(b) b.click(); return; }
      /* 1203.11：有来源的面板只收自己，父面板露出来 */
      dismissPanel(ov.id);
    });
  });
  /* ESC 关闭最上层弹层（此前键盘完全无法关面板）。
     比赛层走 closeMatchLayer（含结算）；其余弹层直接收起。
     confirm-layer 的 ESC 视为「否」，保留 onNo 回调语义。 */
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape') return;
    /* 1205.12 F2：按**视觉栈顶**（computed z-index）取，不是 DOM 顺序。
       旧版 shown[shown.length-1] 在 133/595 组合下会作用错层。 */
    const top=layerTop();
    if(!top) return;
    if(top.id==='match-layer'){ closeMatchLayer(); return; }
    if(top.id==='confirm-layer'){ const no=$('#confirm-no'); if(no) no.click(); return; }
    /* 1203.14：模拟过场的 ESC = 「回到游戏」（键盘上的退出语义）。
         不直接 classList.remove('show') —— 那会留下一个还在跑的循环
         往看不见的层里写行，最后照样弹成绩单。走同一个 requestSimExit，
         让循环自己在检查点退出并存档，屏幕与状态一起干净。 */
    if(top.id==='sim-cine'){ const b=$('#sim-exit'); if(b&&!b.disabled) b.click(); else requestSimExit(); return; }
    /* 1205.0c：队医报告 ESC = 点「知道了」（模拟循环在等这个回调） */
    if(top.id==='inj-layer'){ const b=$('#inj-ok'); if(b) b.click(); return; }
    /* 1205.1 P3：管理层谈话 ESC = 点确认（同一条纪律） */
    if(top.id==='board-layer'){ const b=$('#bd-ok'); if(b) b.click(); return; }
    dismissPanel(top.id);
  });
}
function openPanel(id,opts){
  const el=$('#'+id); if(!el||!G) return;
  /* 1203.11：from = 谁把我打开的。有来源 → 右上角变返回箭头，
     关它只收自己，父面板留在下面。无来源（主界面方格直接点开）→ 正常 ×。 */
  const from=(opts&&opts.from)||null;
  if(from) panelFrom[id]=from;
  else delete panelFrom[id];
  el.classList.add('show');
  syncPanelCloseBtn(id);
  focusIntoLayer(id);                 /* 1205.12 U2：焦点移入 */
  if(id==='ov-attr') renderData();
  else if(id==='ov-train') renderTrainUI();
  else if(id==='ov-data') renderDataPanel();
  else if(id==='ov-career') renderCareer();
  else if(id==='ov-league') renderLeaguePanel();
  else if(id==='ov-fixture') renderFixturePanel();
  else if(id==='ov-impact') renderImpactPanel();
  else if(id==='ov-achv') renderAchv();
  else if(id==='ov-status') renderStatusPanel();
  else if(id==='ov-market') renderMarket();
  else if(id==='ov-comps') renderCupTile();
  /* 1203.10：三项杯赛各自独立面板（不再共用一个混排视图） */
  else if(id==='ov-cup-fa') renderCupCompPanel('fa');
  else if(id==='ov-cup-lc') renderCupCompPanel('lc');
  else if(id==='ov-cup-shield') renderCupCompPanel('shield');
  /* 1205.19 C1：欧洲冠军杯（drama/brutal 专属，无资格时卡片 disabled 点不动） */
  else if(id==='ov-cup-euro') renderCupCompPanel('euro');
  /* 1203.13：休赛期上赛季回顾 */
  else if(id==='ov-review') renderReview();
}
function closePanel(id){
  const el=$('#'+id); if(el) el.classList.remove('show');
  /* 面板关掉后来源作废：下次从主界面直接点开时不该还挂着返回箭头 */
  delete panelFrom[id];
  syncPanelCloseBtn(id);
  focusReturnFrom(id);                /* 1205.12 U2：焦点归还 */
}

/* ============================================================
   角色创建向导（1203.9 重排）：封面（姓名）→ 出身 → 位置 → 场上角色
   → 特点（属性讲解在这一步弹出）→ 定位球任务 → 叙事风格 → 确认生成
   先定出身：起点级别决定你是谁；再定位置与角色：你在场上干什么；
   最后定特点与定位球：你靠什么吃饭。
   ============================================================ */
const wiz={step:0,pos:null,fieldRole:null,origin:null,trait:null,spTask:'taker',narrative:'stable',preview:null};
const WIZ_PAGES=['wp-origin','wp-pos','wp-role','wp-trait','wp-setpiece','wp-narrative','wp-confirm'];
const STEP_LABELS=['选择出身','选择位置','选择角色','选择特点','定位球任务','叙事风格','确认生成'];

/* 三条线的教学文案：说清「这条线在场上管什么」（1203.9 建；弹窗时机在特点步） */
const LINE_GUIDE=[
  {id:'tech', name:'技术', lead:'拿球之后能做什么',
   desc:'传球到不到位、机会能不能把握、定位球开给队友的那一脚有没有威胁——都取决于这一行。想当主罚手刷助攻，这一行就是你的本钱。'},
  {id:'body', name:'身体', lead:'撑不撑得住整场',
   desc:'跑得动多久、对抗吃不吃亏、争顶抢不抢得到——都取决于这一行。想当得分手在禁区里抢点，这一行就是你的本钱。'},
  {id:'mind', name:'精神', lead:'关键时刻怎么选',
   desc:'能不能出现在对的位置、机会来了敢不敢要、压力之下手抖不抖——都取决于这一行。主罚手的落点选择、得分手的起跳时机，都离不开它。'}
];

/* 读取玩家输入的名字（留空则由 newGame 随机生成） */
function readName(){
  const el=$('#inp-name');
  if(!el) return '';
  return String(el.value||'').replace(/\s+/g,'').slice(0,8);
}

function bindCreate(){
  $('#btn-randname').onclick=()=>{
    $('#inp-name').value=pick(FIRST_NAMES)+pick(GIVEN_NAMES);
  };
  $('#btn-start').onclick=()=>{
    /* 不要清空名字：玩家在封面上输入的名字要一路带到开档 */
    wiz.step=0; wiz.pos=null; wiz.fieldRole=null; wiz.origin=null; wiz.trait=null; wiz.spTask='taker'; wiz.narrative=NARRATIVE_DEFAULT; wiz.preview=null; wiz.linesSeen=false;
    switchScreen('create-wizard');
    renderWizard();
  };
  /* 输入框回车直接进入向导 */
  $('#inp-name').addEventListener('keydown',e=>{
    if(e.key==='Enter'){ e.preventDefault(); $('#btn-start').click(); }
  });
  $('#btn-load').onclick=()=>openSlotLayer('load');
  $('#btn-menu').onclick=returnToMenu;

  /* 位置节点：换位置时重置角色选择 */
  $$('.pos-node').forEach(b=>{
    b.onclick=()=>{
      wiz.pos=b.dataset.pos;
      wiz.fieldRole=null;
      $$('.pos-node').forEach(x=>x.classList.toggle('active',x===b));
      renderWizard();
    };
  });
  /* 场上角色 / 出身 / 特点 / 定位球任务列表 */
  $('#role-list').addEventListener('click',e=>{
    const b=e.target.closest('.opt-box'); if(!b) return;
    wiz.fieldRole=b.dataset.id;
    renderWizard();
  });
  $('#origin-list').addEventListener('click',e=>{
    const b=e.target.closest('.opt-box'); if(!b) return;
    wiz.origin=b.dataset.id;
    renderWizard();
  });
  $('#trait-list').addEventListener('click',e=>{
    const b=e.target.closest('.opt-box'); if(!b) return;
    wiz.trait=b.dataset.id;
    renderWizard();
  });
  $('#sp-list').addEventListener('click',e=>{
    const b=e.target.closest('.opt-box'); if(!b) return;
    wiz.spTask=b.dataset.id;
    renderWizard();
  });
  /* 叙事风格（1204.7）：未实装的档位置灰，点击不生效 */
  $('#narr-list').addEventListener('click',e=>{
    const b=e.target.closest('.opt-box'); if(!b) return;
    const cfg=NARRATIVE[b.dataset.id];
    if(!cfg||!cfg.enabled){ toast(`「${cfg?cfg.name:'该风格'}」将在后续版本开放`); return; }
    wiz.narrative=b.dataset.id;
    renderWizard();
  });
  /* 导航 */
  $('#wiz-back').onclick=()=>{
    if(wiz.step===0){ switchScreen('create'); return; }
    wiz.step--; renderWizard();
  };
  $('#wiz-next').onclick=()=>{
    if(!wizNextEnabled()) return;
    if(wiz.step<WIZ_PAGES.length-1){ wiz.step++; renderWizard(); return; }
    /* 确认页点"进入游戏" → 真正开档 */
    try{
      const name=readName();
      /* 用确认页展示的那一份属性正式开档：玩家看到什么，就是什么 */
      if(wiz.preview){
        G=wiz.preview;
        wiz.preview=null;
        G.saveSlot=null;
      }else{
        newGame(name,wiz.pos,wiz.origin,wiz.trait,wiz.fieldRole,wiz.spTask,null,wiz.narrative);
      }
      trainDays=G.trainDays||3;
      if(G.trainLine) trainLine=G.trainLine;
      if(G.trainNature) trainNature=G.trainNature;
      startSeason();
      switchScreen('main');
      renderAll();
      /* 1203.9：开档先来一条签约新闻（报纸号外），再进处境介绍 */
      setTimeout(()=>playDebutNews(),220);
      const slot=emptySlot();
      if(slot!=null){
        G.saveSlot=slot; saveChecked(slot);
        toast(`欢迎来到职业足坛，${G.name}！已存入栏位 ${slot}。`);
      }else{
        toast('存档栏位已满，请选择一个栏位替换，或放弃本次存档。');
        openSlotLayer('replace');
      }
      refreshMenuButtons();
    }catch(e){ toast('创建失败: '+e.message); }
  };
}

function wizNextEnabled(){
  if(wiz.step===0) return !!wiz.origin;
  if(wiz.step===1) return !!wiz.pos;
  if(wiz.step===2) return !!wiz.fieldRole;
  if(wiz.step===3) return !!wiz.trait;
  if(wiz.step===4) return !!wiz.spTask;
  if(wiz.step===5) return !!(NARRATIVE[wiz.narrative]&&NARRATIVE[wiz.narrative].enabled);
  return true;   /* 确认页 */
}

function renderWizard(){
  $('#wiz-step').textContent=`第 ${wiz.step+1} 步 / 共 ${WIZ_PAGES.length} 步 · ${STEP_LABELS[wiz.step]}`;
  WIZ_PAGES.forEach((id,i)=>{ $('#'+id).classList.toggle('active',i===wiz.step); });
  $('#wiz-next').disabled=!wizNextEnabled();
  $('#wiz-next').textContent=wiz.step===WIZ_PAGES.length-1?'进入游戏':'下一步';
  $('#wiz-back').textContent=wiz.step===0?'返回封面':'上一步';

  if(wiz.step===0) renderOriginList();
  if(wiz.step===2) renderRoleList();
  if(wiz.step===3){
    renderTraitList();
    /* 属性讲解归到特点这一步（玩家反馈：原来弹在定位球前，时机不对）——
       三个特点就是三条线的起点加成，先讲清每条线在场上管什么，
       玩家才知道自己该选哪个。每次向导只弹一次，回退再进不重弹。 */
    if(!wiz.linesSeen){ wiz.linesSeen=true; setTimeout(()=>showLineGuide(),160); }
  }
  if(wiz.step===4) renderSpList();
  if(wiz.step===5) renderNarrList();
  if(wiz.step===6) renderConfirm();
}

/* 叙事风格列表（1204.7 建，1205.0 起 stable/drama 可选，brutal 仍置灰）。
   置灰与否**完全由 NARRATIVE[id].enabled 决定**，这里不写死档位名 ——
   P3 解锁 brutal 时只改配置表一处，UI 自动跟上。 */
function renderNarrList(){
  const list=$('#narr-list'); if(!list) return;
  list.innerHTML=NARRATIVE_ORDER.map(id=>{
    const n=NARRATIVE[id];
    const cls='opt-box'+(id===wiz.narrative?' active':'')+(n.enabled?'':' locked');
    return `<button class="${cls}" data-id="${id}"${n.enabled?'':' aria-disabled="true"'}>${n.name}</button>`;
  }).join('');
  const sel=NARRATIVE[wiz.narrative]||NARRATIVE.stable;
  $('#narr-desc').innerHTML=
    `<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b>`
    +`<p>${sel.desc}</p><p class="muted-light">${sel.lead}</p>`
    +(sel.enabled?'':'<p class="muted-light">该风格的玩法正在开发中，本版暂不可选。</p>');
}

function renderRoleList(){
  const list=$('#role-list'); if(!list) return;
  const roles=ROLES_BY_POS[wiz.pos]||[];
  list.innerHTML=roles.map(r=>
    `<button class="opt-box${r.id===wiz.fieldRole?' active':''}" data-id="${r.id}">${r.name}</button>`).join('');
  const sel=roles.find(r=>r.id===wiz.fieldRole);
  $('#role-desc').innerHTML=sel
    ?`<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b><p>${sel.desc}</p>`
    :'<p class="muted-light">在左侧选择一个场上角色，这里会显示详细说明。</p>';
}

function renderOriginList(){
  const list=$('#origin-list');
  list.innerHTML=ORIGIN_OPTIONS.map(o=>
    `<button class="opt-box${o.id===wiz.origin?' active':''}" data-id="${o.id}">${o.name}</button>`).join('');
  const sel=ORIGIN_OPTIONS.find(o=>o.id===wiz.origin);
  /* 1205.6 I3：身份描写下方追加「生涯曲线预期」——把隐性代价变成知情选择。
     curve 是纯展示字段（引擎不消费）；缺失时降级为原描写，不崩不显 undefined。
     文案依据见 data.js ORIGIN_OPTIONS.curve 注释与 tools/_probe-i3-12056.js。 */
  const cv=sel&&sel.curve;
  const curveHtml=cv?`
    <div class="od-curve">
      <b class="od-curve-h">生涯曲线预期 · ${cv.label}</b>
      <p class="od-curve-span">${cv.span}</p>
      <p class="od-curve-peak">${cv.peak}</p>
      <p class="od-curve-cost">代价：${cv.cost}</p>
      <p class="od-curve-note">以上为多赛季模拟的典型区间，实际生涯随你的训练与转会选择浮动。</p>
    </div>`:'';
  $('#origin-desc').innerHTML=sel
    ?`<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b><p>${sel.desc}</p>${curveHtml}`
    :'<p class="muted-light">在左侧选择一个出身，这里会显示详细说明。</p>';
}

function showLineGuide(){
  renderLineGuide();
  const ov=$('#ov-lines');
  if(ov) ov.classList.add('show');
  const ok=$('#btn-lines-ok');
  if(ok) ok.onclick=()=>{ if(ov) ov.classList.remove('show'); };
}

function renderLineGuide(){
  const list=$('#line-list'); if(!list) return;
  if(!wiz.guide) wiz.guide='tech';
  list.innerHTML=LINE_GUIDE.map(g=>
    `<button class="opt-box${g.id===wiz.guide?' active':''}" data-line="${g.id}">${g.name}</button>`).join('');
  list.querySelectorAll('[data-line]').forEach(b=>{
    b.onclick=()=>{ wiz.guide=b.dataset.line; renderLineGuide(); };
  });
  const sel=LINE_GUIDE.find(g=>g.id===wiz.guide);
  $('#line-desc').innerHTML=`
    <p class="lp-lead">${sel.lead}</p>
    <p class="lp-desc">${sel.desc}</p>`;
}

function renderTraitList(){
  const list=$('#trait-list');
  list.innerHTML=TRAIT_OPTIONS.map(t=>
    `<button class="opt-box${t.id===wiz.trait?' active':''}" data-id="${t.id}">${t.name}</button>`).join('');
  const sel=TRAIT_OPTIONS.find(t=>t.id===wiz.trait);
  $('#trait-desc').innerHTML=sel
    ?`<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b><p>${sel.desc}</p>`
    :'<p class="muted-light">在左侧选择一个特点，这里会显示详细说明。</p>';
}

function renderSpList(){
  const list=$('#sp-list'); if(!list) return;
  list.innerHTML=SETPIECE_TASKS.map(t=>
    `<button class="opt-box${t.id===wiz.spTask?' active':''}" data-id="${t.id}">${t.name}</button>`).join('');
  const sel=SETPIECE_TASKS.find(t=>t.id===wiz.spTask);
  $('#sp-desc').innerHTML=sel
    ?`<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b><p>${sel.desc}</p>`
    :'<p class="muted-light">选择你在定位球中的任务。</p>';
}

/* 属性颜色说明弹窗（创建确认页） */
function bindAttrLegend(){
  const btn=$('#btn-attr-legend');
  if(!btn) return;
  btn.onclick=()=>{
    const ov=$('#ov-attr-legend');
    if(ov) ov.classList.add('show');
    const ok=$('#btn-attr-legend-ok');
    if(ok) ok.onclick=()=>{ if(ov) ov.classList.remove('show'); };
  };
}

function renderConfirm(){
  /* 确认页先据当前选择预生成一次属性（每次进入重新随机，最终开档再生成一次） */
  const name=readName();
  const preview=newGame(name,wiz.pos,wiz.origin,wiz.trait,wiz.fieldRole,wiz.spTask,null,wiz.narrative);
  wiz.preview=preview;          /* 确认页展示的这份属性就是最终开档的属性 */
  const groups=ATTR_GROUPS_BY_POS[preview.position]||ATTR_GROUPS_BY_POS['中场'];
  const roleName=(ROLES_BY_POS[preview.position]||[]).find(r=>r.id===preview.fieldRoleId);
  const spName=SETPIECE_TASKS.find(t=>t.id===preview.spTask);
  /* 两级高亮：关键（前二，绿）/ 优势（三~五，黄），与引擎 keyAttrsOf 同一口径 */
  const _ka=keyAttrsOf(preview);
  const keyAttrs=_ka.key, strongAttrs=_ka.strong;
  $('#confirm-card').innerHTML=`
    <div class="cf-head">
      <b>${preview.name}</b>
      <span class="tag t2">${preview.position}</span>
      <span class="cf-sub">${roleName?roleName.name+' · ':''}${ORIGIN_OPTIONS.find(o=>o.id===preview.origin).name} · ${TRAIT_OPTIONS.find(t=>t.id===preview.trait).name}</span>
      <span class="cf-sub">定位球：${spName?spName.name:'—'}</span>
      <span class="cf-sub">叙事风格：${(NARRATIVE[preview.narrative]||NARRATIVE.stable).name}</span>
    </div>
    <div class="cf-club">${clubName(preview.clubTier,preview.clubIdx)} · ${tierName(preview.clubTier)}<button class="cf-legend-btn" id="btn-attr-legend">颜色说明</button></div>
    ${groups.map(g=>`
      <div class="cf-group"><h4>${g.name}</h4>
        <div class="cf-attrs">${g.keys.map(k=>`
          <span class="cf-attr${keyAttrs.indexOf(k)>=0?' key-attr':strongAttrs.indexOf(k)>=0?' strong-attr':''}">${ATTR_LABEL[k]} <b class="${attrClass(preview.attr[k])}">${preview.attr[k]}</b></span>`).join('')}
        </div>
      </div>`).join('')}
`;
  /* 绑定必须在 innerHTML 之后：按钮是动态渲染出来的 */
  bindAttrLegend();
}

/* ---------- 存档槽 ---------- */
/* 1205.12 F3：保存失败不再静默。
   病因：saveGame 失败只 return false，24 个调用点**无一检查** ——
   配额满 / 隐私模式 / 存储被禁时玩家以为存上了，关页面即丢档。
   手法：包一层 saveChecked()，失败给明确 toast + 引导导出备份。
   不改 saveGame 本身（引擎返回值语义一字未动），也不逐点改 24 处调用 ——
   把 toast 挂在这里，调用点改为 saveChecked() 即可，语义等价。 */
let saveWarnedAt=0;
function saveChecked(slot){
  const ok=saveGame(slot);
  if(!ok&&G){
    /* 同一轮里多次失败只提示一次，避免串播刷屏（3 秒节流） */
    const now=Date.now();
    if(now-saveWarnedAt>3000){
      saveWarnedAt=now;
      toast('▲ 存档失败：浏览器存储不可用或已满。\n本局进度没有保存，请在存档面板「导出备份」。');
    }
  }
  return ok;
}
/* 导出：引擎出文本，UI 只做 Blob 下载 */
function doExportSave(slot){
  const text=exportSaveText(slot);
  if(!text){ toast('没有可导出的存档'); return false; }
  let info=null;
  try{ info=JSON.parse(text).save; }catch(e){}
  const nm=(info&&info.name)?String(info.name).replace(/[\\/:*?"<>|]/g,'_'):'save';
  const ss=(info&&info.season)?info.season:1;
  const fname=`足球人生_${nm}_第${ss}赛季.json`;
  try{
    const blob=new Blob([text],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=fname;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('已导出备份：'+fname);
    return true;
  }catch(e){ toast('导出失败：浏览器不支持文件下载'); return false; }
}
/* 导入：先校验 + 预览确认，再落槽。不自动读档（避免覆盖当前进度）。 */
function onImportFile(file){
  if(!file) return;
  const rd=new FileReader();
  rd.onload=()=>{
    const text=String(rd.result||'');
    const chk=inspectSaveText(text);
    if(!chk.ok){
      const why={empty:'文件是空的',badJson:'不是合法的 JSON 文件',
        noSave:'文件里没有存档数据',notSave:'这不是足球人生的存档文件',
        tooNew:'这份存档来自更新的游戏版本，当前版本读不了'}[chk.reason]||'文件无法识别';
      toast('导入失败：'+why);
      return;
    }
    const i=chk.info;
    const target=emptySlot();
    const ask=target
      ? `导入「${i.name}」第 ${i.season} 赛季（${i.age} 岁 · ${i.club}）到栏位 ${target}？`
      : `导入「${i.name}」第 ${i.season} 赛季（${i.age} 岁 · ${i.club}）？\n5 个栏位都满了，需要选一个替换。`;
    openConfirm(ask,()=>{
      if(target){ finishImport(text,target); return; }
      /* 满了 → 进替换模式，选完槽再落盘 */
      pendingImport=text;
      openSlotLayer('replace',true);
      toast('选择一个栏位替换为导入的存档');
    },{yes:'导入',no:'取消',warn:'导入不会自动读档，当前进度不受影响。'});
  };
  rd.onerror=()=>toast('导入失败：文件读取错误');
  rd.readAsText(file);
}
let pendingImport=null;
function finishImport(text,slot){
  const r=importSaveText(text,slot);
  if(!r.ok){
    const why={badSlot:'栏位无效',badJson:'文件已损坏',writeFail:'写入失败：浏览器存储不可用或已满'}[r.reason]||'导入失败';
    toast('导入失败：'+why);
    return false;
  }
  pendingImport=null;
  renderSlotList();
  refreshMenuButtons();
  toast(`已导入到栏位 ${slot}：${r.info.name} 第 ${r.info.season} 赛季`);
  return true;
}
function bindSlotIO(){
  const ex=$('#slot-export'),im=$('#slot-import'),fi=$('#slot-import-file');
  if(ex) ex.onclick=()=>{
    /* 有当前进度就导当前局；否则导第一个非空槽 */
    if(G&&G.saveSlot!=null){ doExportSave(G.saveSlot); return; }
    const s=listSlots().find(x=>!x.empty);
    if(!s){ toast('没有可导出的存档'); return; }
    doExportSave(s.idx);
  };
  if(im&&fi){
    im.onclick=()=>{ fi.value=''; fi.click(); };
    fi.onchange=()=>{ if(fi.files&&fi.files[0]) onImportFile(fi.files[0]); };
  }
}
function bindSlots(){
  $('#slot-discard').onclick=()=>{
    if(G) G.saveSlot=null;
    pendingImport=null;               /* 1205.12 F3：放弃时清掉待导入 */
    $('#slot-layer').classList.remove('show');
    toast('已放弃本次存档，本局进度不会被保存。');
  };
  bindSlotIO();                       /* 1205.12 F3：导出/导入 */
}
function refreshMenuButtons(){
  const b=$('#btn-load'); if(b) b.style.display=hasSave()?'block':'none';
}
function openSlotLayer(mode,keepImport){
  slotMode=mode||'load';
  /* 1205.12 F3：正常开槽（读档/存档满）时清掉待导入，
     避免上一次取消的导入残留到下一次选槽。
     导入流程自己传 keepImport=true —— 不能靠 mode 区分，
     因为「存档满」与「导入选槽」都是 replace（首跑自查）。 */
  if(!keepImport) pendingImport=null;
  $('#slot-title').textContent=slotMode==='replace'?'存档已满 · 选择栏位':'读取存档';
  $('#slot-discard').style.display=slotMode==='replace'?'block':'none';
  renderSlotList();
  $('#slot-layer').classList.add('show');
}
function renderSlotList(){
  const box=$('#slot-list'); if(!box) return;
  const slots=listSlots();
  box.innerHTML=slots.map(s=>{
    if(s.empty){
      return `<div class="slot-card empty" data-idx="${s.idx}">
        <span class="slot-no">栏位 ${s.idx}</span>
        <div class="slot-info"><div class="slot-name">空</div></div>
        <span class="slot-act">${slotMode==='replace'?'存入':'—'}</span>
      </div>`;
    }
    const act=slotMode==='replace'?'替换':'读取';
    const when=s.savedAt?new Date(s.savedAt).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
    return `<div class="slot-card" data-idx="${s.idx}">
      <span class="slot-no">栏位 ${s.idx}</span>
      <div class="slot-info">
        <div class="slot-name">${s.name} <span class="tag t${s.tier||3}">${s.position}</span></div>
        <div class="slot-sub">第 ${s.season} 赛季 · ${s.age} 岁 · ${s.club}${s.retired?' · 已退役':''}${when?' · '+when:''}</div>
      </div>
      <span class="slot-act">${act}</span>
      <button class="slot-del" data-del="${s.idx}" title="删除存档">删除</button>
    </div>`;
  }).join('');
  box.querySelectorAll('.slot-card').forEach(el=>{
    el.onclick=(e)=>{
      if(e.target.closest('.slot-del')) return;   /* 删除按钮单独处理 */
      onSlotPick(parseInt(el.dataset.idx,10));
    };
  });
  box.querySelectorAll('.slot-del').forEach(btn=>{
    btn.onclick=(e)=>{
      e.stopPropagation();
      const idx=parseInt(btn.dataset.del,10);
      openConfirm(`确定删除栏位 ${idx} 的存档？`,()=>{
        localStorage.removeItem(slotKey(idx));
        renderSlotList();
        refreshMenuButtons();
        toast(`栏位 ${idx} 存档已删除。`);
      },{yes:'删除',no:'取消'});
    };
  });
}
function onSlotPick(idx){
  if(slotMode==='load'){
    if(!loadGame(idx)){ toast('该栏位没有存档。'); return; }
    trainDays=G.trainDays||3;
    if(G.trainLine) trainLine=G.trainLine;
    if(G.trainNature) trainNature=G.trainNature;
    $('#slot-layer').classList.remove('show');   /* 读取成功 → 关闭存档窗口 */
    /* 赛程与轮次由 loadGame/restoreSeason 恢复；这里不能再 syncSeason()，
       否则会把 viewRound 归零，读档后从第 1 轮重踢整季。 */
    switchScreen('main');
    renderAll();
    /* 1204.6：退役档读档 = 回看模式。生涯已盖棺定论，不再触发任何
       新赛季路径（旧版会补显休赛期报价，点「继续」就开新赛季）。
       直接弹生涯报告，「回看生涯数据」可进主屏自由浏览各面板。 */
    if(G.retired){
      showRetire([]);
      toast(`已读取栏位 ${idx}：${G.name} 的生涯档案（已退役）。`);
    }else{
      /* 存档里若留有未处理的赛季命运/合同报价，读档后补显 */
      if(Array.isArray(G.offers)&&G.offers.length) setTimeout(()=>showOffseason(),300);
      toast(`已读取栏位 ${idx}：${G.name}，第 ${G.season} 赛季。`);
    }
  }else{
    /* 1205.12 F3：导入落槽优先 —— 栏位满时导入会进 replace 模式，
       此时选槽是「把导入的存档写进去」，不是「把当前进度写进去」。 */
    if(pendingImport){
      const txt=pendingImport;
      openConfirm(`栏位 ${idx} 已有存档，确定用导入的备份替换它？`,()=>{
        if(finishImport(txt,idx)) $('#slot-layer').classList.remove('show');
      },{yes:'替换',no:'取消',warn:'被替换的存档无法恢复。'});
      return;
    }
    /* 替换：把当前进度写入该栏位 */
    if(!G){ toast('当前没有进行中的存档。'); return; }
    saveChecked(idx);
    $('#slot-layer').classList.remove('show');
    toast(`已保存到栏位 ${idx}。`);
  }
  refreshMenuButtons();
}

/* 退回开始菜单（自动保存） */
function returnToMenu(){
  /* 播放中途退出：先用当前版本结算，避免丢一整周 */
  if(pendingSettle && matchState){
    const r=settleMatchWith(matchState.m, pendingSettle.daysTrained, pendingSettle.fx, pendingSettle.roundNo, pendingSettle.km);
    pendingSettle=null;
    if(r.unl && r.unl.length){
      setTimeout(()=>{ toast('成就解锁：'+r.unl.map(u=>u.name).join('、')); },400);
    }
  }
  if(G && G.saveSlot!=null){
    saveChecked(G.saveSlot);
    toast('已保存并返回主菜单。');
  }else{
    toast('已返回主菜单（当前进度未保存）。');
  }
  $$('.overlay').forEach(o=>o.classList.remove('show'));
  refreshMenuButtons();
  switchScreen('create');
}

function startSeason(){
  fixtures=genFixture(G);
  viewRound=0;
  G.offers=[];
  G.roundTrained=-1;
  G.matchLog=[];
  G.lowStreakLog=[];      /* 近 5 场评分窗清零（纯表现驱动定位） */
  G.roleChangeCd=0;
  G.roleTalk=null;
  refreshRole(G);   /* 1202.7：保留现有定位（留队/跨赛季不重置地位） */
}
function syncSeason(){
  fixtures=genFixture(G);
  viewRound=0;
}

/* 真正切换整屏（不是向下滚动） */
function switchScreen(id){
  $$('.screen').forEach(el=>el.classList.remove('active'));
  const el=$('#'+id);
  if(el) el.classList.add('active');
  window.scrollTo(0,0);
  /* v1202.1：切屏后布局变了，方格尺寸要重新量（等下一帧，display 生效后再算） */
  refitTiles();
}

/* ---------- 主操作 ---------- */
function bindActions(){
  $('#train-lines').addEventListener('click',e=>{
    const b=e.target.closest('.cat-btn'); if(!b) return;
    trainLine=b.dataset.line; trainPicks=[]; renderTrainUI();
  });
  $('#train-natures').addEventListener('click',e=>{
    const b=e.target.closest('.cat-btn'); if(!b) return;
    trainNature=b.dataset.nature; trainPicks=[]; renderTrainUI();
  });
  $('#train-picks').addEventListener('click',e=>{
    const b=e.target.closest('.pick-btn'); if(!b) return;
    const k=b.dataset.attr;
    const need=Math.min(currentModule().picks,lineAttrs(currentModule().line).length);
    const i=trainPicks.indexOf(k);
    if(i>=0) trainPicks.splice(i,1);
    else{
      trainPicks.push(k);
      if(trainPicks.length>need) trainPicks.shift();
    }
    renderTrainUI();
  });
  $('#day-row').addEventListener('click',e=>{
    const b=e.target.closest('.int-btn'); if(!b) return;
    trainDays=clamp(parseInt(b.dataset.days,10)||TRAIN_DAYS_DEFAULT,TRAIN_DAYS_MIN,currentTrainCap(G));
    renderTrainUI();
  });

  $('#btn-train').onclick=()=>{
    if(!G||G.retired) return;
    if(viewRound>=fixtures.length){ toast('本赛季已经结束。'); return; }
    /* 只保存安排，不执行训练：真正开练是底部「继续」的时候 */
    G.trainPlan={line:trainLine,nature:trainNature,days:trainDays,picks:normalizePicks().slice()};
    G.trainLine=trainLine; G.trainNature=trainNature; G.trainDays=trainDays;
    G.planRound=viewRound;
    saveChecked(); renderAll();
    toast(`已确认：${currentModule().name} · ${trainDays} 天`);
    closePanel('ov-train');
  };
  $('#btn-continue').onclick=()=>{
    doWeek();
  };
  $('#btn-career').onclick=()=>openPanel('ov-career');

}

/* ---------- 模拟赛季（度假模式） ----------
   弹窗定策略 → runSimSeason 从当前轮次跑到 38 轮 → 月报不弹 →
   停在「赛季训练汇总 + 成绩单」，命运决策仍归玩家。
   策略执行全部在 engine.js（simTrainLine/simTrainDays/simMatchWithPlan），
   UI 只负责编排与展示。1202.7：定位纯表现驱动，不再有意愿选项。 */
/* 1203.21：fit 恒为 focus（体能分配选项已关闭，模拟一律专注比赛）。
   normalizeSimPlan 会强制覆盖，这里的初值只是语义对齐。 */
let ssPick={line:'avg',fit:'focus',half:'normal',stop:true,stopInjury:true};
/* 1205.0d：布尔开关有两个（关键战 stop / 遭遇伤病 stopInjury），
   HTML 里都是 data-v="1"/"0"。集中列出来，新增开关不用再改两处判断。 */
const SS_BOOL_KEYS=['stop','stopInjury'];
function openSimSeason(){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ toast('本赛季已经结束，直接点「继续」看成绩单。'); return; }
  ssPick=normalizeSimPlan(G.simPlan||ssPick);
  $('#ss-range').textContent=`将从第 ${viewRound+1} 轮模拟到第 ${fixtures.length} 轮（共 ${fixtures.length-viewRound} 轮），期间无需操作。`;
  $$('#sim-season-layer .ss-opts').forEach(box=>{
    const key=box.dataset.ss;
    const isBool=SS_BOOL_KEYS.indexOf(key)>=0;
    box.querySelectorAll('.ss-btn').forEach(b=>{
      /* 布尔键：HTML 里 data-v="1"/"0"，显示时转成字符串比较 */
      const cur=isBool?(ssPick[key]?'1':'0'):ssPick[key];
      b.classList.toggle('active',b.dataset.v===cur);
      b.onclick=()=>{
        ssPick[key]=isBool?(b.dataset.v==='1'):b.dataset.v;
        box.querySelectorAll('.ss-btn').forEach(x=>x.classList.toggle('active',x===b));
        /* 1205.13 M4：训练方向会影响反解结果（不同线的 cost 不同），
           改选项就刷新预告，别让面板显示上一次的天数。 */
        if(key==='line') renderSimTrainHint();
      };
    });
  });
  $('#sim-season-layer').classList.add('show');
  renderSimTrainHint();
}
/* 1205.13 M4：模拟设置面板的训练量预告。
   数字来自引擎 simTrainLoadHint（内部调 simTrainDays，与模拟循环同源），
   UI 不重算反解。文案写「按当前体能」——这是当周快照不是整季承诺，
   体能每周都在变，写「本季将练 X 天」是撒谎。 */
function renderSimTrainHint(){
  const el=$('#ss-train-hint');
  if(!el||!G) return;
  const h=(typeof simTrainLoadHint==='function')?simTrainLoadHint(ssPick):null;
  if(!h){ el.style.display='none'; return; }
  el.style.display='';
  const capTxt=h.double?`双赛周上限 ${h.cap} 天`:`本周上限 ${h.cap} 天`;
  el.innerHTML=`按当前体能（${h.fitPct}%），本周约练 <b>${h.days} 天</b>（${capTxt}）。`
    +`体能每周都在变，整季周均可能更低 —— 模拟结束后会给出实际周均。`;
}
function bindSimSeason(){
  const btn=$('#btn-sim-season');
  if(btn) btn.onclick=openSimSeason;
  const cancel=$('#ss-cancel');
  if(cancel) cancel.onclick=()=>$('#sim-season-layer').classList.remove('show');
  const start=$('#ss-start');
  if(start) start.onclick=()=>{
    $('#sim-season-layer').classList.remove('show');
    const plan=normalizeSimPlan(ssPick);
    openConfirm(`按这份目标模拟剩余 ${fixtures.length-viewRound} 轮？`,()=>runSimSeason(plan),{
      sub:'训练/半场全自动执行，定位随表现自动升降，月报不再弹出；成绩单与转会仍由你决定。',
      yes:'开始模拟', no:'再想想'
    });
  };
}
/* 模拟主循环：与 doWeek+playMatch(auto) 同一套结算时序，
   只是训练/定位/战术由策略决定，且月报不弹。
   1203.2：逐轮推进 + 过场动画（sim-cine 层）——每轮亮出
   训练/杯赛/联赛三行结果，适当延迟让玩家看清赛季在走。

   1203.14：速度从「布尔跳过」改成「倍率」。玩家原话：
   「跳过动画现在应该做成两个按钮：加速（播放速度X2）和回到游戏。
     同时把播放速率调低一点，这样想快速过的可以选择加速，
     想中间介入的也可以回到游戏。」
   旧版 simFast 是「延迟归零」—— 按一下整季瞬间刷完，等于放弃观看；
   而且没有中途退出的口子，想接管只能等它跑完或撞上一次关键战。
   现在：
     · simSpeed 是倍率（1 或 2），simWait 按 ms/simSpeed 等待。
       ×2 之后约等于旧版常速，所以「加速」= 老玩家的默认体验，
       不加速 = 新的慢速观看体验，两条路都成立。
     · 回到游戏走「作废令牌」：simCineToken++ 让循环在每个检查点自行退出，
       绝不在结算中途硬断 —— 已入账的轮次一场不丢，未开打的一轮不动。 */
let simSpeed=1;
/* 测试通道：true 时 simWait 直接返回，逐轮逻辑照跑但不真等。
   与 simSpeed 分开 —— 倍率是玩家可见的两档，测试极速不该混进 UI 语义。 */
let simTestNoWait=false;
let simCineToken=0;
/* 1203.14：基础节奏调慢（玩家「把播放速率调低一点」）。
   1203.11 是杯赛 560 / 联赛 620（一季约 25 秒），读一行比分加个人数据
   偏赶；现在整体上调约 45%，一季约 36 秒，一行有足够时间读完。
   ×2 后回到 400/450，比 1203.11 的常速还略快一点 —— 想快进的人不吃亏。
   关键战横幅与收尾定格保留得久一些 —— 那两处是「要玩家做决定」和
   「读最后几行」的时刻，不该跟普通结果行一样快。
   夺冠定格最长：金光扫两遍要 2.2s，停 2100ms 才看得完整（×2 时 1050ms，
   金光仍在扫，但玩家已经选择快进，这是他自己要的取舍）。 */
const SIM_T_CUP=810;      /* 杯赛结果行 */
const SIM_T_CHAMP=2100;   /* 杯赛夺冠：金光扫过 + 停一拍，这是赛季高光 */
const SIM_T_LEAGUE=900;   /* 联赛结果行 */
const SIM_T_INJURY=700;   /* 伤缺行（1205.0c：受伤那一周的过场行，比结果行短） */
const SIM_T_KEY=1300;     /* 关键战横幅（要接管指挥，停久一点） */
const SIM_T_TAIL=950;     /* 收尾定格 */
function simWait(ms){
  if(simTestNoWait) return Promise.resolve();
  return wait(Math.max(0,Math.round(ms/simSpeed)));
}
/* 加速档只在 1 ↔ 2 之间切换（不叠 4×8×）：两档才说得清「现在多快」。
   按钮文案 + 说明行同步改写，玩家不用猜自己按没按上。 */
function syncSimSpeedUI(){
  const b=$('#sim-speed');
  if(b){
    b.textContent=simSpeed>1?'恢复常速':'加速 ×2';
    b.classList.toggle('on',simSpeed>1);
    b.setAttribute('aria-pressed',simSpeed>1?'true':'false');
  }
  const n=$('#sim-note');
  if(n) n.textContent=simSpeed>1?'加速 ×2 · 逐周结算中':'常速播放 · 逐周结算中';
}
function toggleSimSpeed(){
  simSpeed=simSpeed>1?1:2;
  syncSimSpeedUI();
}
/* 「回到游戏」：作废当前令牌 → 循环在下一个检查点自行退出。
   这里只做「发起中断」，收层/存档/提示统一由 runSimSeason 的退出分支处理，
   避免两处各写一半（旧版跳过按钮只改状态，收尾逻辑集中在循环末尾）。 */
function requestSimExit(){
  simCineToken++;
}
function simCineRow(kind,label,detail){
  const feed=$('#sim-feed'); if(!feed) return null;
  const row=document.createElement('div');
  row.className='sim-row '+kind;
  row.innerHTML=`<span class="sr-k">${label}</span><span class="sr-d">${detail}</span>`;
  feed.appendChild(row);
  while(feed.children.length>6) feed.removeChild(feed.children[0]);
  return row;
}
function simCineHead(roundNo,km,shield){
  const t=$('#sim-round');
  /* 1203.11：揭幕周不写「第 0 轮」——社区盾在联赛第一轮之前 */
  if(t) t.textContent=shield?'揭幕周 · 社区盾':`第 ${roundNo} / ${fixtures.length} 轮`;
  const k=$('#sim-key');
  if(k){
    if(km){ k.textContent=km.label; k.style.display=''; }
    else{ k.textContent=''; k.style.display='none'; }
  }
  const bar=$('#sim-bar-fill');
  if(bar) bar.style.width=Math.round((shield?0:roundNo)/fixtures.length*100)+'%';
}
async function runSimSeason(plan){
  if(!G||G.retired) return;
  G.simPlan=plan;
  const roleChanges=[];
  let stoppedAt=null;
  /* 1205.0d：伤病停下时记一份伤情（收尾提示用，与关键战 stoppedAt 分开 ——
     关键战停在「还没开打」，伤病停在「这一周已入账」，文案不能混） */
  let stoppedInj=null;
  /* 1203.14：exitReason 记录这次为什么结束 ——
       null     = 赛季跑满，走 endSeason（成绩单/转会）
       'key'    = 撞上关键战，交还指挥权（1203.1 既有行为）
       'injury' = 遭遇伤病且开了「伤病停下」，交还指挥权（1205.0d 新增）
       'user'   = 玩家按了「回到游戏」，中途接管
       'stale'  = 被新一轮模拟顶掉，旧的静默退场，不许碰 UI
     旧版这四种情况都写成裸 return，于是「回到游戏」一旦作废令牌，
     循环直接 return，过场层永远留在屏幕上、进度也不存档。
     现在统一 break 到收尾段，按 reason 分流。 */
  let exitReason=null;
  /* 过场层：逐轮动画。令牌防重入（旧动画未结束又开新模拟时作废旧的） */
  const token=++simCineToken;
  /* 每次开跑都回到常速：上一季按过加速不该悄悄延续到这一季，
     玩家这次可能就是想慢慢看。 */
  simSpeed=1;
  const cine=$('#sim-cine');
  const feed=$('#sim-feed');
  if(feed) feed.innerHTML='';
  if(cine) cine.classList.add('show');
  /* 两个按钮：加速（倍率 1↔2）与回到游戏（作废令牌 → 循环自行退出）。
     退出按钮按下即禁用，避免连点把令牌推过头（虽然多次 ++ 也无害，
     但按钮该给出「已经收到了」的反馈）。 */
  const spd=$('#sim-speed');
  if(spd) spd.onclick=()=>toggleSimSpeed();
  syncSimSpeedUI();
  const exitBtn=$('#sim-exit');
  /* 「这一轮的退出请求」标记，放在闭包里而不是读 DOM。
     收尾段要分清令牌被作废是谁干的：玩家点了退出，还是又开了一轮模拟。
     注意：不能读 exitBtn.disabled —— 那是全局共享的 DOM，新一轮
     runSimSeason 会把它重置成 false，旧循环醒来再读就读到了新轮的状态，
     于是把「被顶掉」误判成「玩家退出」，弹一句误导提示还收掉新层。
     每轮各持一个对象， onclick 只改自己这份，天然隔离。 */
  const exitReq={asked:false};
  if(exitBtn){
    exitBtn.disabled=false;
    exitBtn.textContent='回到游戏';
    exitBtn.onclick=()=>{
      exitReq.asked=true;
      exitBtn.disabled=true;
      exitBtn.textContent='正在交还…';
      requestSimExit();
    };
  }
  while(viewRound<fixtures.length){
    if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
    /* 1203.1：关键战前停下 —— 杯赛八强/半决赛/决赛、德比、
       争冠/保级/升级关键战。玩家要能在这些比赛前接管指挥。
       判定只读（keyMatchOf 不掷骰），停在「这一周还没开打」的时刻。 */
    const km=plan.stop?keyMatchOf(G):null;
    if(km){
      stoppedAt=km;
      /* 过场层亮出关键战横幅，停一拍再交还控制权 */
      simCineHead(viewRound+1,km,shieldPending(G));
      simCineRow('key','关键战',`${km.label} · ${km.desc}`);
      await simWait(SIM_T_KEY);
      /* 停在这一刻之前玩家可能已按了「回到游戏」：那也算他自己接管，
         语义一样（都是交还指挥权），但提示文案该说「你选择接管」。 */
      exitReason=(token!==simCineToken)?(exitReq.asked?'user':'stale'):'key';
      break;
    }
    const roundNo=viewRound+1;
    /* 1205.16 B2：关键战后果判定必须在 viewRound++ **之前**采样。
       与上面的 plan.stop 停下判定是**两件事**：停下只在开了开关时发生，
       后果每场都要有 —— 所以这里不挂在 plan.stop 上。
       判定同源引擎 keyMatchSample（内部就是 keyMatchOf），UI 不复制条件。 */
    const kmB2=keyMatchSample(G);
    /* 1203.11：揭幕周（社区盾）—— 联赛第一轮之前那一周，标题不写轮次 */
    const shieldWk=shieldPending(G);
    simCineHead(shieldWk?0:roundNo,null,shieldWk);
    /* 1202.7：定位纯表现驱动，与手动同规则自动升降（applyWeekResult 内） */

    /* ---- 训练：必须先于杯赛结算（1203.11 时序修正） ----
       旧版把训练排在杯赛之后，于是 doTraining 从「杯赛赛后体能」起算
       整周恢复，把杯赛消耗抹掉了（探针实测 127 → 148，白踢一场）。
       手动路径是「先训练写到杯赛开场前 → 踢杯赛 → 补周四到周六」，
       模拟必须同一时序，否则两条路径的体能账对不上。
       方向 × 体能预留反解天数（双赛周上限自动缩到 3 天）。 */
    let days=0;
    if(!weekTrained(G)){
      const line=simTrainLine(plan,viewRound);
      days=simTrainDays(plan,line);
      if(days>0) doTraining(line,'basic',days,[]);
      G.trainPlan={line,nature:'basic',days,picks:[]};
      G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
      G.planRound=viewRound;
    }else{
      days=G.trainDays||0;
    }
    /* 1203.5：过场不再显示「练了什么」。玩家关注的是比赛结果与个人数据，
       训练细节留在训练面板里看，模拟过场只播赛事。 */

    /* 1203.9：双赛周先踢杯赛，出场一视同仁按球员定位（cupPlayWeek
       默认 play，走联赛同一套出场/换下规则），不再按「杯赛态度」手选。 */
    if(cupWeekPreview(G)){
      /* 1205.16 B2：杯赛关键轮采样必须在 cupPlayWeek **之前** ——
         结算会推进 st.roundIdx，事后再问拿到的是下一轮（或 null）。
         本周的杯赛判定与联赛判定各自独立入账（一周双赛两场都可能是关键战）。 */
      const kcB2=keyMatchSample(G);
      const cr=cupPlayWeek(null,G);
      if(cr){
        const cm=cr.m;
        const cupLabel=cr.pend?`${CUP_DEFS[cr.pend.cupId].name} ${cr.pend.roundName}`:'杯赛';
        let det, cupCls;
        if(cr.bye){ det='轮空晋级'; cupCls='draw'; }
        else{
          /* 1203.5：杯赛行按结果着色。旧版一律酒红（杯赛主题色），
             赢球也是红的，一眼看上去像输了 —— 玩家根本分不清胜负。
             现在晋级绿 / 出局红 / 轮空中性，与联赛行同一套语义。

             1203.11：决赛赢了要写「夺冠」而不是「晋级」——
             后面已经没有下一轮了，说晋级是错的。玩家原话：
             「杯赛夺冠在模拟过程中应该显示夺冠而非晋级，并且加入金光特效」。
             夺冠判定用 cr.res.won（settleCupMatch 给的权威标记，
             等价于 st.won && 是决赛），不自己按比分猜。 */
          const advanced=cm.penalties?cm.penWin:cm.win;
          const champion=!!(cr.res&&cr.res.won);
          const how=cm.penalties?'点球':(cm.extraTime?'加时':'');
          let resTxt;
          if(champion) resTxt=`夺冠${how?' · '+how+'决胜':''}`;
          else if(cm.penalties) resTxt=cm.penWin?'点球晋级':'点球出局';
          else resTxt=cm.win?`晋级${how?' · '+how+'决胜':''}`:'出局';
          /* 1203.11：个人产出与联赛行同一套口径 —— 球/助 + 评分。
             旧版杯赛行漏了评分（联赛有、杯赛没有），玩家没法比较
             两条战线上自己的状态；未登场也要明说，不能只留比分。 */
          const cupPers=cm.played
            ?` · ${cm.goals}球${cm.assists}助 · ${cm.rating.toFixed(1)}分`
            :(cm.injured?' · 伤缺':' · 未登场');
          det=`${crestHtml(null,null,cr.pend&&cr.pend.opp?cr.pend.opp.name:null,13,cr.pend&&cr.pend.opp?cr.pend.opp.crestKey:null)}${cm.score[0]}-${cm.score[1]} ${resTxt}${cupPers}`;
          cupCls=champion?'won':(advanced?'win':'lose');
        }
        const cupRow=simCineRow('cup '+cupCls,cupLabel,det);
        /* 夺冠：金光扫过 + 奖杯弹一下，停久一点让玩家看见 */
        if(cupCls==='won'){
          if(cupRow) cupRow.classList.add('glow');
          await simWait(SIM_T_CHAMP);
        }else{
          await simWait(SIM_T_CUP);
        }
        /* 1205.16 B2：杯赛关键轮后果入账 + 过场行。
           胜负按**最终晋级方**（点球赢了但比分是平局，不能说平），
           夺冠用 cr.res.won（权威标记）。轮空没有比赛，不发新闻。
           文案单一来源在引擎，这里只把返回值摆成一行。 */
        if(!cr.bye&&kcB2&&kcB2.kind==='cup'){
          const adv=cm.penalties?!!cm.penWin:!!cm.win;
          const knC=settleKeyMatch(G,{win:adv,draw:false,
            champion:!!(cr.res&&cr.res.won)},kcB2);
          if(knC){
            simCineRow('keyc','后果 · '+cupLabel,knC.text);
            await simWait(SIM_T_LEAGUE);
            if(knC.board){
              simCineRow('board','管理层 · '+cupLabel,knC.board);
              await simWait(SIM_T_LEAGUE);
            }
          }
        }
        /* 杯赛已入账（cupPlayWeek 内结算完毕），这里退出不会丢结果；
           本周的联赛还没开打，玩家接管后从这场联赛继续。 */
        if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
      }
    }
    /* 1203.11：揭幕周踢完社区盾，本周就没有比赛了 —— 联赛第 1 轮属于
       下一周，必须回到循环开头重新问 shieldPending / 重新安排训练，
       不能在同一轮里接着踢联赛（那等于把揭幕周和第 1 周压成一周）。 */
    if(shieldWk){
      await simWait(SIM_T_TAIL);
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
      continue;
    }
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatchWithPlan(plan,fx.opp,fx.home);
    viewRound++;
    /* 1205.16 B2：关键战后果入账。kmB2 是本轮**自增前**采的判定，
       这里只按结果入账（引擎 settleKeyMatch 零 RNG、幂等、每季封顶）。
       必须在 applyWeekResult 之前 —— 管理层反应读的是这一场之前的
       boardGoal/boardListed，赛季推进后那些状态就换季了。 */
    const knL=(kmB2&&kmB2.kind!=='cup')
      ?settleKeyMatch(G,{win:!!m.win,draw:!!m.draw},kmB2):null;
    /* 月报：模拟期间不弹（赛季汇总除外，仍要弹） */
    applyWeekResult(m,days);
    G.matchLog.push({round:roundNo,opp:fx.opp,home:fx.home,
      score:[m.score[0],m.score[1]],rating:m.rating,goals:m.goals,assists:m.assists,
      minutes:m.minutes,subbed:m.subbed,motm:m.motm,played:m.played,injured:!!m.injured,impact:m.impact,
      /* 1205.15 B1：状态与机会留档（原始浮点；异常/缺省 null，渲染层兜底隐藏） */
      form:logFormOf(m),xg:logXgOf(m)});
    if(G.matchLog.length>MATCH_LOG_CAP) G.matchLog.shift();
    updateValue(G);
    checkAchievements({match:m,season:true});
    if(G.pendingReport && !G.pendingReport.seasonTail){
      /* 1202.5：生涯归档已移除，模拟期间的月报直接丢弃（赛季汇总仍要弹） */
      G.pendingReport=null;
    }
    /* 定位变动：模拟期间不弹窗，收集起来结束时汇总提示 */
    const talk=takeRoleTalk(G);
    if(talk) roleChanges.push({round:roundNo,from:talk.from,to:talk.to,dir:talk.dir});
    /* 联赛行：比分 + 个人产出（1203.5：去掉体能百分比，玩家关注结果与数据） */
    const myG=m.score[0], opG=m.score[1];
    const resCls=myG>opG?'win':myG<opG?'lose':'draw';
    const pers=m.played?`${m.goals}球${m.assists}助 · ${m.rating.toFixed(1)}分`:(m.injured?'伤缺':'未登场');
    simCineRow('lg '+resCls,`联赛 R${roundNo}`,
      `${crestHtml(null,null,fx.opp,13)}${fx.home?'主':'客'} ${fx.opp} · ${myG}-${opG} · ${pers}`);
    await simWait(SIM_T_LEAGUE);
    /* 1205.16 B2：关键战后果行（新闻 + 管理层反应）。
       比分行说「踢成什么样」，这两行说「这场不一样在哪」——
       没有后果的关键战标记只是装饰（v14 B2 病因）。
       普通比赛 knL 为 null，一行都不加，节奏与 1205.15 完全一致。 */
    if(knL){
      simCineRow('keyc',`后果 R${roundNo}`,knL.text);
      await simWait(SIM_T_LEAGUE);
      if(knL.board){
        simCineRow('board',`管理层 R${roundNo}`,knL.board);
        await simWait(SIM_T_LEAGUE);
      }
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
    }
    /* 1205.0c 球员伤病：受伤那一周插一行「伤缺 N 周」+ 弹一次队医报告。
       康复周插一行「康复复出」。之后各周只有联赛行里的「伤缺」二字。
       stable 恒无 → 过场行数与节奏与 1204.x 完全一致。

       1205.0d「关键事件」：伤病与关键战同级 —— 开了 stopInjury 就在
       报告关掉后**停下模拟**，把剩下的伤缺周交还玩家（伤期训练照常，
       正是手动模式的价值所在）。关掉则只弹一次报告，模拟继续跑完。
       报告层 z-index 已抬到 58（高于过场 56），否则玩家点不到「知道了」，
       下面这个 await 永不 resolve —— 那正是「模拟遇到伤病会卡住」的根因。 */
    const injNews=G.injuryNews;
    if(injNews&&injNews.fresh){
      const fi=injNews.fresh;
      simCineRow('inj',`伤缺 R${roundNo}`,`${fi.name} · 预计 ${fi.weeks} 周无法上场`);
      await simWait(SIM_T_INJURY);
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
      await new Promise(res=>showInjuryReport(fi,res));
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
      if(plan.stopInjury){
        stoppedInj={name:fi.name,weeks:fi.weeks,round:roundNo};
        exitReason='injury';
        break;
      }
    }else if(injNews&&injNews.recovered){
      simCineRow('inj ok',`康复 R${roundNo}`,'队医放行 · 下周重新上场');
      await simWait(SIM_T_INJURY);
    }
    /* 1205.1 P3：管理层半程约谈 + 袖标变动。
       约谈与队医报告同一条纪律：弹层 z-index 58 高于过场 56，
       await 玩家点掉再继续（否则等于没告诉他）。
       袖标只插一行，不弹层 —— 那是好消息，不值得打断模拟。 */
    if(G.boardTalkPending){
      const bt=G.boardTalkPending;
      simCineRow('board',`管理层 R${roundNo}`,`半程第 ${bt.from} 名 · 要求赛季末进前 ${bt.target}`);
      await simWait(SIM_T_KEY);
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
      await new Promise(res=>showBoardTalk(bt,res));
      if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
    }
    {
      const cn=takeCoachNews(G);
      for(const n of cn){
        if(n.kind==='captainOn'){
          simCineRow('cap',`袖标 R${n.round||roundNo}`,`队长袖标 · 话语权 +${CAPTAIN_VOICE_BONUS} · 球队期望 +2%`);
          await simWait(SIM_T_INJURY);
        }else if(n.kind==='captainOff'){
          simCineRow('coach',`袖标 R${n.round||roundNo}`,'定位变动 · 袖标交还');
          await simWait(SIM_T_INJURY);
        }
      }
      if(cn.length&&token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
    }
    /* 这一轮已完整入账（训练+杯赛+联赛+成长+身价），退出零损失。
       下一次循环开头会重新问 keyMatchOf，玩家接管后按手动流程走。 */
    if(token!==simCineToken){ exitReason=exitReq.asked?'user':'stale'; break; }
  }
  /* 被新一轮模拟顶掉：静默退场。绝不能收层/存档/renderAll ——
     那会把新模拟刚亮起的过场层关掉，或把旧进度盖回去。 */
  if(exitReason==='stale') return;
  /* 收尾：定格最后一屏再撤层（1203.5 加长，让玩家读完最后几行）。
     玩家主动退出时不再定格 —— 他要的是「立刻回到游戏」，
     再让他等一拍收尾动画就违背了这个按钮的意思。 */
  if(exitReason!=='user'){
    await simWait(SIM_T_TAIL);
    /* 收尾定格期间令牌被作废，要分清是谁干的：
         · 玩家点了「回到游戏」/ESC → 本轮的 exitReq.asked 为 true，真的中途接管；
         · 玩家直接又开了一轮模拟 → 旧循环静默退场，
           否则它会收掉新模拟刚亮起的层，还弹一句「已回到游戏」误导玩家。
       用闭包里的 exitReq 而不是全局 DOM 状态（见上方声明处的说明）。 */
    if(token!==simCineToken) exitReason=exitReq.asked?'user':'stale';
  }
  if(exitReason==='stale') return;
  if(cine) cine.classList.remove('show');
  saveChecked();
  renderAll();
  /* 1203.14：玩家中途接管 —— 已结算的轮次全部保留，绝不调 endSeason
     （赛季还没跑完，提前结算会把剩下的轮次一次性自动踢掉，
      等于「回到游戏」反而把整个赛季替他做完了）。 */
  if(exitReason==='user'){
    const left=fixtures.length-viewRound;
    toast(left>0
      ? `已回到游戏：模拟停在第 ${viewRound} 轮后，剩下 ${left} 轮交给你`
      : '已回到游戏：本赛季轮次刚好跑完，点「继续」看成绩单');
    if(roleChanges.length){
      const txt=roleChanges.map(c=>`第 ${c.round} 轮${c.dir==='up'?'升':'降'}为${ROLE_PLAN[c.to].name}`).join('；');
      setTimeout(()=>toast(`定位变动：${txt}`),3400);
    }
    return;
  }
  /* 1205.0d：关键事件之「遭遇伤病」停下 —— 这一周已完整入账
     （训练+杯赛+联赛+伤病倒数），交还的是「接下来几周怎么养」。
     必须排在 endSeason 之前 return：赛季还没跑完，提前结算等于
     把剩下的伤缺周一次性替玩家踢掉。 */
  if(exitReason==='injury'&&stoppedInj){
    const left=fixtures.length-viewRound;
    toast(`模拟已暂停：第 ${stoppedInj.round} 轮后遭遇${stoppedInj.name}，预计缺阵 ${stoppedInj.weeks} 周`);
    setTimeout(()=>toast(left>0
      ? `伤期训练照常，剩下 ${left} 轮交给你安排（不想手动可再开模拟并关掉「遭遇伤病」停下）`
      : '本赛季轮次刚好跑完，点「继续」看成绩单'),3400);
    if(roleChanges.length){
      const txt=roleChanges.map(c=>`第 ${c.round} 轮${c.dir==='up'?'升':'降'}为${ROLE_PLAN[c.to].name}`).join('；');
      setTimeout(()=>toast(`定位变动：${txt}`),6800);
    }
    return;
  }
  /* 1203.1：关键战停下 —— 交还控制权，告诉玩家停在哪、为什么 */
  if(stoppedAt){
    toast(`模拟已暂停：第 ${viewRound+1} 轮是${stoppedAt.label}，交给你指挥`);
    setTimeout(()=>toast(stoppedAt.desc),3400);
    if(roleChanges.length){
      const txt=roleChanges.map(c=>`第 ${c.round} 轮${c.dir==='up'?'升':'降'}为${ROLE_PLAN[c.to].name}`).join('；');
      setTimeout(()=>toast(`定位变动：${txt}`),6800);
    }
    return;
  }
  const s=G.seasonStats;
  const avg=s.ratings.length?(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length).toFixed(1):'—';
  toast(`哨响收工：${s.apps} 场 · ${s.goals} 球 ${s.assists} 助 · 场均 ${avg}`);
  /* 1205.13 M4：模拟结束补一条训练量 toast。
     旧版只报「N 场 N 球」，玩家不知道这一季实际练了多少 ——
     专注比赛档实测周均低到 1.1 天，成长慢的归因完全没披露。
     读 seasonLog（整季累计，与成长报告同源），weeks=0 的旧档不发。 */
  {
    const SL=G.seasonLog;
    const wk=(SL&&SL.weeks)||0;
    if(wk>0){
      const per=(SL.days||0)/wk, low=SL.lowWeeks||0;
      setTimeout(()=>toast(per<2
        ?`训练量：周均 ${per.toFixed(1)} 天/周，${low} 周只练 1 天 —— 专注比赛把训练量让给了体能`
        :`训练量：周均 ${per.toFixed(1)} 天/周（共 ${SL.days||0} 天）`),3400);
    }
  }
  if(roleChanges.length){
    const txt=roleChanges.map(c=>`第 ${c.round} 轮${c.dir==='up'?'升':'降'}为${ROLE_PLAN[c.to].name}`).join('；');
    /* 训练量 toast 占了 3400 这一拍，定位变动顺延到 6800（避免互相盖掉） */
    setTimeout(()=>toast(`定位变动：${txt}`),((G.seasonLog&&G.seasonLog.weeks)||0)>0?6800:3400);
  }
  /* 走到赛季收官：汇总 → 成绩单（endSeason 的 while 已空转） */
  endSeason();
}

/* ---------- 通用确认弹层 ---------- */
function openConfirm(text,onYes,opts){
  opts=opts||{};
  /* 1204.4：确认层是全局复用的 —— 示好结果曾把兴趣分解条
     insertAdjacentHTML 到 confirm-sub 之后，那些节点不属于任何
     一次 openConfirm 的渲染，不清就会残留到下一个弹窗
     （模拟比赛确认/退役确认都带着「能力匹配」条，婉拒的条还不消失）。
     每次打开先清掉上一轮的注入节点，再走正常渲染。 */
  const subEl=$('#confirm-sub');
  const cfPanel=$('#confirm-layer');
  if(cfPanel){
    let stale=[];
    if(cfPanel.querySelectorAll){
      const found=cfPanel.querySelectorAll('.ap-extra');
      if(found&&found.length) stale=[...found];
    }
    if(!stale.length&&subEl&&subEl.parentNode){
      /* 1204.5 热修：真实浏览器里 parentNode.children 是 HTMLCollection，
         没有 .filter（1204.4 初版直接 .filter 当场 TypeError，
         且该分支在「弹窗无残留节点」时必走 —— 实测开档点继续即崩）。
         先转数组再过滤；测试桩的 children 本就是数组，两条路径都兼容。 */
      const kids=subEl.parentNode.children;
      const arr=kids?(Array.isArray(kids)?kids:Array.prototype.slice.call(kids)):[];
      stale=arr.filter(n=>
        n&&n.className&&String(n.className).split(/\s+/).includes('ap-extra'));
    }
    stale.forEach(n=>{ if(n.remove) n.remove(); });
  }
  $('#confirm-text').textContent=text;
  $('#confirm-sub').textContent=opts.sub||'';
  /* 1204.4：extra = 本次弹窗专属的附加 HTML（示好兴趣分解条）。
     由 openConfirm 统一插入/清理，生命周期与弹窗一致 ——
     不再由调用方 insertAdjacentHTML 后无人收尸。 */
  if(opts.extra&&subEl){
    const wrap=document.createElement('div');
    wrap.className='ap-extra';
    wrap.innerHTML=opts.extra;
    if(subEl.insertAdjacentElement){
      subEl.insertAdjacentElement('afterend',wrap);
    }else if(subEl.parentNode){
      /* 桩环境：parentNode/children 由 appendChild 维护，手动登记 */
      const pn=subEl.parentNode;
      pn.children.splice(pn.children.indexOf(subEl)+1,0,wrap);
      wrap.parentNode=pn;
    }
  }
  const yes=$('#confirm-yes'), no=$('#confirm-no');
  /* 1204.8c：确认层是全局复用的，按钮文案必须**每次重置**。
     旧实现只在 opts.yes/no 传了值时才写 —— 于是上一次弹窗的文案
     会残留到下一次：示好成功那次写的是「查看报价」，接着点退役，
     确认框上就挂着「查看报价 / 稍后再看」（用户实测）。
     现在缺省回落到「确定 / 取消」，调用方要专用文案自己传。 */
  yes.textContent=opts.yes!=null?opts.yes:'确定';
  no.textContent=opts.no!=null?opts.no:'取消';
  const warn=$('#confirm-warn');
  if(opts.warn){
    warn.style.display='flex';
    $('#confirm-warn-text').textContent=opts.warn;
  }else{
    warn.style.display='none';
  }
  /* 确认框叠在存档层上方：z-index 抬高避免被遮挡 */
  $('#confirm-layer').classList.add('show');
  focusIntoLayer('confirm-layer');    /* 1205.12 U2：焦点移入确认框 */
  yes.onclick=()=>{
    $('#confirm-layer').classList.remove('show');
    focusReturnFrom('confirm-layer');
    onYes();
  };
  no.onclick=()=>{
    $('#confirm-layer').classList.remove('show');
    focusReturnFrom('confirm-layer');
    if(opts.onNo) opts.onNo();
  };
}

/* ---------- 通用确认弹层结束 ---------- */

/* ---------- 「继续」：按训练安排练完这一周，然后进入比赛 ----------
   1203.9：双赛周的顺序是「训练动画 → 周三杯赛 → 恢复 → 周六联赛」。
   杯赛出场不再让玩家手选 —— 教练按球员定位一视同仁安排，
   与联赛同一套出场/换下规则，没体能就在场上被换下。
   动画播到杯赛日自动开打杯赛，杯赛结束后从后一天续播到联赛日。 */
function doWeek(){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ endSeason(); return; }
  /* 1202.7：周期教练谈判已移除，定位纯表现驱动（checkRoleChange） */

  /* 本赛季还没确认过安排：先让玩家确认一次 */
  if(!G.trainPlan){ openPanel('ov-train'); toast('先确认本周的训练安排'); return; }

  /* 1203.9：杯赛开赛前一周先抽签 —— 下周有杯赛轮次且还没抽过，
     就播抽签过场（整轮对阵，独立随机流），玩家确认后再走本周流程。
     抽签结果缓存进签表，开打时沿用，动画看到的 = 真正踢的。
     1203.11：已播标记用 cupWeekNow —— 揭幕周记 0、联赛第 1 周记 1。
     两者 viewRound 都是 0，若都用 viewRound+1 当键，揭幕周播过之后
     联赛第 1 周会被误判成「已播」，第 2 周的足总杯资格赛抽签就漏了。 */
  const week=cupWeekNow(G);
  if(G.cupDrawShownWeek!==week){
    const draws=cupDrawsNextWeek(G);
    if(draws.length){
      G.cupDrawShownWeek=week;
      saveChecked();
      playCupDrawCine(draws,()=>doWeek());
      return;
    }
  }

  const p=G.trainPlan;
  const res=doTraining(p.line,p.nature,p.days,p.picks||[]);
  if(!res.ok){ toast(res.msg); return; }
  /* 同步 UI 选择，保证过场里显示的模块名与玩家确认的一致 */
  trainLine=p.line; trainNature=p.nature;
  /* 逐日推进的训练过场：双赛周播到杯赛日开打杯赛，
     杯赛结束后从后一天续播到联赛日（见 playTrainingCinematic）。
     double/weekNo 必须在开播这一刻锁定：杯赛结算会推进 roundIdx，
     之后再问 isDoubleWeekNow 就变成下一周了。
     1203.11：shield 同理 —— 揭幕战结算后 shieldDone 置 true，
     续播时必须沿用开播那一刻的揭幕周状态。 */
  playTrainingCinematic(p.days,{autoMatch:true,double:isDoubleWeekNow(G),
    shield:shieldPending(G),weekNo:viewRound+1});
}

/* ---------- 比赛流程 ---------- */
/* 待结算的比赛上下文：播放模式在比赛层关闭时才入账（半场可能切换版本） */
let pendingSettle=null;
/* ---------- 主教练谈话（1202.7：定位纯表现驱动，变动时弹出） ----------
   升级 = 表彰（连续 3 场达标：升先发 6.5 / 升核心 7.0）；降级 = 训话（连续 5 场 <6.0）。
   文案按「从哪档到哪档」选池，note 统一写实际变动。 */
const ROLE_TALKS={
  up:{
    toStarter:[
      '这几场你的状态我看在眼里。主力位置从今天起是你的，别让我失望。',
      '你用表现说服了我。首发名单上，你的名字不会再被划掉。',
      '这就是我要的状态。去热身吧，今天你首发。'
    ],
    toKey:[
      '这几场你几乎是一个人扛着球队走——核心位置，你当之无愧。',
      '我把进攻核心交给你了。球衣不是按名气发的，是按状态发的，你配得上。',
      '从今天起，关键时刻球会到你脚下。承担起这支球队，这是你赢来的。'
    ]
  },
  down:{
    toStarter:[
      '这一阵子，你没踢出一场像样的球。核心的位置是你自己弄丢的，先做好本职工作。',
      '我把你当核心，你这几场却都在梦游。找回状态之前，常规先发就是你的位置。',
      '想想你最近这几场的表现——这不是我认识的那个人。位置我可以再给，但得你自己赢回来。'
    ],
    toSquad:[
      '低迷了这么久，我不能让你继续占着首发。从替补打起，把状态找回来。',
      '足球不会说谎。先去替补席冷静冷静，机会留给准备好的人。',
      '我把你放下来了，不是放弃你。用训练和接下来的每一分钟，把自己打回去。'
    ]
  }
};
function showRoleTalk(talk){
  if(!talk) return;
  const pool=talk.dir==='up'
    ?(talk.to==='key'?ROLE_TALKS.up.toKey:ROLE_TALKS.up.toStarter)
    :(talk.to==='squad'?ROLE_TALKS.down.toSquad:ROLE_TALKS.down.toStarter);
  const say=pool[ri(0,pool.length-1)];
  const fromName=ROLE_PLAN[talk.from]?ROLE_PLAN[talk.from].name:'—';
  const toName=ROLE_PLAN[talk.to]?ROLE_PLAN[talk.to].name:'—';
  const head=$('#demote-layer .panel-head span');
  /* 1205.1 P3：换帅引起的定位重评要说明「是谁做的决定」——
     否则玩家莫名其妙被降档，找不到原因。 */
  if(head) head.textContent=talk.newCoach
    ?'新帅谈话 · 定位重评'
    :(talk.dir==='up'?'主教练谈话 · 定位提升':'主教练谈话 · 定位调整');
  const who=(G&&G.coach&&talk.newCoach)?`${G.coach.name}：`:'';
  $('#demote-say').textContent=who+say;
  $('#demote-note').textContent=`定位调整：${fromName} → ${toName}。${
    talk.newCoach?'新帅按自己的打法重排了位置，用表现说服他。'
    :(talk.dir==='up'?'保持状态，位置就是你的。':'想拿回来，就用场上表现说话。')}`;
  const ok=$('#demote-ok');
  if(ok) ok.textContent=talk.dir==='up'?'我会保持状态':'我会证明自己';
  $('#demote-layer').classList.add('show');
}
function bindDemoteUI(){
  const ok=$('#demote-ok');
  if(ok) ok.onclick=()=>{ $('#demote-layer').classList.remove('show'); saveChecked(); };
}

/* ============================================================
   1205.0c · 队医报告（球员伤病弹窗）
   ------------------------------------------------------------
   受伤只弹这一次：伤情 + 预计几周 + 「可以训练、不能上场」的说明。
   手动路径在周结算后弹（maybeShowReport 优先于月报），
   模拟路径暂停过场弹（runSimSeason 内 await）。
   reported 标记防重复：读档/重渲染都不会再弹第二次。
   ============================================================ */
function showInjuryReport(inj,onDone){
  if(!inj) { if(onDone) onDone(); return; }
  const layer=$('#inj-layer');
  if(!layer){ if(onDone) onDone(); return; }
  $('#inj-name').textContent=inj.name||'伤病';
  $('#inj-note').textContent=inj.note||'队医建议休战几周，别硬撑。';
  $('#inj-weeks').textContent=`${inj.weeks} 周`;
  $('#inj-plan').innerHTML=
    `<div class="inj-plan-row"><b>无法上场</b><span>未来 ${inj.weeks} 周的比赛你只能观战，球队按没有你的阵容踢。</span></div>`+
    `<div class="inj-plan-row"><b>照常训练</b><span>训练面板不受限 —— 伤期练的东西康复后都在。</span></div>`+
    `<div class="inj-plan-row"><b>逐周康复</b><span>每周结算倒数，归零自动复出，定位不会因伤缺被降。</span></div>`+
    ((G.medicalTier||0)>0?`<div class="inj-plan-med">医疗中心已生效：康复周期比常规更短。</div>`:'');
  const ok=$('#inj-ok');
  if(ok) ok.onclick=()=>{
    layer.classList.remove('show');
    if(G&&G.playerInjury) G.playerInjury.reported=true;
    saveChecked();
    if(onDone) onDone();
  };
  layer.classList.add('show');
}
/* 周结算后统一检查：新伤 → 队医报告（优先于月报）；康复 → 一条 toast。
   返回 true = 弹了东西（调用方不再叠月报/toast）。 */
function maybeShowInjury(){
  const news=G&&G.injuryNews;
  if(!news) return false;
  if(news.fresh&&!news.fresh.reported){
    const fi=news.fresh;
    fi.reported=true;          /* 打开即算已报告 —— ESC/遮罩关掉也不会再弹 */
    G.injuryNews=null;
    saveChecked();
    showInjuryReport(fi);
    return true;
  }
  if(news.recovered){
    G.injuryNews=null;
    setTimeout(()=>toast('队医放行：你康复了，下一场重新上场。'),260);
    return true;
  }
  G.injuryNews=null;
  return false;
}

/* 用指定的比赛对象结算本周：数据/成长/身价/成就/存档
   1205.16 B2：第 5 参 km = 调用方在 viewRound++ **之前**采好的关键战判定
   （keyMatchSample）。所有调用点都在自增之后，事后再问 keyMatchOf 拿到的是
   下一周 —— 所以判定必须由调用方采样传入，与 pendingSettle 锁 double/weekNo
   是同一条纪律。不传 = 本场不做关键战后果（普通比赛/老调用方）。 */
function settleMatchWith(m,daysTrained,fx,roundNo,km){
  const kn=settleKeyMatch(G,{win:!!m.win,draw:!!m.draw},km||null);
  const ups=applyWeekResult(m,daysTrained);
  G.matchLog.push({
    round:roundNo, opp:fx.opp, home:fx.home,
    score:[m.score[0],m.score[1]], rating:m.rating,
    goals:m.goals, assists:m.assists, minutes:m.minutes,
    subbed:m.subbed, motm:m.motm, played:m.played, injured:!!m.injured, impact:m.impact,
    /* 1205.15 B1：状态与机会留档（与模拟循环同一套兜底函数） */
    form:logFormOf(m),xg:logXgOf(m)
  });
  if(G.matchLog.length>MATCH_LOG_CAP) G.matchLog.shift();
  updateValue(G);
  const unl=checkAchievements({match:m, season:true});
  saveChecked();
  /* 定位变动：结算入账后弹主教练谈话（升级表彰 / 降级训话） */
  const talk=takeRoleTalk(G);
  if(talk) setTimeout(()=>showRoleTalk(talk),350);
  /* 1205.1 P3：袖标授予/交还的轻量提示（换帅与目标结算走赛季末汇总） */
  flushCoachNews();
  /* 1205.16 B2：关键战后果提示（新闻 + 管理层反应）。
     转播路径的终场卡已经展示了同一份文案（keyConsequenceHtml），
     这里只在**没有转播层**的自动路径补一条 toast —— 否则玩家
     点「模拟本场」看不到任何后果。两条文案同源 settleKeyMatch。 */
  if(kn&&!matchState) setTimeout(()=>toast(kn.text),520);
  return {ups,unl};
}
function playMatch(auto,note){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ toast('本赛季联赛已全部结束，点击"赛季收官"。'); return; }
  /* 1203.9：双赛周必须先打杯赛（周中），再打联赛（周末）。
     任何直接进联赛的入口都要先过这道闸，否则杯赛会被跳过、
     签表指针停在原地，整季只踢一场杯赛。
     出场按球员定位自动安排，不再弹选择面板。 */
  const cw=cupWeekPreview(G);
  if(cw){
    if(cw.bye){ playCupMatch(true); if(auto) playMatch(auto,note); return; }
    /* 杯赛（周三）与联赛（周六）之间隔 2 天恢复。
       播放模式：转播关闭时从杯赛日后一天续播到联赛日；
       自动模式：杯赛结算后直接返回（恢复已入账），联赛等下一次调用。 */
    playCupMatch(auto);
    return;
  }
  const fx=fixtures[viewRound];
  const roundNo=viewRound+1;
  const daysTrained=weekTrained(G)?(G.trainDays||0):0;
  /* 1205.16 B2：关键战判定必须在 viewRound++ **之前**采样 ——
     keyMatchOf 读 viewRound+1，自增后再问就是下一周了。
     判定同源引擎 keyMatchSample（内部就是 keyMatchOf），UI 不复制条件。 */
  const kmB2=keyMatchSample(G);

  prepareMatchFitness();
  /* 1205.0c 伤缺观战：在伤 → 球队照常踢、你不能上场。
     1205.0d 死循环热修（玩家实测：「继续不减少伤病时间，进入死循环」）：
     旧版这里走 showMatchLayer —— 那个函数会把 matchState 置 null，
     而 closeMatchLayer 的结算闸门是 `if(pendingSettle && matchState)`，
     于是伤缺周**永远不结算**：viewRound 已自增，联赛积分榜没动、
     advancePlayerInjury 没跑、G.playerInjury.weeks 永不递减，
     玩家点「继续」永远停在同一周。
     现在改走真实播放路径（startMatchPlayback 建立 matchState），
     关层时照常入账 → 伤病周数正常倒数。
     画面同时升级：不再只有三行文字，而是球队级进球时间轴转播
     （spectateTimeline 在 UI 层生成，快照/恢复 rngState，零引擎随机消耗）。 */
  if(playerInjured(G)){
    const mi=simMatch(G,fx.opp,fx.home,'normal');
    viewRound++;
    mi.spectate=true;
    mi.beats=spectateTimeline(mi,fx);
    pendingSettle={daysTrained,fx,roundNo,double:isDoubleWeekNow(G),weekNo:roundNo,km:kmB2};
    startMatchPlayback(mi,fx,roundNo,[],[]);
    return;
  }
  /* 预生成两版比赛：tactical（默认/跳过用）与 free（半场可选）。
     free 版复用 tactical 版的上半场（时间轴/比分/半场评分），只有下半场不同——
     这样半场切换战术不会让已播放的内容变化。 */
  /* 防御：simMatch 异常返回时兜底重试一次（缓存混载等极端情况），保证 beats 一定是数组。
     必须用 let：旧版对 const 二次赋值，一旦走到兜底分支必抛 TypeError。 */
  let mT=simMatch(G,fx.opp,fx.home,'normal');
  if(!mT || !Array.isArray(mT.beats)){
    toast('比赛数据异常，已自动重试');
    mT=simMatch(G,fx.opp,fx.home,'normal');
  }
  /* 提取上半场种子：关键点分钟 + 上半场背景进攻（分钟+side+near）+ 半场结束比分。
     v1201.2：near 必须一起带下去。下半场续踢时只复用「上半场已发生的事件」的
     时间点，如果漏了 near，下半场会把上半场的射失当成进球再播一次 ——
     比分就凭空多了。 */
  const h1KeyTimes=[...new Set(mT.beats.filter(b=>b.type==='key'&&b.minute<=45).map(b=>b.minute))];
  const h1BgTimes=mT.beats.filter(b=>b.type==='bg'&&b.minute<=45)
    .map(b=>({minute:b.minute,side:b.side,near:!!b.near}));
  const halfBeat=mT.beats.find(b=>b.type==='halftime');
  const halfScore=(halfBeat&&halfBeat.score)||((()=>{ const s=mT.beats.filter(b=>b.minute<=45&&b.score).pop(); return s?s.score:[0,0]; })());
  const h1EndRatingBeat=mT.beats.filter(b=>b.minute<=45&&typeof b.rating==='number').pop();
  /* 半场拍带走了上半场的累计状态：个人统计/体能/是否已被换下 */
  const lastStatBeat=mT.beats.filter(b=>b.minute<=45&&typeof b.goals==='number').pop();
  const halfFit=(halfBeat&&typeof halfBeat.fit==='number')?halfBeat.fit
    :mT.fitBefore;
  const h1Seed={h1KeyTimes, h1BgTimes, h1EndScore:halfScore,
    form:mT.form,
    /* 1205.17 C3：意外日程随种子带入续场（与 simH1Seed 同口径，两处同步） */
    h1Incidents:(mT.incidents&&typeof mT.incidents==='object')
      ?{red:mT.incidents.red?{side:mT.incidents.red.side,minute:mT.incidents.red.minute}:null,
        ownGoal:mT.incidents.ownGoal?{side:mT.incidents.ownGoal.side,minute:mT.incidents.ownGoal.minute}:null}
      :{red:null,ownGoal:null},
    h1EndRating:h1EndRatingBeat?h1EndRatingBeat.rating:6.5,
    h1Stats:lastStatBeat?{goals:lastStatBeat.goals,assists:lastStatBeat.assists,
      keyPasses:lastStatBeat.keyPasses,tackles:lastStatBeat.tackles,
      concededPersonal:lastStatBeat.concededPersonal||0}:null,
    h1Fit:halfFit,
    h1Subbed:!!(mT.beats.find(b=>b.type==='sub'&&b.minute<=45)),
    h1SubMinute:(mT.beats.filter(b=>b.type==='sub'&&b.minute<=45).pop()||{}).minute||0};
  /* 上半场 beats 模板（含 kickoff/半场拍）：必须先于 mF/mC 合并声明 */
  const h1BeatsTemplate=mT.beats.filter(b=>b.minute<=45 || b.type==='halftime' || b.type==='kickoff');
  /* 两种战术版本的下半场：都从战术版半场状态续踢。
     种子 RNG：预生成会推进随机流，这里先快照流状态，三版都从同一状态
     出发、生成后恢复 —— 保证「玩家最终选哪版战术」不影响后续随机序列，
     同一存档同一操作永远得到同一结果（可复现）。 */
  const rngSnap=(typeof G.rngState==='number')?G.rngState:0;
  const mF=simMatch(G,fx.opp,fx.home,'tempo',h1Seed);
  G.rngState=rngSnap;
  const mC=simMatch(G,fx.opp,fx.home,'cautious',h1Seed);
  G.rngState=rngSnap;
  [mF,mC].forEach(mv=>{
    const h2b=mv.beats.filter(b=>b.minute>45 && b.type!=='halftime' && b.type!=='kickoff');
    mv.beats=[...h1BeatsTemplate, ...h2b];
    /* 1205.17 C3：意外拍以合并后的 beats 为准回填（与 simMatchWithPlan
       同口径）：上半场 incident 来自 mT，绝杀来自本版本，两段合并后重算。 */
    const incBs=mv.beats.filter(b=>b.type==='incident');
    const incR=incBs.find(b=>b.kind==='red'), incO=incBs.find(b=>b.kind==='ownGoal'), incL=incBs.find(b=>b.kind==='lateWin');
    mv.incidents={
      red:incR?{side:incR.side,minute:incR.minute}:((mT.incidents&&mT.incidents.red)||null),
      ownGoal:incO?{side:incO.ogSide,minute:incO.minute}:((mT.incidents&&mT.incidents.ownGoal)||null),
      lateWin:incL?{side:incL.side,minute:incL.minute}:null
    };
    mv.incidentBeats=incBs;
    const ft=mv.beats.find(b=>b.type==='fulltime');
    if(ft){
      mv.score=[ft.score[0],ft.score[1]];
      mv.rating=ft.rating; mv.win=ft.win; mv.draw=ft.draw;
      mv.goals=ft.goals; mv.assists=ft.assists; mv.keyPasses=ft.keyPasses;
      mv.tackles=ft.tackles; mv.minutes=ft.minutes; mv.subbed=ft.subbed;
      mv.motm=ft.motm; mv.concededPersonal=ft.concededPersonal||0;
      mv.contribution=ft.contribution||mv.contribution;
    }
  });
  const m=mT;
  m.altTempo=mF;      /* 下半场加快节奏版 */
  m.altCautious=mC;   /* 下半场小心谨慎版 */
  viewRound++;

  if(auto){
    /* 自动模拟：无播放层，直接按战术版结算 */
    settleMatchWith(m,daysTrained,fx,roundNo,kmB2);
    renderAll();
    const res=m.win?'胜':m.draw?'平':'负';
    toast(`模拟完成：${m.score[0]}-${m.score[1]} ${res} ${fx.opp} · ${m.played?`评分 ${m.rating.toFixed(1)}`:(m.injured?'伤缺':'未登场')}${note?' · '+note:''}`);
    /* 1205.0c：自动模拟受伤 → 弹一次队医报告（优先于月报） */
    if(!maybeShowInjury()) maybeShowReport();
    return;
  }

  /* 播放模式：结算推迟到比赛层关闭 —— 半场可能切换到自由版，
     必须用玩家实际选择的版本入账（否则数据 5.2 结果 6.2 两张皮）。
     double/weekNo 在此锁定：结算会推进 viewRound，关层续播周日休息日
     时再问 isDoubleWeekNow 就是下一周了（杯赛日会凭空消失）。 */
  pendingSettle={daysTrained,fx,roundNo,double:isDoubleWeekNow(G),weekNo:roundNo,km:kmB2};
  startMatchPlayback(m,fx,roundNo,[],[]);
}

/* ---------- 结束赛季 ---------- */
function endSeason(){
  if(!G||G.retired) return;
  while(viewRound<fixtures.length){
    /* 1203.11：训练必须先于杯赛结算 —— 与手动/模拟同一时序，
       否则训练从杯赛赛后体能起算整周恢复，把杯赛消耗抹掉。 */
    const p=G.trainPlan||{line:trainLine,nature:trainNature,days:3,picks:[]};
    if(!weekTrained(G)) doTraining(p.line,p.nature,p.days,p.picks||[]);
    /* 1203 Phase C：收官也要把杯赛踢完，否则签表停在半路，
       赛季归档拿不到冠军、下季社区盾资格判错。 */
    const shieldWk=shieldPending(G);
    /* 1205.16 B2：收官路径同样要采关键战判定（杯赛在推进 roundIdx 前、
       联赛在 viewRound++ 前）。收官没有过场层，只入账 —— 玩家赛后
       在现状面板与生涯大事记里读得到，不会因为走了自动收官就丢后果。 */
    const kcB2=keyMatchSample(G);
    if(cupWeekPreview(G)){
      const crE=cupPlayWeek(cupAutoAppearance(G),G);
      if(crE&&!crE.bye&&kcB2&&kcB2.kind==='cup'){
        const cmE=crE.m;
        settleKeyMatch(G,{win:cmE.penalties?!!cmE.penWin:!!cmE.win,draw:false,
          champion:!!(crE.res&&crE.res.won)},kcB2);
      }
    }
    /* 揭幕周（社区盾）本周没有联赛，踢完进下一周再练再踢 */
    if(shieldWk) continue;
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    /* 杯赛结算会改体能与名次，联赛判定要在踢之前重新采一次 */
    const kmB2=keyMatchSample(G);
    const m=simMatch(G,fx.opp,fx.home,'normal');
    const days=weekTrained(G)?(G.trainDays||0):0;
    /* 先自增再结算：applyWeekResult 用 viewRound-1 作为联赛轮次，
       与 playMatch 的时序保持一致（否则比分记到上一轮）。 */
    viewRound++;
    if(kmB2&&kmB2.kind!=='cup') settleKeyMatch(G,{win:!!m.win,draw:!!m.draw},kmB2);
    applyWeekResult(m,days);
  }
  /* 赛季末：先出「整季成长报告」（1~38 轮全部训练与比赛）。
     applyWeekResult 在最后一轮已把整季累计打包成 seasonTail 报告，
     这里先弹报告，玩家点「知道了」再继续赛季结算。 */
  const tail=takePendingReport();
  if(tail){
    showMonthReport(tail);
    const ok=$('#rp-ok');
    if(ok) ok.onclick=()=>{ closeMonthReport(); finishSeason(); };
    return;
  }
  finishSeason();
}
function finishSeason(){
  if(!G||G.retired) return;
  /* 快照赛季进球/助攻后再推进赛季（advanceSeason 会清空 seasonStats） */
  const seasonGoalsSnapshot=G.seasonStats?G.seasonStats.goals:0;
  const seasonAssistsSnapshot=G.seasonStats?G.seasonStats.assists:0;
  const res=advanceSeason();
  /* 1205.1 P3：赛季推进产生的教练/管理层消息（换帅、目标达成/未达成、
     袖标交还）先取出来暂存 —— startSeason 与成绩单会重渲染多次，
     消息队列必须只消费一次。成绩单确认后由 flushCoachNews 播提示。 */
  const coachNews=takeCoachNews(G);
  /* 供休赛期过场文案读取（升级/降级赛季有不同开场白） */
  G.promotedThisSeason=!!res.summary.promoted;
  G.relegatedThisSeason=!!res.summary.relegated;
  const unl=checkAchievements({season:true, seasonGoals:seasonGoalsSnapshot,
    seasonAssists:seasonAssistsSnapshot,
    /* 1205.2 第 4 问：必须带上**赛季所在级别**。此刻 G.clubTier 已被
       advanceSeason 自减（英冠夺冠升英超后已是 1），只传 trophy:true
       会让引擎把英冠冠军误判成英超冠军。summary.tier 是自减前的快照。 */
    trophy:res.summary.standing===1, trophyTier:res.summary.tier,
    promoted:res.summary.promoted});
  const s=res.summary;
  if(res.retired){
    const lines=[
      `${s.club} · ${tierName(s.tier)} 赛季结算`,
      `出场 ${s.apps} · 进球 ${s.goals} · 助攻 ${s.assists} · 场均评分 ${s.avgRating||'—'}`,
      `新赛季你的年龄：${s.age} 岁`,
      ...unl.map(u=>`成就解锁：${u.name}`)
    ];
    showRetire(lines);
    saveChecked(); renderAll();
    return;
  }
  /* startSeason 会清空 offers —— 先暂存，成绩单确认后再放回展示转会 */
  const pendingOffers=G.offers||[];
  startSeason();
  G.offers=pendingOffers;
  saveChecked();
  offseasonPending=true;
  /* 1205.4 F1：教练/管理层消息不再 setTimeout 串播（旧版 1200+i*2600
     被 3200ms 单例 toast 互相覆盖，换帅/目标结算玩家根本读不到）。
     改走成绩单第 4 参：以 rp-news 行并入，随逐项落下动画持久展示，
     玩家确认前一直可读。文案单一来源 coachNewsText（engine）。 */
  showSeasonReport(s,unl,pendingOffers,coachNews);
  renderAll();
}

/* ---------- 赛季成绩单（逐项落下 + D~S 分级，确认后再看转会） ---------- */
const REPORT_ROWS=[
  s=>({k:'出场次数', v:s.apps>0?s.apps+' 场'+(s.cupApps?`（联赛 ${s.apps-s.cupApps} + 杯赛 ${s.cupApps}）`:''):'一场没上，枯坐板凳的一季'}),
  s=>({k:'进球',     v:s.goals+' 球'+(s.cupGoals?`（含杯赛 ${s.cupGoals}）`:'')}),
  s=>({k:'助攻',     v:s.assists+' 次'+(s.cupAssists?`（含杯赛 ${s.cupAssists}）`:'')}),
  s=>({k:'场均评分', v:s.avgRating?s.avgRating.toFixed(1):'—'}),
  s=>({k:'联赛排名', v:s.standing===1?'冠军！':(s.standing+' 名')}),
  /* 1203 Phase C：杯赛战绩。只列真正参赛的项目，
     无资格的（如低级别球队的社区盾）不占版面。 */
  s=>{
    const c=s.cups;
    if(!c) return null;
    const parts=CUP_ORDER.filter(id=>c[id]&&c[id].joined).map(id=>{
      const x=c[id];
      return `${x.name} ${x.won?'冠军':x.reached}`;
    });
    return parts.length?{k:'杯赛战绩', v:parts.join(' · ')}:null;
  },
  s=>({k:'个人影响', v:(s.impact>0?'+':'')+(s.impact||0).toFixed(1)+
      `（攻 ${(s.impactAtk||0).toFixed(1)} / 策 ${(s.impactOrg||0).toFixed(1)} / 守 ${(s.impactDef||0).toFixed(1)}）`}),
  /* 1205.0b：个人荣誉行。夺魁写奖项名 + 产量；没夺魁但差得不多（前三）
     写「差几球」—— 让玩家知道门槛在哪，而不是只看到一片空白。
     出场没达门槛就明说门槛，这是评选标准的一部分，不该藏着。 */
  s=>{
    const a=s.awards;
    if(!a) return null;
    const parts=[];
    AWARD_DEFS.forEach(def=>{
      const r=a[def.id];
      if(!r) return;
      if(r.won) parts.push(`${def.name}（${r.value} ${def.unit}）`);
      else if(!r.eligible) parts.push(`${def.name}未达出场门槛（${r.apps}/${r.minApps} 场）`);
      else if(r.rank<=3) parts.push(`${def.name}第 ${r.rank}（${r.value} ${def.unit}，距榜首 ${Math.max(0,r.leader-r.value)}）`);
    });
    return parts.length?{k:'个人荣誉', v:parts.join(' · ')}:null;
  },
  s=>({k:'球队动向', v:s.promoted?'升级成功！':s.relegated?'不幸降级…':
        /* 顶级联赛无升级、最低级别无降级：边界赛季用真实表述。
           1205.4 M5：英超前三/前四~六不再承诺欧战资格（金字塔世界
           没有欧战赛事，那是假回报）。改为真实回报：前三声望 +3
           （advanceSeason 既有通道）+ 争冠集团洗牌；前四~六留在
           上游集团。leagues.js 的内部实力分层名不受影响。
           1205.19 C1：欧战赛事**真的存在了**（drama/brutal 专属），
           「拿到席位」不再是假承诺 —— 但只在 s.euroQualified===true
           （引擎按真实资格判定后写入 seasonSummary）时才说。
           手造 summary（无此字段）/ stable 档 → 走下面的旧分支，
           文案逐字不变（M5 锁继续守着「不许凭空承诺」）。 */
        s.euroQualified===true?'拿到欧洲冠军杯席位！下季多一条战线，声望 +3':
        s.standing===1?'卫冕联赛冠军！':
        (s.tier===1&&s.standing<=3)?'英超前三，声望 +3，豪门关注你的表现':
        (s.tier===1&&s.standing<=6)?'英超上游，球队留在争冠集团边缘':
        (s.tier===5&&s.standing>=18)?'保级成功，留在这个级别':
        '排名和去年差不多，球队还在原地'}),
  /* 1205.8 N5：成熟期突破（中流砥柱专属）。只在真的触发时渲染 ——
     天才/弃子与未达 A 档的赛季拿不到这一行，版面逐比特不变。
     文案必须说清「这是表现换来的潜力上限抬升」，不是白送：
     门槛（A 档）、增量（+30 = 单属性上限 +2）、剩余次数都写出来。 */
  s=>{
    const mb=s.maturityBreak;
    if(!mb) return null;
    const left=MATURITY_BREAK_MAX-mb.count;
    return {k:'成熟期突破',
      v:`A 档赛季换来潜力上限 ${mb.paBefore} → ${mb.pa}（+${mb.gain}，单属性上限 +2）· `+
        (left>0?`生涯还剩 ${left} 次机会`:`生涯 ${MATURITY_BREAK_MAX} 次机会已用完`)};
  }
];
function seasonGrade(s){
  /* 加权：赛季贡献 40% + 场均评分 60%。
     · 出场数不参与打分——没有伤病系统，出场多少由定位决定（循环论证）
     · 荣誉不参与打分——赛果已计入评分（胜负修正），再算等于双重计权
     · 贡献按位置分化：前锋看球/助，中场看助/关键传球，后卫看关键防守
       满额目标 = 该位置顶级球员一个赛季的合理产出
     满额表 GRADE_TARGET 在 data.js（与 engine.isSGradeSeason 共用单一来源） */
  const tgt=gradeTargetOf(s);
  /* 1203.23：中场三角色满额随星级放宽（与 engine.seasonGradeScore 同口径）：
     5★ ×1.5（t³ 门控）。用户定标前腰 10+20 后 5★ 中场产出期望更高，
     满额不放宽则 S 批发。老存档无 stars → 按 4★ 兜底。 */
  const midRole=['AM','box2box','DM'].indexOf(s.role)>=0;
  const tG=clamp(((s.stars||4)-3)/2,0,1);
  /* 1205.3 方案 A：分母乘 gradeMul（与 engine.seasonGradeScore 同口径）——
     级别产量闸门 × 年轻折扣的出场加权均值，advanceSeason 归档。
     英超成年/老存档恒 1，成绩单旧口径逐比特不变。 */
  const tgtImpact=tgt.impact*gradeMulOf(s)*(midRole?(1+0.5*tG*tG*tG):1);
  /* 贡献分：impact 为主指标（三维合计，含个人失误丢球的负分），球/助作辅助上限
     1203 Phase C：杯赛让一季最多 48 场。出场 >38 时把贡献折算回 38 场基准，
     与 engine.seasonGradeScore 同口径 —— 评级衡量「每场踢得多好」，不是「踢了多少场」。 */
  const apps=s.apps||0;
  const impRaw=Math.max(0,s.impact||0);
  const imp=(apps>38)?impRaw*38/apps:impRaw;
  const impScore=clamp(imp/tgtImpact,0,1);
  /* 评分分：6.0 = 联赛中位 → 0 分；7.4 = 整季持续高光 → 满分
     （1203.16：旧满额 7.6 实测不可达，与 engine.seasonGradeScore 同步） */
  const noApps=s.apps===0;
  const rating=noApps?0:clamp(((s.avgRating||5.5)-6.0)/1.4,0,1);
  const score=impScore*0.4+rating*0.6;
  if(noApps) return {g:'D',note:'枯坐板凳的一季，数据栏一片空白。',cls:'gr-d'};
  if(score>=0.82) return {g:'S',note:'传奇一季。看台上开始有人穿印着你名字的球衣。',cls:'gr-s'};
  if(score>=0.64) return {g:'A',note:'出色的赛季，终场哨响时球迷为你起立鼓掌。',cls:'gr-a'};
  if(score>=0.45) return {g:'B',note:'稳健的一季，教练组在总结会上点了你的名。',cls:'gr-b'};
  if(score>=0.26) return {g:'C',note:'有闪光，但不多。下赛季得拿出更硬的东西。',cls:'gr-c'};
  return {g:'D',note:'艰难的一季。报纸上开始出现质疑你的声音。',cls:'gr-d'};
}
function showSeasonReport(s,unl,pendingOffers,news){
  const token=trainCineToken();   /* 复用动画令牌防重入 */
  /* 赛季成绩单用独立的 sr-* id：月报面板（ov-report）也有一套 rp-*，
     此前两个面板共用 rp-title，querySelector 永远命中 DOM 在前的月报 span，
     成绩单标题从未被更新过。 */
  $('#sr-title').textContent=s.season+' 赛季 · '+s.club;
  $('#sr-sub').textContent=tierName(s.tier)+' · '+s.age+' 岁 · 第 '+G.season+' 赛季生涯';
  /* Phase D：头部挂俱乐部队徽。身份键优先 —— 升级后 s.tier 是新级别，
     但徽必须还是出身队的（clubCrestKey）；老档没有键才按名字反查。 */
  const crestEl=$('#sr-crest');
  if(crestEl) crestEl.innerHTML=crestHtml(s.tier,null,s.club,44,
    (G&&G.clubName===s.club&&G.clubCrestKey)?G.clubCrestKey:null);

  /* Phase D 重排版：前四项（出场/进球/助攻/评分）升格 2×2 大数字卡，
     后四项（排名/杯赛/影响/动向）保留逐行清单。大数字卡与休赛期回顾
     的 stat-card 同款 —— 先看到「踢了多少、进了多少」，再读细节。 */
  const cardsBox=$('#sr-cards');
  const CARD_DEFS=[
    {n:s.apps,l:'出场',sub:s.cupApps?`联赛 ${s.apps-s.cupApps} + 杯赛 ${s.cupApps}`:(s.apps?'':'枯坐板凳的一季')},
    {n:s.goals,l:'进球',sub:s.cupGoals?`含杯赛 ${s.cupGoals}`:'',hi:s.goals>=15},
    {n:s.assists,l:'助攻',sub:s.cupAssists?`含杯赛 ${s.cupAssists}`:'',hi:s.assists>=10},
    {n:s.avgRating?s.avgRating.toFixed(1):'—',l:'场均评分',sub:'',hi:(s.avgRating||0)>=7.0}
  ];
  if(cardsBox){
    cardsBox.innerHTML=CARD_DEFS.map(c=>
      `<div class="sr-card${c.hi?' hi':''}"><b>${c.n}</b><span>${c.l}</span>${c.sub?`<small>${c.sub}</small>`:''}</div>`).join('');
  }
  const rows=$('#sr-rows'); rows.innerHTML='';
  REPORT_ROWS.slice(4).forEach(f=>{
    const d=f(s);
    if(!d) return;                 /* 条件行（如无杯赛时的杯赛战绩）返回 null */
    const row=document.createElement('div');
    row.className='rp-row';
    row.innerHTML=`<span class="rp-k">${d.k}</span><b class="rp-v">${d.v}</b>`;
    rows.appendChild(row);
  });
  const unlRow=unl.length?unl.map(u=>u.name).join(' · '):'';
  if(unlRow){
    const row=document.createElement('div');
    row.className='rp-row rp-achv';
    row.innerHTML=`<span class="rp-k">成就解锁</span><b class="rp-v">${unlRow}</b>`;
    rows.appendChild(row);
  }
  /* 1205.4 F1：更衣室动态（换帅/管理层目标/袖标）并入成绩单持久展示。
     旧版 setTimeout 串播被单例 toast 互相覆盖，关键新闻读不到；
     现在以 rp-news 行随逐项落下动画出现，确认前一直可读。
     文案单一来源 coachNewsText（engine），与周中 flushCoachNews 同口径。
     无新闻（stable / 本季无变动）不渲染空行。第 4 参缺省兼容旧 3 参调用。 */
  if(Array.isArray(news)&&news.length){
    news.forEach(n=>{
      const txt=coachNewsText(n);
      if(!txt) return;
      const row=document.createElement('div');
      row.className='rp-row rp-news';
      row.innerHTML=`<span class="rp-k">更衣室动态</span><b class="rp-v">${txt}</b>`;
      rows.appendChild(row);
    });
  }
  const grade=seasonGrade(s);
  const gEl=$('#sr-grade');
  gEl.textContent='—';
  gEl.className='rp-grade '+grade.cls;
  $('#sr-grade-note').textContent='';
  $('#sr-confirm').style.visibility='hidden';
  $('#report-layer').classList.add('show');

  /* 逐项落下 → 最后砸出评级（大数字卡先落，清单行随后） */
  (async()=>{
    const cardItems=cardsBox?cardsBox.querySelectorAll('.sr-card'):[];
    for(const it of cardItems){
      if(token!==trainCineToken.n) return;
      await wait(200);
      it.classList.add('dropped');
    }
    const items=rows.querySelectorAll('.rp-row');
    for(const it of items){
      if(token!==trainCineToken.n) return;
      await wait(240);
      it.classList.add('dropped');
    }
    await wait(350);
    if(token!==trainCineToken.n) return;
    gEl.classList.add('slammed');
    gEl.textContent=grade.g;
    $('#sr-grade-note').textContent=grade.note;
    await wait(500);
    if(token!==trainCineToken.n) return;
    $('#sr-confirm').style.visibility='visible';
  })();

  $('#sr-confirm').onclick=()=>{
    if(token!==trainCineToken.n) return;
    $('#report-layer').classList.remove('show');
    /* 进入休赛期界面：合同 / 报价 / 退役 都在这儿处理。
       整季成长报告已在 endSeason（赛季结算之前）弹过，这里不再补弹。 */
    showOffseason();
  };
}

/* ---------- 退役生涯报告（Phase D：独立报告层） ----------
   旧版是 showMatchLayer 纯文字 + ═══ 分隔线，退役这种「盖棺定论」
   的时刻配不上它的分量。新版独立报告层：墨底金字头部 → 评级砸章 →
   生涯总账四卡 → 冠军墙 → 最佳赛季 → 结语。两个入口共用：
     · retireFlow()：合同面板主动退役（retire(G) 已算好 legacy）
     · finishSeason()：年龄到限自动退役（advanceSeason 内已 retire） */
function showRetire(baseLines){
  const layer=$('#retire-layer');
  if(!layer){ /* 老结构页面兜底：退回纯文字 */
    showMatchLayer(baseLines||[],'退役');
    $('#btn-again').style.display='block';
    return;
  }
  const token=trainCineToken();
  const cs=G.careerStats;
  const avg=cs.ratings.length?(cs.ratings.reduce((a,b)=>a+b,0)/cs.ratings.length).toFixed(2):'—';
  const lg=G.legacy||{grade:'D 平凡生涯',sSeasons:0};
  const gLetter=(lg.grade||'D').charAt(0);
  const gCls={S:'gr-s',A:'gr-a',B:'gr-b',C:'gr-c',D:'gr-d'}[gLetter]||'gr-d';
  const seasons=G.history.length;
  const years=seasons?`${G.history[0].season}–${G.history[seasons-1].season}`:'';
  $('#rt-title').textContent=`${G.name} · 生涯报告`;
  $('#rt-sub').textContent=`${seasons} 个赛季${years?' · '+years:''} · ${G.position}`;
  const gEl=$('#rt-grade');
  gEl.textContent=lg.grade;
  gEl.className='rt-grade '+gCls;
  $('#rt-grade-note').textContent='';
  /* 1205.14 A1（P5）：评级分量披露。
     分数与构成全部读 G.legacy.parts（retire 时引擎算好），UI 不重算公式。
     老存档 legacy 无 parts → 整块隐藏：不伪造构成，也不拿新公式
     给旧分数编一套解释（两张皮）。门槛刻度读引擎 LEGACY_TH 同源。 */
  const partsEl=$('#rt-parts');
  if(partsEl){
    if(lg.parts){
      const effN=G.history.filter(h=>(h.apps||0)>=LEGACY_EFF_APPS).length;
      const rows=[
        {l:'巅峰能力',v:lg.parts.ca,d:'min(退役,巅峰)×'+LEGACY_CA_K},
        {l:'有效赛季',v:lg.parts.eff,d:effN+' 季×'+LEGACY_EFF_K+'（单季≥'+LEGACY_EFF_APPS+'场）'},
        {l:'生涯进球',v:lg.parts.goals,d:'≤'+LEGACY_GOAL_CAP+'球×'+LEGACY_GOAL_K},
        {l:'冠军（按级别）',v:lg.parts.trophies,d:'英超30/英冠18/杯赛12起 ×'+LEGACY_TROPHY_MUL},
        {l:'S 级赛季',v:lg.parts.s,d:(lg.sSeasons||0)+' 季×'+LEGACY_S_K},
        {l:'个人荣誉',v:lg.parts.awards,d:(G.awards||[]).length+' 项×'+LEGACY_AWARD_K},
        {l:'生涯声望',v:lg.parts.rep,d:'rep×'+LEGACY_REP_K}
      ];
      partsEl.innerHTML=`<div class="rt-lab">评级构成 · ${lg.score} 分</div>`
        +rows.map(r=>`<div class="rt-p-row"><span>${r.l}</span><i>${r.d}</i><b>${Math.round(r.v)}</b></div>`).join('')
        +`<div class="rt-p-th">门槛 S≥${LEGACY_TH.S} · A≥${LEGACY_TH.A} · B≥${LEGACY_TH.B} · C≥${LEGACY_TH.C}</div>`;
      partsEl.style.display='';
    }else{
      partsEl.innerHTML='';
      partsEl.style.display='none';
    }
  }
  /* 生涯总账四卡 */
  const stats=[
    {n:cs.apps,l:'出场'},
    {n:cs.goals,l:'进球'},
    {n:cs.assists,l:'助攻'},
    {n:avg,l:'生涯评分'}
  ];
  $('#rt-stats').innerHTML=stats.map(c=>
    `<div class="rt-stat"><b>${c.n}</b><span>${c.l}</span></div>`).join('');
  /* 冠军墙（1205.0b：分组计数 + 奖杯小素材，无 emoji） */
  $('#rt-trophies').innerHTML=`<div class="rt-lab">冠军室 · ${G.trophies.length} 座</div>
    ${G.trophies.length?trophyWallHtml(G,true)
      :'<span class="muted">没有奖杯，但草皮记得每一个夜晚。</span>'}
    <div class="rt-lab rt-lab-2">个人荣誉 · ${(G.awards||[]).length} 项</div>
    ${(G.awards||[]).length?honorWallHtml(G)
      :'<span class="muted">没有个人奖项 —— 但每一次跑动都算数。</span>'}`;
  /* 最佳赛季：S 级赛季数 + 单季最高进球（玩家最想被记住的两件事） */
  const bestGoals=G.history.reduce((m,h)=>Math.max(m,h.goals||0),0);
  const bestSeason=G.history.find(h=>(h.goals||0)===bestGoals&&bestGoals>0);
  $('#rt-seasons').innerHTML=`<div class="rt-lab">生涯高光</div>
    <div class="rt-s-row"><span>S 级赛季</span><b>${lg.sSeasons||0} 个</b></div>
    <div class="rt-s-row"><span>单季最多进球</span><b>${bestGoals} 球${bestSeason?'（'+bestSeason.season+' 赛季 · '+bestSeason.club+'）':''}</b></div>
    <div class="rt-s-row"><span>冠军总数</span><b>${G.trophies.length} 座</b></div>
    <div class="rt-s-row"><span>射手王 / 助攻王</span><b>${awardCount(G,'topScorer')} 次 / ${awardCount(G,'topAssist')} 次</b></div>`;
  $('#rt-epilogue').textContent='多年以后，仍会有老球迷指着荣誉墙上的球衣，讲起你在这片草皮上的夜晚。';
  layer.classList.add('show');
  /* 评级砸章 → 四卡逐张落下 → 结语浮现 */
  (async()=>{
    await wait(300);
    if(token!==trainCineToken.n) return;
    gEl.classList.add('slammed');
    $('#rt-grade-note').textContent={
      S:'传奇巨星。你的名字会被写进这家俱乐部的历史。',
      A:'金球候选。差一点就摸到最高的那层天。',
      B:'知名球星。球迷会记得你最好的那些夜晚。',
      C:'主力球员。一支球队记得住的名字。',
      D:'平凡生涯。但每一场都是真的踢过。'
    }[gLetter]||'';
    const items=$('#rt-stats').querySelectorAll('.rt-stat');
    for(const it of items){
      if(token!==trainCineToken.n) return;
      await wait(220);
      it.classList.add('dropped');
    }
  })();
  const again=$('#rt-again');
  if(again) again.onclick=()=>location.reload();
  /* 1204.6：退役不是终点 —— 「回看生涯数据」收起报告层回到主屏，
     生涯/成就/数据面板全部可开（底栏比赛按钮保持禁用）。
     旧版只有「再踢一辈子」一个出口，退役后想再看一眼生涯只能重开。 */
  const review=$('#rt-review');
  if(review) review.onclick=()=>{
    layer.classList.remove('show');
    switchScreen('main');
    renderAll();
    openPanel('ov-career');
  };
}

/* ---------- 赛季开始：处境介绍 ---------- */
function showSeasonIntro(){
  if(!G) return;
  if(G.introSeason===G.season) return;   /* 本赛季已经看过 */
  G.introSeason=G.season;
  /* 先拿英文档位 id，再分别取中文名和说明；不要先转中文再去查表 */
  const bandId=bandOf(G.clubTier,G.clubIdx)||'safe';
  const bandName=BAND_LABEL[bandId]||'中游';
  const bandNote={
    title:'更衣室的墙上只挂冠军照片。这里的耐心很薄，踢不好就得让位。',
    upper:'球队想往上冲，训练场边总有人盯着你的每一次触球。',
    safe:'中游的日子不算刺激，但稳定发挥就能把位置坐稳。',
    releg:'积分榜压得人喘不过气，教练只想要能立刻上场拼的人。'
  }[bandId]||'稳定发挥就有机会。';
  $('#it-kicker').textContent=`第 ${G.season} 赛季 · ${G.age} 岁`;
  $('#it-club').textContent=myClubName(G);
  $('#it-tier').textContent=tierName(G.clubTier);
  $('#it-band').textContent=bandName;
  $('#it-role').textContent=ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—';
  $('#it-note').textContent=bandNote;
  $('#ov-intro').classList.add('show');
  const ok=$('#btn-intro-ok');
  if(ok) ok.onclick=()=>{ $('#ov-intro').classList.remove('show'); saveChecked(); };
}

/* ============================================================
   休赛期：上赛季回顾 / 当前合同 / 退役 / 主动示好
   （1204.3：购买报价模块移除 —— 转会只走主动示好，
     被动合同只剩母队续约，入口收进「当前合同」面板）
   ============================================================ */
function offerKind(o){ return o.kind||'contract'; }
function buyOffers(){ return (G&&G.offers||[]).filter(o=>['renew','approach'].includes(offerKind(o))); }

function showOffseason(){
  switchScreen('offseason');
  renderOffseason();
  refitTiles();          /* v1202.1：休赛期 2×2 网格要独立量一次 */
  saveChecked();
}

function renderOffseason(){
  if(!G) return;
  const os=G.offseasonInfo||{};
  $('#os-title').textContent=`第 ${G.season} 赛季 · 休赛期`;
  const club=myClubName(G);
  $('#os-sub').textContent=`${club} · ${tierName(G.clubTier)}`;

  /* 上赛季回顾封面（1203.13）：不点开就能扫到结论。
     模拟赛季的玩家一场比赛都没看过，他要的第一样东西是「盖棺定论」——
     评级大字 + 球队成了什么事 + 一句人话。数据细节留到点开之后。 */
  renderReviewCover();

  /* 合同 */
  $('#os-contract-main').textContent=`${G.contractYears>0?G.contractYears+' 年':'即将到期'}`;
  $('#os-contract-sub').textContent=`周薪 ${moneyWk(G.salary)} · 定位 ${ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'}`;

  /* 退役（v1202.9：取消 30 岁下限 —— 想什么时候挂靴都行，
     强制退役由引擎在 36 岁后按概率接管，见 engine.js 赛季推进） */
  $('#os-retire-main').textContent='可以退役';
  $('#os-retire-sub').textContent=`${G.age} 岁 · 已踢 ${G.careerStats.apps} 场`;

  /* 1204.2 主动示好：剩余机会 + 已示好结果摘要 */
  const left=(typeof G.approachesLeft==='number')?G.approachesLeft:APPROACHES_PER_OFFSEASON;
  $('#os-approach-count').textContent=left;
  const log=G.approachLog||[];
  const got=log.filter(a=>a.offer).length;
  /* 1204.8c：已向母队提条件 → 封面直接说明转会路线关闭 */
  $('#os-approach-sub').textContent=demandMadeThisWindow(G)
    ?'已向母队提条件 · 本窗口关闭'
    :log.length
      ?`已示好 ${log.length} 家 · ${got} 家递报价`
      :'向心仪球队抛出橄榄枝';

  /* 1204.4 话语权封面：分值 + 一句「能提什么」。
     不点开也要能扫到结论 —— 玩家进休赛期最关心的是
     「我在这家俱乐部说话算不算数」。 */
  const vo=voiceScore(G);
  const $vs=$('#os-voice-score'); if($vs) $vs.textContent=Math.round(vo.total);
  const $vb=$('#os-voice-sub');
  if($vb){
    /* 1204.8c：本窗口已转会 → 封面直接说明新人身份（canDemand 全拦） */
    if(transferredThisWindow(G)){
      $vb.textContent='新东家 · 本窗口不能提条件';
    }else{
    /* 1204.8 预算制：可提清单直接问 canDemand（含预算与个数约束） */
    const okKinds=Object.keys(VOICE_REQ_MIN).filter(k=>canDemand(G,k).ok);
    const tried=(G.demandTried||[]).length;
    const grantedN=demandGrantedCount(G);
    $vb.textContent=okKinds.length
      ?`可提：${okKinds.map(k=>VOICE_REQ_INFO[k].name.replace('要求','')).join(' / ')}`
      :grantedN>=VOICE_BUDGET_MAX_REQ
        ?'本休赛期的要求已谈完'
        :tried
          ?'本季提过的都被拒了 · 攒够分量再来'
          :`分量还不够（补强需 ${VOICE_REQ_MIN.reinforce}）`;
    }
  }
  /* 1205.5 T4②：封面单一结论行 ——「本窗口你还能做什么」。
     旧版要点开示好/话语权/合同 3 个面板才能拼出全貌；
     现在一行把两条路的剩余空间讲清（确定性，零 RNG）。 */
  const $wn=$('#os-window-note');
  if($wn) $wn.textContent=windowStatusNote(G);
}
/* 本窗口还能做什么（单一结论，与 approachClub/canDemand 同口径）。
   两条路：走（示好）/ 留（提要求）。互斥规则不变，只把状态讲成人话。 */
function windowStatusNote(g){
  const gg=g||G;
  if(!gg) return '';
  const win=marketWindow(gg);
  const isWinter=win==='winter';
  const moved=transferredThisWindow(gg);
  const demanded=demandMadeThisWindow(gg);
  const left=approachesLeftOf(gg);
  const okKinds=(isWinter?WINTER_DEMAND_KINDS:Object.keys(VOICE_REQ_MIN)).filter(k=>canDemand(gg,k).ok);
  if(moved) return '刚转会到新东家 · 本窗口两条路都关闭，先踢出表现，下个窗口再谈。';
  if(isWinter&&!winterWindowOpen(gg)) return '冬窗已关闭 · 下一个转会窗口在赛季结束后的休赛期。';
  const parts=[];
  if(demanded) parts.push('已向母队开口 · 转会路线关闭（无论成败）');
  else if(left>0) parts.push(`还能示好 ${left} 家${isWinter?'（冬窗只够办一件事）':''}`);
  else parts.push('示好机会已用完');
  if(okKinds.length) parts.push(`可提要求：${okKinds.map(k=>VOICE_REQ_INFO[k].name.replace('要求','')).join(' / ')}`);
  else parts.push(demanded?'要求也已谈过':'暂无可提的要求');
  if(!demanded&&left>0&&okKinds.length) parts.push('注意：向母队开口后，本窗口不能再示好（二选一）');
  return parts.join(' · ');
}

/* ============================================================
   1204.2 主动示好面板
   ------------------------------------------------------------
   两级浏览：联赛 tab（5 级）→ 球队列表（20 支）。
   每支球队展示「兴趣预览」（确定性，不耗 RNG）：能力匹配+处境需求+表现声望。
   点「示好」才掷骰定最终兴趣（approachClub 消耗一次机会 + 一次 RNG）。
   兴趣 ≥60 → 报价插到 offers 最前，面板里直接给「查看报价」入口。 */
let apTier=1;   /* 当前浏览的联赛级别（默认开玩家所在级） */
/* 1205.5 T4①：兴趣不足的行默认折叠（信息不丢，一键展开）。
   100 行浏览里绝大多数是无效选项 —— 首季玩家对 t1~t3 全灭，
   却仍要逐 tab 翻完才能发现。折叠把「有效选项」直接摆到眼前。 */
let apShowAll=false;
/* 该级别有几家「预览兴趣 ≥ 阈值」的可签队（确定性，与 interestBase 同源，零 RNG）。
   母队不计。tab 角标用它，让玩家不点开就知道哪级有戏。 */
function apSignableCount(tier,summary){
  const strength=leagueStrength(tier,null,null,null,false,null,null,0,
    tier===G.clubTier?(G.squadShift||null):null);
  let n=0;
  strength.forEach((t,idx)=>{
    if(tier===G.clubTier&&idx===G.clubIdx) return;
    if(interestBase(G,tier,idx,summary).total>=INTEREST_THRESHOLD) n++;
  });
  return n;
}
function renderApproach(){
  if(!G) return;
  apTier=G.clubTier;   /* 每次打开默认回到本级别 */
  apShowAll=false;     /* 每次打开默认折叠（T4①） */
  renderApproachBody();
}
function renderApproachBody(){
  /* 1205.0 P2c：机会数按窗口现算（夏窗 3 / 冬窗 1），不再直读 approachesLeft
     —— 那是跨窗口共用的旧字段，冬窗读它会显示夏窗剩下的次数。 */
  const win=marketWindow(G);
  const isWinter=win==='winter';
  const left=approachesLeftOf(G);
  const title=$('#ap-title');
  if(title) title.textContent=isWinter?'主动示好 · 冬窗':'主动示好';
  /* 1204.8c：本窗口已向母队提过条件 → 转会路线封死（与 approachClub 同口径） */
  const demandLocked=demandMadeThisWindow(G);
  const closed=isWinter&&!winterWindowOpen(G);
  $('#ap-chance').textContent=demandLocked
    ?'本窗口已向母队提条件 · 转会路线关闭'
    :closed?'冬窗已关闭'
    :`剩余机会 ${left}${isWinter?'（冬窗只够办一件事）':''}`;
  /* 联赛 tab（1205.5 T4①：带「可签 N」角标 —— 不点开就知道哪级有戏） */
  const tabs=$('#ap-tabs'); tabs.innerHTML='';
  const summary=(G.history&&G.history.length)?G.history[G.history.length-1]:null;
  for(let t=1;t<=5;t++){
    const b=document.createElement('button');
    b.className='ap-tab'+(t===apTier?' on':'');
    const n=apSignableCount(t,summary);
    b.innerHTML=`${tierName(t)}${n>0?`<span class="ap-tab-n">可签 ${n}</span>`:''}`;
    b.onclick=()=>{ apTier=t; apShowAll=false; renderApproachBody(); };
    tabs.appendChild(b);
  }
  /* 球队列表：leagueStrength 纯确定性，不耗 RNG。
     1205.0 P2a：带上本季班底漂移偏移量，让预览与真实对局同一份强度。
     1205.5 T4①：先算全部 20 行的兴趣，按「可签（≥60）置顶 → 兴趣降序」
     稳定排序；低于阈值的默认折叠成一行计数（可展开，信息不丢）。
     母队行保留原位语义：排序时母队视为兴趣 -1 沉底，但按钮仍禁用。 */
  const list=$('#ap-list'); list.innerHTML='';
  const strength=leagueStrength(apTier,null,null,null,false,null,null,0,
    apTier===G.clubTier?(G.squadShift||null):null);
  const log=(G.approachLog||[]).filter(a=>recWindow(a)===win);
  const rowsData=strength.map((t,idx)=>{
    const isOwn=(apTier===G.clubTier && idx===G.clubIdx);
    const base=interestBase(G,apTier,idx,summary);
    return {t,idx,isOwn,base,done:log.find(a=>a.key===apTier+':'+idx)};
  });
  /* 稳定排序：可签在前，其余按兴趣降序；母队沉底 */
  rowsData.sort((a,b)=>{
    if(a.isOwn!==b.isOwn) return a.isOwn?1:-1;
    const sa=a.base.total>=INTEREST_THRESHOLD?1:0, sb=b.base.total>=INTEREST_THRESHOLD?1:0;
    if(sa!==sb) return sb-sa;
    return b.base.total-a.base.total;
  });
  const foldable=rowsData.filter(r=>!r.isOwn&&r.base.total<INTEREST_THRESHOLD&&!r.done);
  const hiddenN=(!apShowAll)?foldable.length:0;
  rowsData.forEach(({t,idx,isOwn,base,done})=>{
    /* 折叠：低兴趣且未示好过的行默认收起（已示好过的保留 —— 那是玩家的记录，
       下方示好记录区也有摘要，但行内「已递报价/已婉拒」状态更直观） */
    if(!apShowAll&&!isOwn&&base.total<INTEREST_THRESHOLD&&!done) return;
    const row=document.createElement('div');
    row.className='ap-club';
    row.dataset.key=apTier+':'+idx;
    const bandTxt=BAND_LABEL[base.band]||'';
    const cls=base.total>=70?'hi':base.total>=55?'mid':'lo';
    row.innerHTML=`${crestHtml(apTier,idx,t.name,34)}
      <div class="ap-club-info">
        <div class="ap-club-name">${t.name}${isOwn?' <span class="tag t'+apTier+'">母队</span>':''}</div>
        <div class="ap-club-meta">${bandTxt} · 兴趣预览 ${base.fit.toFixed(0)}+${base.need}+${base.rep.toFixed(0)}</div>
      </div>
      <div class="ap-interest ${cls}"><b>${base.total.toFixed(0)}</b><span>兴趣</span></div>`;
    const btn=document.createElement('button');
    btn.className='ap-btn';
    if(isOwn){ btn.textContent='母队'; btn.disabled=true; }
    else if(done){ btn.textContent=done.offer?'已递报价':'已婉拒'; btn.disabled=true; btn.classList.add('done'); }
    else if(demandLocked){ btn.textContent='已提条件'; btn.disabled=true; }
    else if(closed){ btn.textContent='已关窗'; btn.disabled=true; }
    else if(left<=0){ btn.textContent='无机会'; btn.disabled=true; }
    else{
      btn.textContent='示好';
      btn.onclick=()=>doApproach(apTier,idx,t.name);
    }
    row.appendChild(btn);
    list.appendChild(row);
  });
  /* 折叠开关：一行计数 + 展开/收起（信息不丢，只是默认不打扰） */
  const fold=$('#ap-fold');
  if(fold){
    if(foldable.length>0){
      fold.style.display='';
      fold.textContent=apShowAll
        ?'收起兴趣不足的球队'
        :`其余 ${foldable.length} 家兴趣不足（预览 <${INTEREST_THRESHOLD}）· 点击展开`;
      fold.onclick=()=>{ apShowAll=!apShowAll; renderApproachBody(); };
    }else{
      fold.style.display='none';
      fold.textContent='';
      fold.onclick=null;
    }
  }
  /* 示好记录 */
  const logBox=$('#ap-log');
  if(!log.length){ logBox.innerHTML=''; return; }
  logBox.innerHTML=`<div class="ap-log-title">${isWinter?'本冬窗':'本休赛期'}示好记录</div>`+
    log.map(a=>`<div class="ap-log-row"><span>${a.club} <span class="tag t${a.tier}">${tierName(a.tier)}</span></span>
      <span class="ap-res ${a.offer?'yes':'no'}">兴趣 ${a.interest} · ${a.offer?'递报价':'婉拒'}</span></div>`).join('');
}
function doApproach(tier,idx,name){
  const res=approachClub(G,tier,idx);
  if(!res.ok){
    toast(res.reason==='demandMade'?'本窗口已向母队提过条件，不能再示好其他球队（下个窗口重开）'
      :res.reason==='windowClosed'?'冬季转会窗已关闭（第 20~23 轮开窗，只够办一件事）'
      :res.reason==='noChance'?'本窗口的示好机会用完了':res.reason==='ownClub'?'不能向母队示好':'已经向这家球队示好过了');
    return;
  }
  saveChecked();
  renderApproachBody();
  renderOffseason();
  renderMarketTile();
  /* 结果反馈：兴趣值分解 + 报价/婉拒文案 */
  const r=res.rec;
  const pct=v=>Math.round(v)+'%';
  const bar=`<div class="ap-result-bar">
      <i class="fit" style="width:${pct(r.fit)}"></i>
      <i class="need" style="width:${pct(r.need)}"></i>
      <i class="rep" style="width:${pct(r.rep)}"></i>
    </div>
    <div class="ap-result-legend"><span>能力匹配 ${r.fit.toFixed(0)}</span><span>处境需求 ${r.need}</span><span>表现声望 ${r.rep.toFixed(0)}</span><span>谈判浮动 ${r.jitter>=0?'+':''}${r.jitter}</span></div>`;
  if(res.offer){
    openConfirm(`${name} 对你很感兴趣！`,()=>{
      closePanel('ov-approach');
      showOffers({kinds:['approach']});
    },{
      sub:`兴趣值 ${res.interest} · 承诺定位 ${res.offer.role} · 周薪 ${moneyWk(res.offer.salary)}`,
      yes:'查看报价', no:'稍后再看', extra:bar
    });
    toast(`${name} 递上了报价——主动出击有回报。`);
  }else{
    const line=res.interest>=45?'对方客气地表示「目前阵容没有你的位置」':res.interest>=30?'对方看了一眼你的集锦，没有回音':'对方甚至没有回复你的经纪人';
    openConfirm(`${name} 婉拒了你的示好`,()=>{},{
      sub:`兴趣值 ${res.interest}（≥60 才会递报价）· ${line}`,
      yes:'知道了', no:'关闭', extra:bar
    });
  }
}

/* ============================================================
   上赛季回顾（1203.13）
   ------------------------------------------------------------
   玩家原话：「在休赛期里面加一个方框，可以回顾上赛季的数据和成绩」
   「要揣摩玩家心理，玩家如果模拟了赛季，进入休赛期，希望看到什么内容」。

   模拟赛季的玩家一场比赛都没看过 —— 38 轮刷过去了，他进休赛期时
   脑子里是四个问题，内容就按这个顺序给，不按数据表顺序给：
     1 我这季到底踢得怎么样？   → 评级 + 一句人话（封面就给，不点开）
     2 我的球队成了什么事？     → 冠军/升级/降级，情绪最大的落点
     3 我变强了吗、这年没白过？ → 能力/身价/评分的赛季间变化
     4 值不值得再模拟一季？     → 结尾接回报价/退役的决策
   另外他没看过任何比赛，所以「高光时刻」（整季最佳那一场）比逐场
   流水账更有价值 —— 他需要故事锚点，不是表格。

   数据全部来自 G.history 最后一条（advanceSeason 在清空 seasonStats
   之前快照）。老存档缺字段一律兜底，不报错也不伪造。
   ============================================================ */
function lastSeason(){
  const h=(G&&G.history)||[];
  return h.length?h[h.length-1]:null;
}
/* 球队这一季成了什么事：一句话 + 情绪色。
   冠军/升级/降级是玩家最在意的三件事，优先于任何个人数据。 */
function seasonTeamHeadline(s){
  if(!s) return {txt:'—',cls:''};
  const cupWon=Object.keys(s.cups||{}).filter(id=>s.cups[id]&&s.cups[id].won);
  /* 1203.21：多冠按总数动态命名 —— 联赛冠军 + 杯赛冠军一起数。
     旧版只要「联赛夺冠 + 任一冠军」就写死「双冠王」，
     三冠/四冠赛季也被压成双冠，玩家的高光被吞了。
     2 冠=双冠王、3 冠=三冠王、4 冠=四冠王（联赛+社区盾+联赛杯+足总杯）。 */
  if(s.standing===1&&cupWon.length){
    const n=1+cupWon.length;
    const CN=['','','双','三','四','五','六'];
    return {txt:(CN[n]||n)+'冠王',cls:'rv-hi'};
  }
  if(s.standing===1) return {txt:'联赛冠军',cls:'rv-hi'};
  if(s.promoted) return {txt:'升级成功',cls:'rv-hi'};
  if(cupWon.length>1){
    /* 没拿联赛但包揽多座杯赛：同样按数量命名（双冠王/三冠王） */
    const CN=['','','双','三','四','五','六'];
    return {txt:(CN[cupWon.length]||cupWon.length)+'冠王',cls:'rv-hi'};
  }
  if(cupWon.length) return {txt:`${s.cups[cupWon[0]].name}冠军`,cls:'rv-hi'};
  if(s.relegated) return {txt:'不幸降级',cls:'rv-lo'};
  /* 1205.4 M5：英超前四/前六不再写「欧冠区/欧战区」（金字塔世界无
     欧战赛事，假承诺）。改为真实回报：前三声望 +3 + 豪门关注；
     前四~六上游集团。rv-good 情绪色保留（仍是好结果）。
     1205.19 C1：真实拿到下季欧战席位时改写（s.euroQualified===true，
     引擎判定后写入）。手造 summary / stable 档无此字段 → 旧分支不变。 */
  if(s.euroQualified===true) return {txt:'英超前四 · 欧冠席位',cls:'rv-good'};
  if(s.tier===1&&s.standing<=3) return {txt:'英超前三 · 豪门关注',cls:'rv-good'};
  if(s.tier===1&&s.standing<=6) return {txt:'英超上游集团',cls:'rv-good'};
  if(s.tier===5&&s.standing>=17) return {txt:'惊险保级',cls:'rv-warn'};
  if(s.standing>=17) return {txt:'保级成功',cls:'rv-warn'};
  return {txt:`联赛第 ${s.standing} 名`,cls:''};
}
/* 封面那句人话：把「个人表现 + 球队结果」压成一句，不报数值。
   模拟玩家要的是结论，不是让他自己从数字里推。 */
function seasonOneLiner(s,grade){
  if(!s) return '还没有完成任何一个赛季。';
  if(!s.apps) return '这一季几乎没得到出场机会，数据栏一片空白。';
  const g=grade?grade.g:'C';
  const champ=s.standing===1, up=s.promoted, down=s.relegated;
  if(g==='S') return champ?'个人封顶的一季，球队也站上了最高处。':'你踢出了生涯代表作，球队却没跟上你的脚步。';
  if(g==='A'){
    if(champ) return '你是这支冠军球队真正的主角。';
    if(up) return '出色的赛季，你把球队扛了上去。';
    if(down) return '你尽力了，但一个人没能拦住整支队的下滑。';
    return '出色的赛季，终场哨响时球迷为你起立鼓掌。';
  }
  if(g==='B'){
    if(champ) return '冠军队伍里稳定的一环，你不是最亮眼但不可或缺。';
    if(up) return '稳健的一季，升级有你一份功劳。';
    if(down) return '发挥尚可，可惜球队整体没能撑住。';
    return '稳健的一季，教练组在总结会上点了你的名。';
  }
  if(g==='C'){
    if(down) return '状态起伏的一季，球队也一起掉了下去。';
    return '有闪光，但不多。下赛季得拿出更硬的东西。';
  }
  if(down) return '艰难的一季，你和球队都没能找到办法。';
  return '艰难的一季。报纸上开始出现质疑你的声音。';
}
function renderReviewCover(){
  const gEl=$('#os-review-grade'), hEl=$('#os-review-head'),
        lEl=$('#os-review-line'), sEl=$('#os-review-sub');
  if(!gEl) return;
  const s=lastSeason();
  if(!s){
    gEl.textContent='—'; gEl.className='rv-grade';
    hEl.textContent='生涯首季'; hEl.className='';
    lEl.textContent='还没有可回顾的赛季';
    sEl.textContent='踢完第一季再回来看';
    return;
  }
  const grade=seasonGrade(s);
  gEl.textContent=grade.g;
  gEl.className='rv-grade '+grade.cls;
  const head=seasonTeamHeadline(s);
  hEl.textContent=head.txt;
  hEl.className=head.cls;
  lEl.textContent=seasonOneLiner(s,grade);
  /* 脚注给三个最硬的数字：出场 / 球 / 助 + 场均。
     防守球员球助常年 0，改用「关键防守 / 零封」——不然封面永远写着 0球0助，
     等于告诉中卫「你这一季什么都没干」。 */
  const isDef=DEF_CS_POSITIONS.indexOf(s.position)>=0||DEF_CS_ROLES.indexOf(s.role)>=0;
  sEl.textContent=isDef
    ?`${s.apps} 场 · 关键防守 ${s.tackles||0} · 零封 ${s.cleanSheets||0} · 场均 ${(s.avgRating||0).toFixed(1)}`
    :`${s.apps} 场 · ${s.goals||0} 球 ${s.assists||0} 助 · 场均 ${(s.avgRating||0).toFixed(1)}`;
}

/* 成长箭头：涨绿跌红（足球语境里「变强」是好事，用通用语义色，
   不是股市涨跌色）。持平写「持平」而不是 0，避免读成「没数据」。 */
function growthCell(label,now,delta,fmt,unit){
  const f=fmt||(v=>v);
  let dTxt,dCls;
  if(delta==null){ dTxt='首季'; dCls='rv-flat'; }
  else if(delta>0){ dTxt='▲ '+f(Math.abs(delta)); dCls='rv-up'; }
  else if(delta<0){ dTxt='▼ '+f(Math.abs(delta)); dCls='rv-down'; }
  else { dTxt='持平'; dCls='rv-flat'; }
  return `<div class="rv-g-cell">
    <span class="rv-g-lab">${label}</span>
    <b class="rv-g-now">${f(now)}${unit||''}</b>
    <span class="rv-g-d ${dCls}">${dTxt}</span>
  </div>`;
}
function renderReview(){
  if(!G) return;
  const s=lastSeason();
  const title=$('#rv-title');
  if(!s){
    if(title) title.textContent='上赛季回顾';
    $('#rv-grade').textContent='—';
    $('#rv-grade').className='rv-hero-grade';
    $('#rv-head').textContent='生涯首季';
    $('#rv-note').textContent='还没有完成任何一个赛季，踢完第一季再回来看看。';
    ['#rv-stats','#rv-team','#rv-growth','#rv-best','#rv-career','#rv-history']
      .forEach(sel=>{ const el=$(sel); if(el) el.innerHTML=''; });
    $('#rv-apps-sub').textContent='—';
    $('#rv-next').textContent='';
    return;
  }
  const grade=seasonGrade(s);
  const head=seasonTeamHeadline(s);
  if(title) title.textContent=`第 ${s.season} 赛季回顾 · ${s.club}`;
  const gEl=$('#rv-grade');
  gEl.textContent=grade.g;
  gEl.className='rv-hero-grade '+grade.cls;
  $('#rv-head').textContent=`${tierName(s.tier)} · ${head.txt} · ${s.age-1} 岁`;
  $('#rv-note').textContent=seasonOneLiner(s,grade);

  /* ---- 我的数据：六张卡，与数据面板同款 ---- */
  const isDef=DEF_CS_POSITIONS.indexOf(s.position)>=0||DEF_CS_ROLES.indexOf(s.role)>=0;
  const avgMin=s.apps?Math.round((s.minutes||0)/s.apps):0;
  $('#rv-apps-sub').textContent=s.cupApps
    ?`联赛 ${s.apps-s.cupApps} 场 + 杯赛 ${s.cupApps} 场`
    :`${s.apps} 场 · 场均 ${avgMin} 分钟`;
  const cards=[
    {n:s.apps,l:'出场'},
    {n:s.goals||0,l:'进球'},
    {n:s.assists||0,l:'助攻'},
    {n:(s.avgRating||0).toFixed(1),l:'场均评分'},
    {n:s.motm||0,l:'全场最佳'},
    /* 第 6 张按位置换：防守球员看零封，进攻球员看关键传球/关键防守。
       给中卫摆一张「关键传球 3」是在夸他做了最不重要的事。 */
    isDef?{n:s.cleanSheets||0,l:'零封场次'}
         :{n:(s.position==='前锋'?Math.round(s.impactAtk||0):Math.round(s.impactOrg||0)),
           l:s.position==='前锋'?'进攻贡献':'策应贡献'}
  ];
  $('#rv-stats').innerHTML=cards.map(c=>
    `<div class="stat-card"><div class="num">${c.n}</div><div class="lab">${c.l}</div></div>`).join('');

  /* ---- 球队战绩 ---- */
  const teamRows=[];
  const standTxt=s.standing===1?'冠军':`第 ${s.standing} 名`;
  teamRows.push(['联赛名次',`${tierName(s.tier)} ${standTxt}`]);
  if(typeof s.teamPts==='number'&&s.teamPts>0) teamRows.push(['球队积分',`${s.teamPts} 分`]);
  if(s.promoted) teamRows.push(['赛季结局','升级，下赛季踢更高级别']);
  else if(s.relegated) teamRows.push(['赛季结局','降级，下赛季踢更低级别']);
  const cupIds=CUP_ORDER.filter(id=>s.cups&&s.cups[id]&&s.cups[id].joined);
  cupIds.forEach(id=>{
    const x=s.cups[id];
    teamRows.push([x.name, x.won?'冠军':x.reached]);
  });
  if(!cupIds.length) teamRows.push(['杯赛','本赛季没有参赛资格']);
  $('#rv-team').innerHTML=teamRows.map(([k,v])=>{
    const hi=/冠军|升级/.test(v), lo=/降级/.test(v);
    /* dropped 同上：静态面板不走成绩单的逐行落下动画 */
    return `<div class="rp-row dropped"><span class="rp-k">${k}</span><b class="rp-v${hi?' rv-hi':lo?' rv-lo':''}">${v}</b></div>`;
  }).join('');

  /* ---- 这一年的成长 ----
     四格：能力星级 / 身价 / 场均评分 / 本职产量。
     每格都是「现在多少 + 比上季涨跌」，这是模拟养成玩家最想听的回响：
     38 轮刷过去了，我到底有没有变强。 */
  const gr=s.growth;
  const prev=(G.history.length>1)?G.history[G.history.length-2]:null;
  /* 身价的涨幅不走 growth（那里没存 value），直接与上一季快照比。
     老存档没有 value 字段 → delta 留 null，格子写「首季」，不编一个涨幅。 */
  const valDelta=(prev&&prev.value!=null&&s.value!=null)
    ?Math.round((s.value-prev.value)*10)/10:null;
  const gCells=[
    growthCell('能力',s.stars!=null?s.stars:caStars(calcCA(G),G.clubTier),
      gr?gr.stars:null,v=>starsText(v),''),
    growthCell('身价',s.value!=null?s.value:G.marketValue,valDelta,v=>moneyW(v),''),
    growthCell('场均评分',(s.avgRating||0),gr?gr.rating:null,v=>v.toFixed(1),''),
    /* 本职产量：防守看关键防守，进攻看进球。
       给中卫摆「进球 0 → 持平」是在提醒他一件他根本不该负责的事。 */
    growthCell(isDef?'关键防守':'进球',
      isDef?(s.tackles||0):(s.goals||0),
      gr?(isDef?gr.tackles:gr.goals):null,v=>v,'')
  ];
  $('#rv-growth').innerHTML=`<div class="rv-g-grid">${gCells.join('')}</div>`
    +(gr&&gr.tierChanged
      ?'<p class="muted rv-g-note">能力星级按各自赛季所属级别评定 —— 换了级别，同一份能力的含金量本来就不同。</p>'
      :'');

  /* ---- 高光时刻 ---- */
  const b=s.best;
  if(b){
    const comp=b.cupName?`${b.cupName}${b.cupRound?' '+b.cupRound:''}`
      :(b.round?`联赛第 ${b.round} 轮`:'联赛');
    const deed=[];
    if(b.goals) deed.push(`${b.goals} 球`);
    if(b.assists) deed.push(`${b.assists} 助`);
    if(b.tackles) deed.push(`${b.tackles} 次关键防守`);
    if(b.cleanSheet) deed.push('零封');
    if(!deed.length) deed.push('全场稳定发挥');
    $('#rv-best').innerHTML=`<div class="rv-best-card">
      <div class="rv-best-top">
        <span class="rv-best-score">${b.score[0]}-${b.score[1]}</span>
        <span class="rv-best-opp">${b.home?'主场':'客场'} vs ${b.opp}</span>
        <span class="rv-best-rt">${Number(b.rating).toFixed(1)}</span>
      </div>
      <div class="rv-best-comp">${comp}${b.motm?' · 全场最佳':''}</div>
      <div class="rv-best-deed">${deed.join(' · ')}</div>
    </div>`;
  }else{
    $('#rv-best').innerHTML='<p class="muted">这一季没有留下高光记录。</p>';
  }

  /* ---- 生涯坐标 ---- */
  const hist=G.history;
  const best=hist.reduce((a,h)=>Math.max(a,h.avgRating||0),0);
  const isBest=(s.avgRating||0)>=best&&hist.length>1;
  const titles=hist.filter(h=>h.standing===1).length;
  const cupTitles=hist.reduce((a,h)=>a+Object.keys(h.cups||{}).filter(id=>h.cups[id]&&h.cups[id].won).length,0);
  const cRows=[
    ['生涯赛季',`第 ${hist.length} 季`],
    ['这一季的位置',isBest?'生涯最佳一季':`生涯场均最高 ${best.toFixed(1)}`],
    ['累计冠军',`${titles+cupTitles} 座（联赛 ${titles} · 杯赛 ${cupTitles}）`]
  ];
  /* 注意带上 dropped：.rp-row 的基础样式是 opacity:0（成绩单要逐行落下），
     静态面板不走那套动画，不加这个类整块生涯坐标会完全看不见。 */
  $('#rv-career').innerHTML=cRows.map(([k,v])=>
    `<div class="rp-row dropped"><span class="rp-k">${k}</span><b class="rp-v${isBest&&k==='这一季的位置'?' rv-hi':''}">${v}</b></div>`).join('');
  /* 历年走势：只列最近 6 季，够看出趋势又不至于把面板撑爆。
     级别列写「第 N 级」而不是联赛全名 —— 七列窄表里 National League
     会把整行撑开，而玩家真正要比的是「这一季我在第几级」。 */
  const recent=hist.slice(-6);
  if(recent.length>1){
    const tbl=document.createElement('table');
    tbl.className='season-table rv-table';
    tbl.innerHTML='<tr><th>赛季</th><th>级别</th><th>出场</th><th>球</th><th>助</th><th>评分</th><th>名次</th></tr>';
    recent.forEach(h=>{
      const tr=document.createElement('tr');
      if(h.season===s.season) tr.className='rv-cur';
      let st=h.standing===1?'1':(typeof h.standing==='number'?h.standing:'—');
      if(h.promoted) st+=' 升'; if(h.relegated) st+=' 降';
      tr.innerHTML=`<td>${h.season}</td><td>${h.tier} 级</td>
        <td>${h.apps}</td><td>${h.goals}</td><td>${h.assists}</td>
        <td>${h.avgRating?h.avgRating.toFixed(1):'—'}</td><td>${st}</td>`;
      tbl.appendChild(tr);
    });
    const box=$('#rv-history'); box.innerHTML=''; box.appendChild(tbl);
  }else{
    $('#rv-history').innerHTML='';
  }

  /* ---- 结尾：把回顾接回决策 ---- */
  const buys=buyOffers().length;
  $('#rv-next').textContent=buys
    ?`带着这一季的成绩，有 ${buys} 份报价在等你 —— 回休赛期看看下一站。`
    :'想去更高的舞台？休赛期主动向心仪球队示好，用这一季的表现打动他们。';
}

/* ============================================================
   1204.4 话语权面板
   ------------------------------------------------------------
   薪资 = 更衣室地位。面板要回答三个问题：
     我说话有多大分量 / 为什么是这个分 / 我能要求什么。
   全部数值走引擎的确定性函数（voiceScore / demandChance），
   打开面板、切 tab、反复看都不消耗 RNG（预览零随机原则）。
   只有点「提出要求」才掷骰（makeDemand）。 */
/* ============================================================
   1205.7 话语权「分量不足」的出路披露（纯 UI，引擎零改动）
   ------------------------------------------------------------
   取证（tools/_probe-voice-12057.js / _probe-voice2-12057.js，8 seed）：
     首季四分量 pay 13~16 + tenure 6 + form 10~12 + 袖标 0 = 29~32，
     门槛 40 → 四张卡 24/24 全是 lowVoice。但**第二赛季就普遍解锁**
     （天才 50.6 / 弃子 63.1 / 中流砥柱 48.5，seed44）。
     同时转会路线首季是开的：approachClub 只看 interest≥60，不受 voice
     门槛约束 —— 天才可签 13.6 家、弃子 52.0 家、中流砥柱 65.8 家（含 t1 2.5 家）。
   归因结论：主瓶颈是**信息不透明**，不是数值过高。
     旧 UI 只写「需 40」，不写差多少、怎么补、这一季还能做什么。
     降门槛到 32 才能让多数首季可提 —— 那等于废除门槛（首季 voice 本就 29~32），
     且射程覆盖全生涯，破坏「分量是熬出来的」语义。故不动任何数值。
   修法三件（全部确定性、零 RNG、不改 canDemand/voiceScore 任何口径）：
     ① 卡脚「分量不足」→「还差 N 分」（N 由 min − v.total 现算）
     ② 按钮「需 40」→「还差 N 分」
     ③ 面板新增一行「怎么补足」：按**实际缺口**给可执行路径
        （年资 +6/季、表现 B→A +11、A→S +10），并指出转会路线仍开。
   诚实纪律：不承诺「下季一定能提」——路径按缺口筛选，
     缺口 >11 时年资+表现升档也不够，必须如实说「需要多季积累」。 */
function voiceGapPaths(v,gap){
  const paths=[];
  const ts=v.tenureSeasons||0;
  /* 年资：每留队一季 +6，封顶 VOICE_TENURE_MAX */
  const tenureHead=VOICE_TENURE_MAX-v.tenure;
  if(tenureHead>0){
    const per=Math.min(VOICE_TENURE_PER_SEASON,tenureHead);
    paths.push({gain:per,txt:`再留队一季 +${per}`});
  }
  /* 表现：只写「升到下一档」的真实增量，不承诺具体评级 */
  const order=['D','C','B','A','S'];
  const cur=order.find(k=>(VOICE_FORM[k]||0)===v.form)||(v.form===0?'D':null);
  const ci=cur?order.indexOf(cur):-1;
  if(ci>=0&&ci<order.length-1){
    const nxt=order[ci+1];
    const gain=(VOICE_FORM[nxt]||0)-v.form;
    if(gain>0) paths.push({gain,txt:`上季表现升到 ${nxt} 档 +${gain}`});
  }
  return paths;
}
/* 这一季还能做什么：转会路线不受话语权门槛约束（与 approachClub 同口径） */
function voiceAltRoute(g){
  const gg=g||G;
  if(transferredThisWindow(gg)) return '';
  const summary=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  let n=0,best=0;
  for(let t=1;t<=5;t++){
    const c=apSignableCount(t,summary);
    n+=c;
    if(c>0&&(best===0||t<best)) best=t;
  }
  const left=(gg.approachesLeft||0);
  if(n<=0||left<=0) return '';
  return `分量不够不等于这一季无事可做：转会路线不看话语权，当前有 ${n} 家对你兴趣达标（最高到${tierName(best)}），还剩 ${left} 次示好机会。`;
}
/* 分量不足时的「怎么补足」一行（1205.7）。
   只在「四张卡全部因分量不足而点不动」时出现 —— 有卡可提时不制造噪音。
   全部数字现算自 voiceScore / VOICE_FORM / VOICE_TENURE_*，零 RNG。 */
function voiceGapNote(v,g){
  const gg=g||G;
  if(transferredThisWindow(gg)) return '';
  const kinds=(marketWindow(gg)==='winter'?WINTER_DEMAND_KINDS:['reinforce','payrise','tactics','facility']);
  const gates=kinds.map(k=>({k,min:VOICE_REQ_MIN[k],gate:canDemand(gg,k)}));
  /* 有任一可提 → 不需要这行 */
  if(gates.some(x=>x.gate.ok)) return '';
  /* 只看「因分量不足被拦」的卡（noChance/tried/maxed 不算） */
  const blocked=gates.filter(x=>x.gate.reason==='lowVoice');
  if(!blocked.length) return '';
  const near=blocked.reduce((a,b)=>a.min<b.min?a:b);
  const gap=Math.max(1,Math.ceil(near.min-v.total));
  const paths=voiceGapPaths(v,gap);
  const sum=paths.reduce((a,b)=>a+b.gain,0);
  let head=`离最近的门槛（${near.min}）还差 ${gap} 分。`;
  let body;
  if(!paths.length){
    body='年资与表现都已到顶 —— 这一档的分量只能靠更高的薪资地位（去更大的俱乐部）来补。';
  }else if(sum>=gap){
    body=`可行路径：${paths.map(p=>p.txt).join('、')}。两条都做到即可达标。`;
  }else{
    body=`可行路径：${paths.map(p=>p.txt).join('、')}；合计 +${sum} 仍差 ${gap-sum} 分，需要多季积累（不是下季就一定够）。`;
  }
  const alt=voiceAltRoute(gg);
  /* 1205.11 P3：首季专属加练卡是这一季的第三条出路。
     1205.7 这行只写了「补分路径 + 转会路线」，现在多了一条
     **当季就能办**的事，不写就是信息层与机制层脱节（两张皮）。
     只在「加练确实可提」时追加 —— 分量不够或已申请过就不制造噪音。 */
  const dg=canDrill(gg);
  const drill=dg.ok?` 另外，首季专属的「${DRILL_INFO.name}」门槛只要 ${DRILL_REQ_MIN}，你现在就能提（不占四卡分量，也不关闭转会路线）。`:'';
  return head+body+(alt?' '+alt:'')+drill;
}
/* ============================================================
   1205.11 P3 首季专属「申请加练」渲染（独立区块，不混进四卡）
   ------------------------------------------------------------
   全部数字现算自引擎（canDrill / drillChance / DRILL_REQ_MIN /
   DRILL_XP_MUL），零 RNG。只在**第一个休赛期**出现，其余整块隐藏。
   诚实纪律（守卫硬锁）：
     · 必须写明「不占四卡分量、不关闭转会路线」——这是本卡的核心卖点，
       也是取证 Q8 证明必须独立载体的原因；
     · 必须写明「长期投入，不是当季爆发」（次季进球实测 −0.2）；
     · 禁止出现「下季进球更多 / 立刻见效 / 保证」这类承诺。
   ============================================================ */
function renderDrill(){
  const box=$('#vo-drill');
  if(!box||!G) return;
  /* 只在首季专属窗口渲染；其余整块隐藏（不制造噪音） */
  if(!drillFirstWindow(G)){ box.style.display='none'; box.innerHTML=''; return; }
  box.style.display='';
  const v=voiceScore(G);
  const gate=canDrill(G);
  const rec=(G.drillLog||[]).filter(r=>r.season===G.season).pop();
  const enough=v.total>=DRILL_REQ_MIN;
  const chance=drillChance(v.total);
  const pct=Math.round((DRILL_XP_MUL-1)*100);
  const moved=transferredThisWindow(G);
  box.innerHTML=`<div class="vo-drill-head">
      <b>${DRILL_INFO.name}</b><span class="vo-drill-tag">首季专属</span>
      <span class="vo-drill-min ${enough?'':'no'}">门槛 ${DRILL_REQ_MIN}</span>
    </div>
    <div class="vo-drill-desc">${DRILL_INFO.desc}</div>
    <div class="vo-drill-eff">下一季训练经验 +${pct}%（只影响你自己，不动球队班底与球权）</div>
    <div class="vo-drill-honest">${DRILL_INFO.honest}</div>
    <div class="vo-drill-free">这张卡不占四张要求的分量，也**不会**关闭本窗口的转会路线 —— 申请加练之后照样可以示好其他球队。</div>
    <div class="vo-drill-foot">
      <span class="vo-chance-pct">${!enough?`还差 ${Math.max(1,Math.ceil(DRILL_REQ_MIN-v.total))} 分`:`成功率 ${(chance*100).toFixed(0)}%`}</span>
      <span class="vo-long">${DRILL_INFO.long}</span>
    </div>`;
  const btn=document.createElement('button');
  btn.className='vo-drill-btn';
  if(moved){
    btn.textContent='新东家 · 下季再谈'; btn.disabled=true;
  }else if(rec){
    btn.textContent=rec.granted?'教练已批准':'教练没答应';
    btn.disabled=true; btn.classList.add(rec.granted?'yes':'no');
  }else if(!enough){
    btn.textContent=`还差 ${Math.max(1,Math.ceil(DRILL_REQ_MIN-v.total))} 分`; btn.disabled=true;
  }else if(!gate.ok){
    btn.textContent='本赛季已申请过'; btn.disabled=true;
  }else{
    btn.textContent='提出申请';
    btn.onclick=()=>doDrill();
  }
  box.appendChild(btn);
}
/* 申请加练：先确认（有代价：被拒掉声望），再掷骰。
   与 doDemand 的关键差别：**不警告转会路线关闭**（本卡不互斥）。 */
function doDrill(){
  const v=voiceScore(G);
  const chance=drillChance(v.total);
  const pct=Math.round((DRILL_XP_MUL-1)*100);
  openConfirm(`向${DRILL_INFO.who}提出「${DRILL_INFO.name}」？`,()=>{
    const res=makeDrill(G);
    if(!res.ok){
      toast(res.reason==='notFirst'?'加练申请只在第一个休赛期受理 —— 之后你的分量够提正式要求了'
        :res.reason==='moved'?'刚转会到新东家，本窗口不能提条件'
        :res.reason==='tried'?'本赛季已经申请过了'
        :res.reason==='lowVoice'?`分量不足（需 ${res.min}）`:'申请无效');
      return;
    }
    saveChecked();
    renderVoice(); renderOffseason(); renderContract(); renderMarketTile();
    const r=res.rec;
    if(res.granted){
      openConfirm(`${DRILL_INFO.who}批准了你的加练计划。`,()=>{},{
        sub:`下一季训练经验 +${pct}%`,
        yes:'知道了', no:'关闭',
        extra:`<div class="vo-result">${DRILL_INFO.honest} 这份计划只覆盖下一季，之后要重新申请 —— 但那时你的分量已经够提正式要求了。本窗口的转会路线仍然开着。</div>`
      });
    }else{
      openConfirm(`${DRILL_INFO.who}没有答应。`,()=>{},{
        sub:`成功率 ${r.chance}% · 声望 −${r.repLoss}`,
        yes:'知道了', no:'关闭',
        extra:`<div class="vo-result">教练觉得你现在的训练量已经够了。本赛季不能再申请，但**转会路线不受影响** —— 这张卡不走更衣室交涉那一套，示好其他球队的机会还在。</div>`
      });
    }
  },{
    sub:`下一季训练经验 +${pct}%（只影响你自己）`,
    yes:'提出', no:'再想想',
    warn:`成功率 ${(chance*100).toFixed(0)}%。被拒掉 ${DRILL_REFUSE_REP} 点声望，本赛季不能再申请。与四张正式要求不同：这张卡不占分量，也不会关闭本窗口的转会路线。`,
    extra:`<div class="vo-result">${DRILL_INFO.honest}</div>`
  });
}
function renderVoice(){
  if(!G) return;
  const v=voiceScore(G);
  /* 1205.0 P2c：窗口口径 —— 冬窗只受理补强/加薪，且只够办一件事 */
  const win=marketWindow(G), isWinter=win==='winter';
  const winLabel=isWinter?'本冬窗':'本休赛期';
  const tried=demandTriedOf(G);
  /* 1204.8 预算制：剩余额度 = 话语权总分 − 本窗口已谈成要求的门槛之和 */
  const spent=demandSpent(G), grantedN=demandGrantedCount(G);
  const budgetLeft=Math.max(0,Math.round(v.total)-spent);
  const reqLeft=Math.max(0,demandCapOf(G)-grantedN);
  /* 1204.8c：本窗口已转会 → 新人身份，更衣室不能操作（与 canDemand 同口径） */
  const movedLocked=transferredThisWindow(G);
  const winterClosed=isWinter&&!winterWindowOpen(G);
  $('#vo-total').textContent=Math.round(v.total);
  $('#vo-chance').textContent=movedLocked
    ?'刚转会到新东家 · 本窗口不能提条件（先踢出表现，下个窗口再谈）'
    :winterClosed?'冬窗已关闭 · 下个窗口在赛季结束后'
    :reqLeft<=0
      ?`${winLabel}的要求已谈完`
      :spent>0
        ?`已用 ${spent} 分量 · 还剩 ${budgetLeft} 分量可谈（最多再提 ${reqLeft} 个）`
        :`${winLabel}可用分量 ${budgetLeft} · 最多谈 ${reqLeft} 个要求`;
  /* 三分量条：宽度按各自满分归一（薪资 50 / 年资 30 / 表现 35），
     这样条长直接反映「这一项拿满了没有」，而不是被总分稀释。 */
  const seg=[
    {cls:'pay',   val:v.pay,    max:VOICE_PAY_MAX,      label:'薪资地位'},
    {cls:'tenure',val:v.tenure, max:VOICE_TENURE_MAX,   label:'留队年资'},
    {cls:'form',  val:v.form,   max:VOICE_FORM.S,       label:'上季表现'}
  ];
  $('#vo-bar').innerHTML=seg.map(s=>
    `<i class="${s.cls}" style="width:${(s.val/s.max*100).toFixed(1)}%"></i>`).join('');
  $('#vo-legend').innerHTML=seg.map(s=>
    `<span>${s.label} ${s.val.toFixed(0)}/${s.max}</span>`).join('');
  /* 为什么是这个分：把「小球队 vs 豪门」的取舍讲成人话 */
  const top=v.top, pay=G.salary;
  const tenureTxt=v.tenureSeasons>0
    ?`连续留队 ${v.tenureSeasons} 季`
    :'刚来这家球队，还没有年资';
  let why;
  if(pay>=top*0.98){
    why=`你拿的就是这家俱乐部的顶薪（${moneyWk(pay)}/周）—— 更衣室里没人比你地位更高。但${tierName(G.clubTier)}的顶薪只有这个数，想要更高的收入与更强的班底，得去更大的俱乐部。`;
  }else if(pay>=top*0.6){
    why=`周薪 ${moneyWk(pay)} / 这家俱乐部顶薪约 ${moneyWk(top)} —— 你是队内高薪层，说话有分量，但还不是说一不二的那个人。`;
  }else{
    why=`周薪 ${moneyWk(pay)} / 这家俱乐部顶薪约 ${moneyWk(top)} —— 在薪资结构里你还排不到前面，更衣室的话语权自然有限。`;
  }
  $('#vo-why').textContent=`${why}${tenureTxt}（转会会清零）。`;
  /* 1205.7：分量不足时给「还差多少 + 怎么补 + 这季还能做什么」 */
  const gapNote=voiceGapNote(v,G);
  const gn=$('#vo-gap');
  if(gn){ gn.textContent=gapNote; gn.style.display=gapNote?'':'none'; }
  /* 1205.11 P3：首季专属加练区块（独立载体，不占四卡预算） */
  renderDrill();
  /* 四张要求卡（1204.7 新增续约加薪）。
     1205.0：冬窗只渲染补强/加薪两张 —— 战术倾斜与设施改善是季前工程，
     摆出来却点不动只会让玩家困惑。 */
  const box=$('#vo-reqs'); box.innerHTML='';
  /* 1205.5 T4③：按「可提 > 分量不足 > 已完成/锁定」稳定分组排序，
     可提的置顶 —— 玩家打开面板第一眼看到的是能做的事，
     而不是按固定顺序翻过两张点不动的卡。组内保持原序（稳定）。 */
  const voRank=kind=>{
    if(movedLocked||winterClosed) return 2;
    const gate=canDemand(G,kind);
    if(gate.ok) return 0;                                   /* 可提 */
    if(gate.reason==='noBudget'||gate.reason==='lowVoice') return 1;  /* 分量不足 */
    return 2;                                               /* 已完成/已提过/封顶/谈完 */
  };
  const voKinds=(isWinter?WINTER_DEMAND_KINDS:['reinforce','payrise','tactics','facility'])
    .map((k,i)=>({k,i,r:voRank(k)}))
    .sort((a,b)=>a.r-b.r||a.i-b.i)
    .map(x=>x.k);
  voKinds.forEach(kind=>{
    const info=VOICE_REQ_INFO[kind], min=VOICE_REQ_MIN[kind];
    const enough=v.total>=min;
    const chance=demandChance(v.total,kind);
    const done=tried.indexOf(kind)>=0;
    /* 1204.8：准入判定走 canDemand（与提交同一口径），预算不足单独提示 */
    const gate=canDemand(G,kind);
    const noBudget=gate.reason==='noBudget';
    /* 1204.6：设施满级 = 这张卡永久完成（不是「本休赛期已提过」）。
       旧版满级仍显示「提出要求」，点下去消耗机会却 gain=0。 */
    /* 1204.7：设施满 3 级后转医疗中心，医疗中心也建好才算这张卡完成。 */
    const facFull=(G.facilityTier||0)>=FACILITY_CAP;
    const maxed=kind==='facility'&&facFull&&(G.medicalTier||0)>=1
      ||kind==='payrise'&&payRiseMaxed(G);
    const rec=(G.demandLog||[]).filter(r=>r.season===G.season&&recWindow(r)===win&&r.kind===kind).pop();
    const card=document.createElement('div');
    card.className='vo-req'+(enough?'':' locked')+(done||maxed?' done':'');
    /* 当前生效状态：补强点数 / 设施等级 / 本季倾斜 */
    let stateTxt='';
    if(kind==='reinforce'&&(G.clubBoost||0)>0) stateTxt=`当前班底补强 +${G.clubBoost} 点`;
    if(kind==='facility'){
      const ft=G.facilityTier||0;
      if((G.medicalTier||0)>0) stateTxt=`设施满级 + 医疗中心（衰退减缓 15%）`;
      else if(facFull) stateTxt=`设施已满级（${FACILITY_CAP} 级）· 可续建医疗中心`;
      else if(ft>0) stateTxt=`当前设施 ${ft} 级`;
    }
    if(kind==='tactics'&&G.tacticsTilt) stateTxt='本赛季已倾斜';
    if(kind==='payrise'){
      const cap=payCapOf(G);
      /* 1204.8：合同薪资 vs 市场参考价的落差 —— 这就是加薪的谈判筹码 */
      const mkt=G.marketSalary||marketSalary(G);
      stateTxt=maxed?`已是本队顶薪（${moneyWk(cap)}/周）`
        :mkt>G.salary*1.05
          ?`合同 ${moneyWk(G.salary)} / 市场参考 ${moneyWk(mkt)} · 本队顶薪 ${moneyWk(cap)}`
          :`合同 ${moneyWk(G.salary)} · 本队顶薪 ${moneyWk(cap)}/周`;
    }
    /* 设施满级后这张卡改口径为「建医疗中心」（引擎仍是 facility 分支） */
    const medNext=kind==='facility'&&facFull&&(G.medicalTier||0)<1;
    const cardName=medNext?'要求建医疗中心':info.name;
    const cardDesc=medNext?'训练基地已经到顶，把预算投向运动医学与恢复科学':info.desc;
    /* 1205.2 第 5 问：补强的收益按当前班底现算这一档，不能恒写 +4~8。
       数值递减了而文案不变，玩家只会觉得「这次买亏了」，
       而不是理解「班底厚了，边际收益本来就该下降」。 */
    const rfDim=kind==='reinforce'?reinforceDimNote(G.clubBoost||0):null;
    const cardEff=medNext?'31 岁后属性流失概率 −15%（老将生涯多撑两年）'
      :rfDim?`母队班底 ${rfDim.range}（累计上限 ${REINFORCE_CAP}，每季自然流失 ${REINFORCE_DECAY}）`
      :info.effect;
    card.innerHTML=`<div class="vo-req-head">
        <b>${cardName}</b><span class="vo-who">${info.who}</span>
        <span class="vo-min ${enough?'ok':'no'}">门槛 ${min}</span>
      </div>
      <div class="vo-req-desc">${cardDesc}</div>
      <div class="vo-req-eff">${cardEff}</div>
      ${rfDim&&rfDim.why?`<div class="vo-req-state">${rfDim.why}</div>`:''}
      ${stateTxt?`<div class="vo-req-state">${stateTxt}</div>`:''}
      <div class="vo-req-foot">
        <span class="vo-chance-pct">${!enough?`还差 ${Math.max(1,Math.ceil(min-v.total))} 分`
          :noBudget?`分量已用尽（剩 ${gate.left}）`
          :`成功率 ${(chance*100).toFixed(0)}%`}</span>
        <span class="vo-long">${info.long}</span>
      </div>`;
    const btn=document.createElement('button');
    btn.className='vo-btn';
    if(movedLocked){
      btn.textContent='新东家 · 下季再谈'; btn.disabled=true;
    }else if(winterClosed){
      btn.textContent='冬窗已关'; btn.disabled=true;
    }else if(maxed){
      btn.textContent=kind==='payrise'?'已封顶':'设施已完善'; btn.disabled=true; btn.classList.add('yes');
    }else if(done){
      btn.textContent=rec&&rec.granted?'已答应':'已拒绝';
      btn.disabled=true; btn.classList.add(rec&&rec.granted?'yes':'no');
    }else if(!enough){
      btn.textContent=`还差 ${Math.max(1,Math.ceil(min-v.total))} 分`; btn.disabled=true;
    }else if(noBudget){
      btn.textContent=`分量不够`; btn.disabled=true;
    }else if(!gate.ok){
      btn.textContent='已谈完'; btn.disabled=true;
    }else{
      btn.textContent=medNext?'提出建设':'提出要求';
      btn.onclick=()=>doDemand(kind);
    }
    card.appendChild(btn);
    box.appendChild(card);
  });
  /* 本窗口记录 */
  const log=(G.demandLog||[]).filter(r=>r.season===G.season&&recWindow(r)===win);
  const lb=$('#vo-log');
  lb.innerHTML=log.length
    ?`<div class="vo-log-title">${winLabel}交涉记录</div>`+log.map(r=>
      `<div class="vo-log-row"><span>${r.name}</span>
        <span class="vo-res ${r.granted?'yes':'no'}">${r.granted?'俱乐部答应':'被拒绝'} · 成功率 ${r.chance}%</span></div>`).join('')
    :'';
}
/* 提出要求：先确认（这是有代价的决策），再掷骰 */
function doDemand(kind){
  const info=VOICE_REQ_INFO[kind];
  const v=voiceScore(G);
  const chance=demandChance(v.total,kind);
  const medNext=kind==='facility'&&(G.facilityTier||0)>=FACILITY_CAP&&(G.medicalTier||0)<1;
  const reqName=medNext?'要求建医疗中心':info.name;
  openConfirm(`向${info.who}提出「${reqName}」？`,()=>{
    const res=makeDemand(G,kind);
    if(!res.ok){
      toast(res.reason==='moved'?'刚转会到新东家，本窗口不能提条件——先踢出表现，下个窗口再谈'
        :res.reason==='windowClosed'?'冬季转会窗已关闭（第 20~23 轮开窗，只够办一件事）'
        :res.reason==='winterKind'?'冬窗只受理补强与续约加薪，战术倾斜和设施改善请在休赛期提'
        :res.reason==='noChance'?`本窗口最多谈成 ${demandCapOf(G)} 个要求，已经谈完了`
        :res.reason==='noBudget'?`分量不够：还剩 ${Math.round(res.left)}，这个要求要 ${res.need}`
        :res.reason==='tried'?'这个要求本窗口已经提过了'
        :res.reason==='maxed'?(kind==='payrise'
          ?`你已经拿到这家俱乐部给得起的最高周薪（${moneyWk(payCapOf(G))}/周）`
          :`设施已满级（${FACILITY_CAP} 级）且医疗中心已建成，没有可升的了`)
        :res.reason==='lowVoice'?`话语权不足（需 ${res.min}）`:'要求无效');
      return;
    }
    saveChecked();
    renderVoice(); renderOffseason(); renderContract(); renderMarketTile();
    const r=res.rec;
    if(res.granted){
      const gainTxt=kind==='tactics'?'本赛季进攻重心交给你'
        :kind==='reinforce'?`班底补强 +${r.gain} 点（现 +${r.clubBoost}）`
        :kind==='payrise'?(r.gain>0?`周薪涨到 ${moneyWk(r.salary)}/周（+${r.pct}%）`
          :'俱乐部答应了，但你的周薪已经顶到本队天花板')
        :r.medical?'医疗中心建成，31 岁后属性流失减缓 15%'
        :`设施升到 ${r.facilityTier} 级`;
      openConfirm(`${info.who}答应了你的要求。`,()=>{},{
        sub:gainTxt,
        yes:'知道了', no:'关闭',
        extra:`<div class="vo-result">${kind==='tactics'
          ?'代价：球队整体进攻期望下降 2% —— 队友的跑位要为你的习惯让路，教练组之外也有微词。'
          :kind==='reinforce'
            ?(r.dimMul!=null&&r.dimMul<1
              ?`班底已经厚了，这个窗口只买得到 ${r.gain} 点（满额时是 4~8 点）。买来的阵容每季自然流失 ${REINFORCE_DECAY} 点 —— 继续堆补强的净收益会越来越薄，不妨把分量花在别处。`
              :'买来的阵容不会永久保值：每季自然流失 3 点，想维持就得持续提要求。')
            :kind==='payrise'
              ?'涨薪会同时抬高你的薪资地位分 —— 更衣室里说话更有分量。但转会时这份合同留在旧东家。'
              :r.medical
                ?'运动医学与恢复科学到位：老将的身体下滑会慢下来，生涯尾段还能多踢两年高水平。'
                :'训练与恢复基地升级，密集赛程里身体扛得更住。'}</div>`
      });
    }else{
      openConfirm(`${info.who}没有答应。`,()=>{},{
        sub:`成功率 ${r.chance}% · 声望 −${r.repLoss}`,
        yes:'知道了', no:'关闭',
        extra:`<div class="vo-result">这次交涉没有消耗你的要求机会，但「${reqName}」本休赛期不能再提 —— 换个要求，或者攒够分量再来。注意：本窗口的转会路线也随之关闭（开口即互斥，无论成败），想接触其他球队要等下个窗口。</div>`
      });
    }
  },{
    sub:`${medNext?'31 岁后属性流失概率 −15%（老将生涯多撑两年）':info.effect}`,
    yes:'提出', no:'再想想',
    warn:`成功率 ${(chance*100).toFixed(0)}%。被拒不消耗机会，但掉 ${VOICE_REFUSE_REP} 点声望，且这个要求本休赛期作废。无论成败，本窗口将不能再接触其他球队（示好路线关闭，下个窗口重开）。`,
    extra:`<div class="vo-result">${kind==='tactics'
      ?'注意：这是取舍不是白拿 —— 你多拿的球权是从队友嘴里抢的，球队整体期望会降 2%。'
      :kind==='reinforce'
        ?(()=>{const d=reinforceDimNote(G.clubBoost||0);
            return `注意：本次能买到 ${d.range}（班底越厚买到的越少），每季自然流失 ${REINFORCE_DECAY} 点，累计上限 ${REINFORCE_CAP} 点。${d.why}`;})()
        :kind==='payrise'
          ?`注意：这家俱乐部给得起的上限是 ${moneyWk(payCapOf(G))}/周。想要更高的收入，得去更大的俱乐部。`
          :medNext
            ?'注意：医疗中心只延缓衰退，不会让你重返巅峰 —— 31 岁后属性仍然只减不增。'
            :'注意：设施是长期资产，但转会时会留在旧东家。'}</div>`
  });
}

function filterOffers(kinds){
  return (G.offers||[]).filter(o=>kinds.includes(offerKind(o)));
}

function bindOffseason(){
  /* 1203.13：回顾格放在第一格 —— 它是休赛期情绪的起点，
     合同和报价都是「看完这一季之后」的决策。 */
  const rv=$('#os-review');
  if(rv) rv.onclick=()=>openPanel('ov-review');
  const c=$('#os-contract'); if(c) c.onclick=()=>{ renderContract(); openPanel('ov-contract'); };
  const r=$('#os-retire');
  if(r) r.onclick=()=>{
    /* 1204.8c：显式给按钮文案。确认层全局复用，不传就会挂着上一次
       弹窗的「查看报价 / 稍后再看」（用户实测）。 */
    openConfirm('确定要结束职业生涯吗？',()=>{ closePanel('ov-contract'); retireFlow(); },{
      sub:`${G.name} · ${G.age} 岁 · 出场 ${G.careerStats.apps} 场`,
      warn:'退役后本存档的生涯将结束，只能回看荣誉墙。',
      yes:'结束生涯', no:'再踢一阵'
    });
  };
  /* 1204.2 主动示好 */
  const ap=$('#os-approach');
  if(ap) ap.onclick=()=>{ renderApproach(); openPanel('ov-approach'); };
  /* 1204.4 话语权 */
  const vo=$('#os-voice');
  if(vo) vo.onclick=()=>{ renderVoice(); openPanel('ov-voice'); };
  const go=$('#btn-os-continue');
  if(go) go.onclick=()=>{ ensureContract(); playOffseasonCine(); };
}

function retireFlow(){
  retire(G);
  /* 1204.6：主动退役也要过一遍成就检查 —— 「一人一城」「传奇退役」
     都以 G.retired 为门槛，旧版只在 finishSeason（强制退役）里查，
     主动退役的玩家永远拿不到这两枚。 */
  const unl=checkAchievements({season:true});
  if(unl.length) setTimeout(()=>toast('成就解锁：'+unl.map(u=>u.name).join('、')),600);
  switchScreen('main');
  /* Phase D：退役走独立生涯报告层（不再是纯文字过场） */
  showRetire([]);
  saveChecked();
}

/* 合同到期又没做选择 → 默认续约（不会出现「无合同球员」）。
   1202.5：只有玩家真的点了「续约」（acceptOffer）才产生新闻；
   这里的兜底短约是系统行为，不再伪造一条续约快讯。 */
function ensureContract(){
  if(!G || G.contractYears>0) return;
  const idx=(G.offers||[]).findIndex(o=>offerKind(o)==='renew');
  if(idx>=0){ acceptOffer(idx); return; }
  /* 极端情况：连续约报价都没有，直接按当前条件续一年（无新闻） */
  G.contractYears=1;
}

function renderContract(){
  const body=$('#contract-body'); if(!body) return;
  const band=BAND_LABEL[bandOf(G.clubTier,G.clubIdx)]||'中游';
  /* 1204.4：周薪后面标出俱乐部顶薪 —— 玩家要能一眼看出
     「我在这家队的薪资结构里排第几」，这正是话语权的来源。 */
  const v=voiceScore(G);
  const rows=[
    ['俱乐部', `${myClubName(G)}（${tierName(G.clubTier)}）`],
    ['球队目标', band],
    ['承诺定位', ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'],
    ['周薪', moneyWk(G.salary)+' / 周'],
    ['队内顶薪', `约 ${moneyWk(v.top)} / 周`],
    ['话语权', `${Math.round(v.total)} 分（连续留队 ${v.tenureSeasons} 季）`],
    ['合同剩余', `${Math.max(0,G.contractYears)} 年`],
    ['身价', moneyW(G.marketValue)]
  ];
  body.innerHTML=rows.map(([k,v])=>`<div class="ct-row"><span>${k}</span><b>${v}</b></div>`).join('');
  /* 1204.3：购买报价方格移除后，待处理合同（母队续约 / 示好回应）
     的入口收进这里 —— 合同面板本来就是「我和俱乐部的关系」的总览。 */
  const pending=buyOffers();
  if(pending.length){
    const b=document.createElement('button');
    b.className='btn small'; b.style.cssText='width:100%;margin-top:12px;background:var(--grass);color:#fff';
    b.textContent=`查看 ${pending.length} 份待处理报价 ›`;
    b.onclick=()=>showOffers({kinds:['renew','approach'],from:'ov-contract'});
    body.appendChild(b);
  }
}

/* 休赛期推进：几行字幕 + 一条转会新闻（有变动才出），然后回到比赛界面 */
/* ---------- 报纸新闻卡（Phase D 重排版） ----------
   真正的报纸骨架：报头刊名 + 日期栏 → 红横幅号外 → 大标题 →
   队徽对照图（旧东家 → 新东家）→ 信息胶囊 → 官方通栏声明 +
   教练/球迷双栏花边 + 本人收尾。转会/续约/开档三处共用。 */
function newsCardHtml(mv,dateTxt){
  const chips=(mv.sub||'').split('·').map(s=>s.trim()).filter(Boolean);
  const whoCls=w=>{
    if(w==='俱乐部官方') return 'official';
    if(w==='主教练') return 'coach';
    if(w==='球迷') return 'fans';
    return 'self';
  };
  const official=(mv.lines||[]).filter(l=>whoCls(l.who)==='official');
  const rest=(mv.lines||[]).filter(l=>whoCls(l.who)!=='official');
  const quote=l=>`<div class="nc-quote ${whoCls(l.who)}"><span class="nc-who">${l.who}</span><p>${l.text}</p></div>`;
  /* 队徽对照：转会有旧东家就摆「from → to」，续约/开档只摆新东家。
     自定义队名查不到徽时 crestHtml 自动落兜底盾，不会开天窗。 */
  let crests='';
  if(mv.toClub){
    const to=`<span class="nc-side">${crestHtml(mv.toTier!=null?mv.toTier:null,null,mv.toClub,44)}${mv.toClub}</span>`;
    crests=mv.fromClub
      ?`<div class="nc-crests"><span class="nc-side">${crestHtml(null,null,mv.fromClub,44)}${mv.fromClub}</span><span class="nc-arrow">→</span>${to}</div>`
      :`<div class="nc-crests">${to}</div>`;
  }
  return `
    <div class="nc-mast"><div class="nc-mast-name">足球人生日报</div>
      <div class="nc-mast-en">Football Life Daily</div></div>
    <div class="nc-mast-date"><span>${dateTxt||''}</span><span>${mv.kind==='debut'?'签约专刊':(mv.kind==='renew'?'续约专刊':'转会专刊')}</span></div>
    <div class="nc-banner"><span class="nc-flash">号外</span><span class="nc-kicker">${mv.kicker||'转会快讯'}</span></div>
    <div class="nc-title">${mv.title||''}</div>
    ${crests}
    ${chips.length?`<div class="nc-meta">${chips.map(c=>`<span class="nc-chip">${c}</span>`).join('')}</div>`:''}
    <div class="nc-quotes">
      ${official.map(quote).join('')}
      <div class="nc-cols">${rest.map(quote).join('')}</div>
    </div>`;
}

async function playOffseasonCine(){
  const layer=$('#os-cine'), lines=$('#osc-lines'), news=$('#osc-news');
  const token=trainCineToken();
  layer.classList.add('show');
  $('#osc-title').textContent=`休赛期 · 第 ${G.season} 赛季`;
  lines.innerHTML=''; news.style.display='none'; news.innerHTML='';
  /* 1202.5：新闻只在真的发生了续约/转会时出现（1202.6：租借已移除）。
     旧版无条件显示，没变动也硬写一条「完成续约」——与事实不符。 */
  const moved=(G.lastTransferNews && typeof G.lastTransferNews==='object'
    && Array.isArray(G.lastTransferNews.lines) && G.lastTransferNews.lines.length)
    ? G.lastTransferNews : null;
  const beats=[
    `赛季结束，${myClubName(G)}进入休整`,
    G.relegatedThisSeason?'降级的苦涩还在，球队需要重新证明自己':
    G.promotedThisSeason?'升级的喜悦还没散去':'球队开始规划下赛季',
    '转会窗口开启……',
    moved?'体检、谈判、签字，一切尘埃落定':`窗口关闭，没有变动 —— 你留在${myClubName(G)}`
  ];
  for(const b of beats){
    if(token!==trainCineToken.n) return;
    const d=document.createElement('div');
    d.className='osc-line'; d.textContent=b;
    lines.appendChild(d);
    await wait(520);
  }
  if(token!==trainCineToken.n) return;
  /* 新闻卡（Phase D 报纸排版）：报头 + 号外横幅 + 队徽对照 +
     官方通栏 + 双栏引语。无变动则整块不出现。 */
  if(moved){
    news.innerHTML=newsCardHtml(moved,`第 ${G.season} 赛季 · 休赛期`);
    news.style.display='block';
  }
  /* 不再自动跳转：把「进入新赛季」交给玩家点，节奏由他控制。
     按钮挂在新闻卡外面 —— 没有新闻时也要能进入新赛季。 */
  const goBtn=document.createElement('button');
  goBtn.className='btn primary';
  goBtn.id='btn-newseason';
  goBtn.style.cssText='margin-top:14px;width:100%';
  goBtn.textContent='进入新赛季';
  news.parentNode.appendChild(goBtn);
  goBtn.onclick=()=>{
    if(token!==trainCineToken.n) return;
    layer.classList.remove('show');
    goBtn.remove();
    offseasonPending=false;
    switchScreen('main');
    renderAll();
    /* 介绍新赛季处境（1202.7：定位纯表现驱动，不再弹周期谈判） */
    setTimeout(()=>{ showSeasonIntro(); },220);
    saveChecked();
  };
  (moved?news:lines).scrollIntoView && (moved?news:lines).scrollIntoView({block:'nearest'});
}

/* ---------- 开档签约新闻（1203.9） ----------
   进入游戏先来一条「号外」：你的第一份职业合同。
   复用休赛期过场层（os-cine）与报纸卡样式，
   文案由 buildDebutNews 按出身生成（开档流，同 seed 同文案）。
   玩家点「进入新赛季」后再弹处境介绍。 */
async function playDebutNews(){
  const layer=$('#os-cine'), lines=$('#osc-lines'), news=$('#osc-news');
  if(!layer||!lines||!news){ showSeasonIntro(); return; }
  const token=trainCineToken();
  layer.classList.add('show');
  $('#osc-title').textContent=`职业生涯 · 第 ${G.season} 赛季`;
  lines.innerHTML=''; news.style.display='none'; news.innerHTML='';
  const oldBtn=$('#btn-newseason'); if(oldBtn) oldBtn.remove();
  const moved=buildDebutNews(G);
  const beats=[
    `${G.age} 岁，${G.position}，${tierName(G.clubTier)}`,
    '体检、谈判、签字……',
    '你的第一份职业合同，尘埃落定'
  ];
  for(const b of beats){
    if(token!==trainCineToken.n) return;
    const d=document.createElement('div');
    d.className='osc-line'; d.textContent=b;
    lines.appendChild(d);
    await wait(520);
  }
  if(token!==trainCineToken.n) return;
  news.innerHTML=newsCardHtml(moved,`第 ${G.season} 赛季 · 生涯开端`);
  news.style.display='block';
  const goBtn=document.createElement('button');
  goBtn.className='btn primary';
  goBtn.id='btn-newseason';
  goBtn.style.cssText='margin-top:14px;width:100%';
  goBtn.textContent='开启职业生涯';
  news.parentNode.appendChild(goBtn);
  goBtn.onclick=()=>{
    if(token!==trainCineToken.n) return;
    layer.classList.remove('show');
    goBtn.remove();
    setTimeout(()=>{ showSeasonIntro(); },220);
    saveChecked();
  };
  news.scrollIntoView && news.scrollIntoView({block:'nearest'});
}

/* ---------- 杯赛抽签过场（1203.9） ----------
   玩家原话：「杯赛开始前一周加入一个抽签的动画，生成对阵详情」。
   复用休赛期过场层（os-cine）：先铺两句悬念，再把整轮对阵逐条抽出，
   玩家那场高亮置顶。对阵在 doWeek 里已由 cupDrawsNextWeek 抽好
   （独立随机流），这里纯展示 —— 动画播几次都不动主流。
   点「进入本周」后回调继续 doWeek（训练 → 比赛）。 */
async function playCupDrawCine(draws,done){
  const layer=$('#os-cine'), lines=$('#osc-lines'), news=$('#osc-news');
  if(!layer||!lines||!news){ if(done)done(); return; }
  const token=trainCineToken();
  layer.classList.add('show');
  const first=draws[0];
  $('#osc-title').textContent=`抽签仪式 · ${first.def.name} ${first.rd.name}`;
  lines.innerHTML=''; news.style.display='none'; news.innerHTML='';
  const oldBtn=$('#btn-newseason'); if(oldBtn) oldBtn.remove();
  const beats=[
    `下周中，${first.def.name}${first.rd.name}即将开打`,
    '签球在玻璃缸里滚动，全场屏住呼吸……'
  ];
  for(const b of beats){
    if(token!==trainCineToken.n) return;
    const d=document.createElement('div');
    d.className='osc-line'; d.textContent=b;
    lines.appendChild(d);
    await wait(560);
  }
  if(token!==trainCineToken.n) return;
  /* 对阵详情卡：报纸号外同款骨架，内容换成逐条对阵。
     玩家那场放最前、加高亮；其余按抽签顺序逐条浮现。 */
  const views=draws.map(cupDrawView);
  const v0=views[0];
  const rowHtml=(pr)=>{
    const side=t=>`${crestHtml(t.tier,t.idx,t.name,15,t.crestKey)}${t.name}<small>L${t.tier}</small>`;
    return `<div class="cd-row${pr.mine?' mine':''}">
      <span class="cd-h">${side(pr.h)}</span>
      <span class="cd-vs">vs</span>
      <span class="cd-a">${side(pr.a)}</span>
      ${pr.mine?'<span class="cd-tag">你的比赛</span>':''}
    </div>`;
  };
  const mine=v0.pairs.filter(pr=>pr.mine);
  const rest=v0.pairs.filter(pr=>!pr.mine);
  const ordered=[...mine,...rest];
  news.innerHTML=`
    <div class="nc-banner"><span class="nc-flash">抽签</span><span class="nc-kicker">${v0.cupName} · ${v0.roundName}</span></div>
    <div class="nc-title">${v0.myBye?'你的球队本轮轮空，直接晋级':(v0.myPair?(v0.myPair.home?'主场迎战 ':'客场挑战 ')+v0.myPair.opp.name:'对阵出炉')}</div>
    <div class="nc-meta"><span class="nc-chip">第 ${v0.week} 周 · 周三</span><span class="nc-chip">${v0.pairs.length} 场对决${v0.bye?' · 1 队轮空':''}</span></div>
    <div class="cd-list" id="cd-list"></div>
    ${views.slice(1).map(v=>`<div class="cd-more">${v.cupName} ${v.roundName}：${v.myPair?(v.myPair.home?'主场 vs ':'客场 @ ')+v.myPair.opp.name:(v.myBye?'轮空晋级':'对阵已定')}</div>`).join('')}`;
  news.style.display='block';
  const listEl=$('#cd-list');
  /* 逐条抽出：每条 300ms，玩家那场抽到后多停一拍。
     条数多时（足总杯 early 轮 25 场）压缩到 120ms，总时长封顶 ~4s。 */
  const step=ordered.length>12?120:300;
  for(let i=0;i<ordered.length;i++){
    if(token!==trainCineToken.n) return;
    const d=document.createElement('div');
    d.innerHTML=rowHtml(ordered[i]);
    const row=d.firstChild;
    listEl.appendChild(row);
    listEl.scrollTop=listEl.scrollHeight;
    await wait(ordered[i].mine?step+260:step);
  }
  if(token!==trainCineToken.n) return;
  const goBtn=document.createElement('button');
  goBtn.className='btn primary';
  goBtn.id='btn-newseason';
  goBtn.style.cssText='margin-top:14px;width:100%';
  goBtn.textContent='进入本周';
  news.parentNode.appendChild(goBtn);
  goBtn.onclick=()=>{
    if(token!==trainCineToken.n) return;
    layer.classList.remove('show');
    goBtn.remove();
    saveChecked();
    if(done)done();
  };
  news.scrollIntoView && news.scrollIntoView({block:'nearest'});
}

/* ---------- 转会 / 求购 / 出售 报价（1202.6：租借已移除） ---------- */
/* 1204.3：被动报价（contract/upgrade/sell）已随购买报价模块移除，
   只剩母队续约与主动示好的回应两类。 */
const OFFER_INFO={
  renew   :{kicker:'合同到期 · 续约',      accept:'续约',     stay:'不续约'},
  approach:{kicker:'主动示好 · 对方回应',  accept:'接受邀请', stay:'拒绝 · 留队'}
};
function showOffers(opts){
  opts=opts||{};
  /* 1204.3：从合同面板点开时记录来源 —— 报价层右上角变返回箭头，
     关闭只收自己，合同面板留在下面（与 ov-impact 同一套机制）。 */
  if(opts.from) panelFrom['offer-layer']=opts.from;
  else delete panelFrom['offer-layer'];
  syncPanelCloseBtn('offer-layer');
  const box=$('#offers-box'); box.innerHTML='';
  const src=(G.offers||[]).map((o,i)=>({o,i}))
    .filter(x=>!opts.kinds || opts.kinds.includes(offerKind(x.o)));
  if(!src.length){ box.innerHTML='<div class="muted">没有符合条件的报价</div>'; }
  $('#offer-layer').classList.add('show');
  src.forEach(({o,i})=>{
    const info=OFFER_INFO[o.kind||'contract']||OFFER_INFO.contract;
    const d=document.createElement('div');
    d.className='offer-card';
    const row=`<div class="offer-row">周薪 ${moneyWk(o.salary)} · ${o.years} 年合同</div>`;
    const bandTxt=BAND_LABEL[o.band]||'';
    /* 1204.2：示好报价带上兴趣值（主动出击的回报可视化） */
    const interestTxt=(o.kind==='approach'&&typeof o.interest==='number')?` · 兴趣 ${o.interest}`:'';
    d.innerHTML=`<div class="offer-kicker">${info.kicker}</div>
      <div class="offer-club">${o.club} <span class="tag t${o.tier}">${tierName(o.tier)}</span></div>
      <div class="offer-row">定位 ${o.role}${bandTxt?` · 球队目标 ${bandTxt}`:''}${interestTxt}</div>
      ${row}`;
    const b=document.createElement('button');
    b.className='btn small'; b.style.cssText='background:var(--grass);color:#fff';
    b.textContent=info.accept;
    b.onclick=()=>{
      const kind=offerKind(o);
      acceptOffer(i);
      $('#offer-layer').classList.remove('show');
      /* 1203.20：续约不产生转会新闻 —— acceptOffer 的 renew 分支已生成
         「续约快讯」（无 fromClub，报纸卡只摆当前队徽）。
         旧版这里无条件 buildTransferNews 覆盖，续约被写成「加盟」，
         还从 transferHistory 拿到很久以前的旧东家，摆出
         「初始队 → 当前队」的假转会对照。 */
      if(kind!=='renew'){
        G.lastTransferNews = buildTransferNews(o);
        toast(`体检、签字、举起球衣——你正式成为 ${o.club} 的人。`);
      }else{
        toast(`签字落笔——你和 ${o.club} 的故事继续。`);
      }
      if($('#offseason') && $('#offseason').classList.contains('active')) renderOffseason();
      syncSeason();               /* 更换俱乐部 → 按新联赛重排赛程 */
      renderAll(); saveChecked();
    };
    const stay=document.createElement('button');
    stay.className='btn small'; stay.style.cssText='background:var(--bg);color:var(--ink)';
    stay.textContent=info.stay;
    stay.onclick=()=>{
      /* 1204.3：只移除被拒绝的这份报价（旧版清空全部 —— 多份示好回应
         并存时，拒绝一份会把其他家的一并扔掉）。续约被拒后合同至少保 1 年，
         由 ensureContract 兜底，不会出现无合同球员。 */
      const si=G.offers.indexOf(o); if(si>=0) G.offers.splice(si,1);
      if(offerKind(o)==='renew') G.contractYears=Math.max(G.contractYears,1);
      G.lastTransferNews=null;   /* 1202.5：拒绝报价=没有变动，不产生新闻 */
      d.remove();
      if(!box.children.length) $('#offer-layer').classList.remove('show');
      toast('你拒绝了报价。这里的草皮，你还没踩够。');
      renderAll(); saveChecked();
    };
    d.appendChild(b); d.appendChild(stay);
    box.appendChild(d);
  });
}

/* ---------- 渲染 ---------- */
function renderAll(){
  if(!G) return;
  preloadCrests();   /* 开档/读档/转会后身份键已定，补热自定义队名徽 */
  renderTop();
  renderTiles();
  renderTrainUI();
  renderDataPanel();
  renderCareer();
  renderAchv();
  if($('#ov-attr') && $('#ov-attr').classList.contains('show')) renderData();
  fitTiles();
}

/* 主界面 / 休赛期的方格尺寸：**只由列宽决定，永不按屏幕高度压缩**。
   ------------------------------------------------------------
   历史教训：旧版追求「整屏不滚动」，按 (屏高 − 顶栏底栏) / 排数压格子，
   在常规手机上就把格子压成小方块；且写死主界面 3 排，休赛期 2×2
   永远吃错兜底公式，缩得更惨。
   现行规则只有一条：宽 = 高 = 列宽（正方形），列宽被 body 的
   max-width:480px 限住；屏幕装不下就让页面滚动 —— 滚动可接受，
   把格子压成邮票不可接受。CSS 兜底 --tile-max:100% 即可撑满，
   本函数只负责清掉老版本残留的内联变量，保留函数名兼容调用点。 */
function fitTiles(){
  /* 显式清掉可能残留的内联变量（老版本存档页面 / Tauri 热重载会留下） */
  $$('.tiles').forEach(tiles=>{
    if(tiles.style.getPropertyValue('--tile-max')) tiles.style.removeProperty('--tile-max');
  });
  syncBarSpace();
}
/* 1205.2 · 底栏占位实测（第 3 问：休赛期话语权方格被底栏按钮遮挡）
   ------------------------------------------------------------
   CSS 里 .os-body / .home-body 的底部留白已改成
     calc(var(--bar-h) + var(--bar-gap))
   --bar-h 的 CSS 默认值 calc(78px + env(safe-area-inset-bottom)) 只是兜底；
   这里量一次**两条底栏的真实 offsetHeight 取较大者**写回根变量。
   offsetHeight 天然包含底栏自己的 padding-bottom（其中已含 env 安全区），
   所以写回后 CSS 不再另加 env —— 不会重复计。于是：
     · 字号缩放 / 系统字体差异 / 未来加按钮 → 自动跟上，不用改常数；
     · 刘海屏安全区 → 实测值里已经带着，留白恰好盖住整条底栏。
   零 RNG、零副作用（只写一个 CSS 变量），预览路径安全。
   量不到（元素不存在 / 高度 0，如测试桩）就保持 CSS 默认值不动。 */
function syncBarSpace(){
  const root=document.documentElement;
  if(!root||!root.style||typeof root.style.setProperty!=='function') return;
  let h=0;
  ['#bottombar','#os-bar'].forEach(sel=>{
    const el=$(sel);
    if(el&&typeof el.offsetHeight==='number'&&el.offsetHeight>h) h=el.offsetHeight;
  });
  if(!(h>0)) return;
  root.style.setProperty('--bar-h',Math.round(h)+'px');
}
/* 切屏 / 旋转后重新量一次（等下一帧，display 生效后再算） */
function refitTiles(){ requestAnimationFrame(fitTiles); }
window.addEventListener('resize',()=>{ if(G) fitTiles(); });
window.addEventListener('orientationchange',()=>{ if(G) refitTiles(); });

function renderTop(){
  if(!G) return;
  $('#v-name').textContent=G.name;
  $('#v-pos').textContent=G.position;
  $('#v-age').textContent=G.age+' 岁';
  $('#v-club').textContent=`${myClubName(G)} · ${tierName(G.clubTier)}`;
  $('#v-season').textContent=G.retired
    ?`生涯已退役 · ${G.history.length} 个赛季`
    :`第 ${G.season} 赛季 · 第 ${Math.min(viewRound+1,fixtures.length||1)} / ${fixtures.length||34} 轮`;
  const badge=$('#achv-badge');
  if(badge) badge.textContent=ACHIEVEMENTS.filter(a=>G.achievements&&G.achievements[a.id]).length;
  const seasonOver = viewRound>=fixtures.length;
  const btn=$('#btn-continue');
  if(btn){
    btn.disabled = !!G.retired;
    btn.textContent = G.retired?'已退役':seasonOver?'赛季收官'
      :(playerInjured(G)?`继续 · 伤缺 ${G.playerInjury.weeks} 周`:'继续');
  }
  /* 1204.6：退役回看模式下模拟按钮同步禁用（openSimSeason 本有守卫，
     但按钮亮着会误导玩家以为还能推进赛季） */
  const simBtn=$('#btn-sim-season');
  if(simBtn){
    simBtn.disabled=!!G.retired;
    simBtn.textContent=G.retired?'已退役':'模拟赛季';
  }
}

/* 主界面四宫格 */
function renderTiles(){
  if(!G) return;
  /* v1201.9：第 5 格从「个人影响」换成「赛程」，元素 id 也换了。
     这一段所有写入都改成「元素不在就跳过」的写法 —— 老存档 / 缓存混载时
     页面里可能还是旧结构，一处 null 报错会让整个 renderTiles 中断，
     后面所有格子都停在占位符上。宁可少刷一格，不要整屏空白。 */
  const ca=calcCA(G);
  const $ca=$('#tile-ca'); if($ca) $ca.textContent=starsText(caStars(ca));
  const $as=$('#tile-attr-sub'); if($as) $as.textContent=`潜力 ${starsText(caStars(G.potential))} · ${pctText(ca,G.clubTier)}`;

  const over=viewRound>=fixtures.length;
  const plan=G.trainPlan;
  const module=plan?findTrainModule(plan.line,plan.nature):currentModule();
  const planDays=plan?plan.days:trainDays;
  const confirmed=!!plan && G.planRound===viewRound;
  $('#tile-train-main').textContent=G.retired?'已退役':over?'赛季结束':(module?module.name:'未安排');
  $('#tile-train-sub').textContent=G.retired||over?'—':`每周 ${planDays} 天${confirmed?' · 已确认':' · 待确认'}`;
  /* 预期体能：按当前安排推算下周开场体能，显示百分比数值。
     换人线按 FIT_LOW_SUB_PCT=40% / FIT_KEY_SUB_PCT=20% 判定（见 data.js）。
     数值为主、颜色为辅：<50% 红 / <70% 橙 / 其余绿，一眼看出危险。 */
  const peek=weekFitnessPreview(module||currentModule(),planDays);
  const peekColor=fitNumColor(peek.afterPct);
  /* v1201.10：体能数值改成「白色小药丸」承载。
     方格本体现在是橙实心 + 底部半透明暗带，原来那种「文字直接染红/橙/绿」
     在这两个底色上都塌了 —— 实测合成后对比度只有 1.85~1.97，
     等于三种颜色看起来一个样。改成白底药丸后，三档分别是
     5.34 / 5.09 / 5.42（都是在白底上算的），色差和可读性一起回来。 */
  $('#tile-train-foot').innerHTML=G.retired||over?'—':
    `预期体能 <span class="t-pill" style="color:${peekColor}">${peek.afterPct}%</span>`;
  $('#tile-train-foot').className='t-foot';

  /* 出场提示：下一场预期定位 + 预期上场时间
     v1201.11：脚注不再写「球队排名：第 N 名」。
     玩家原话：「右边的积分榜……外面显示联赛名次（现状那就不用写球队排名了）」
     排名独立成积分榜格之后，这里再说一遍是重复。现状格专讲
     「我这个人现在踢得怎么样」：定位 + 预期时间 + 教练给不给机会。 */
  const appr=appearancePlan(G);
  if(G.retired || over){
    $('#tile-role').textContent='赛季结束';
    $('#tile-minutes').textContent='等待赛季结算';
    $('#tile-play-foot').textContent='—';
  }else{
    /* 1205.1：戴上队长袖标时定位后缀「· 队长」。只在 drama/brutal
       且满足袖标资格时出现（isCaptain 在 stable 恒 false，文案不变）。
       同样只改这一行 —— 不新增分支，避免重蹈 1205.0c 吞分支的坑。 */
    $('#tile-role').textContent=appr.role+(isCaptain(G)?' · 队长':'');
    /* 1205.0c：伤期预期上场改「伤缺 N 周」（定位保留，不因伤降档），
       玩家一眼知道这周上不了。注意只换这一行文案 ——
       1205.0c 初版误写成独立 else-if 分支，把健康路径整段吞掉，
       正常开局现状格三行全是占位横线（玩家实测反馈）。 */
    $('#tile-minutes').textContent=playerInjured(G)
      ?`伤缺 · 还剩 ${G.playerInjury.weeks} 周`
      :`预期上场 ${appr.expectMinutes} 分钟`;
    /* 脚注改「赛季场均出场」（v1201.19）
       ------------------------------------------------------------
       玩家原话：「现状中下边的体能显示有些多余，因为显然训练下面的
                 预期体能更有用，这里要么显示赛季场均出场时间，要么不显示」。
       确实重复：训练格的脚注已经是「预期体能 86%」，那是下周的开场体能；
       现状格再报一个当前体能，是同一个量在相邻两格里说两遍，
       而且「当前体能」对"我现在踢得怎么样"这个问题没有回答力。

       场均出场才是这一格该有的读数 —— 它讲的是"教练到底用不用我"，
       和上面的定位（轮换球员）、预期上场时间构成一条完整的线：
       定位 → 这周给多少分钟 → 赛季实际场均多少分钟。
       分母用 apps（出场次数）而不是轮次数：替补登场 5 分钟的比赛
       也要按一场算，否则赛季初的数字会虚高。 */
    const st=G.seasonStats||{apps:0,minutes:0};
    const apps=st.apps||0;
    const avgMin=apps?Math.round((st.minutes||0)/apps):0;
    $('#tile-play-foot').innerHTML = apps
      ? `场均出场 <b>${avgMin}</b> 分钟`
      : '本赛季还没有出场';
  }

  /* 数据方格：本赛季核心数据 */
  const s=G.seasonStats;
  const avg=s.ratings.length?Math.round(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length*10)/10:0;
  $('#m-data-main').textContent=`${s.apps} 场`;
  $('#m-data-sub').textContent=`${s.goals} 球 · ${s.assists} 助攻`;
  /* 数据格底部改场均评分（v1201.11）。
     原来这里也写「联赛第 N 名」—— 名次现在由积分榜格统一负责，
     放这里等于三处重复（现状格 / 数据格 / 积分榜格都写）。
     数据格本来就该讲"我的产出"，场均评分才是它自己的指标。 */
  $('#m-data-foot').textContent=avg?`场均评分 ${avg.toFixed(1)}`:'场均评分 —';

  /* 数据面板里的「个人影响」卡（v1201.9 第二版）：
     它现在是数据网格的第 6 张卡，和另外五张同构 —— 一个数字 + 一个标签。
     玩家的话是「显示只要分数和个人影响就行，细节点进去看」，
     所以这里只写数值，不再往卡里塞「攻x·策y·守z」那种中间行。
     颜色按正负：绿=有贡献 / 红=拖后腿 / 0 附近不表态（墨色）。 */
  const S=G.seasonStats||{};
  const iv=impactTotal();
  const ibkNum=$('#ibk-num');
  if(ibkNum){
    ibkNum.textContent=(iv>0?'+':'')+iv.toFixed(1);
    ibkNum.className='num '+(iv>0.5?'up':iv<-0.5?'down':'flat');
  }

  renderFixtureTile();
  renderLeagueTile();
  renderCupTile();
  renderMarketTile();
}

/* ============================================================
   1205.0 P2c 冬季转会窗（主界面宽幅条 + 面板）
   ------------------------------------------------------------
   半程（第 19~23 轮）开一次，只够办一件事：走（示好 1 次）或
   留（向母队提 1 个要求）。窗口期外整条隐藏，主界面仍是 3 行 6 格。
   全部读确定性预览（winterInfo / canDemand），零 RNG 消耗。 */
function renderMarketTile(){
  const el=$('#tile-market');
  if(!el||!G) return;
  const info=winterInfo(G);
  /* 只在窗口期内出现（办完事也留着，显示「已办」而不是凭空消失） */
  const show=!G.retired&&info.phase!=='before'&&info.phase!=='closed';
  el.style.display=show?'':'none';
  if(!show) return;
  const left=$('#tile-market-left');
  if(left) left.textContent=info.open?`还剩 ${info.roundsLeft} 轮`:'已办';
  const badge=$('#tile-market-badge');
  if(badge){
    badge.textContent=info.open?'开窗':'已办';
    badge.className='mk-badge'+(info.open?'':' used');
  }
  const main=$('#tile-market-main'), sub=$('#tile-market-sub');
  if(info.open){
    if(main) main.textContent='半程了 —— 走，还是让俱乐部买人？';
    if(sub) sub.textContent='示好 1 次，或向母队提 1 个要求（二选一）';
  }else{
    const ap=info.log[0], dm=info.demands[0];
    if(main) main.textContent=ap?`已向 ${ap.club} 示好（兴趣 ${ap.interest}）`
      :dm?`${dm.name} · ${dm.granted?'俱乐部答应':'被拒绝'}`:'本窗口已处理';
    if(sub) sub.textContent='冬窗只够办一件事 · 下个窗口在赛季结束后';
  }
}
/* 冬窗面板：把「现在能做什么」摆在最上面，两个入口直通已有面板 */
function renderMarket(){
  if(!G) return;
  const info=winterInfo(G);
  const st=$('#mk-state');
  if(st){
    st.textContent=info.open?'开窗中':info.phase==='used'?'本窗口已办':'已关窗';
    st.className='mk-state'+(info.open?'':' off');
  }
  const note=$('#mk-note');
  if(note) note.textContent=info.open
    ?`第 ${WINTER_OPEN_ROUND+1}~${WINTER_CLOSE_ROUND} 轮 · 还剩 ${info.roundsLeft} 轮`
    :'窗口已关闭';
  const why=$('#mk-why');
  if(why){
    const pos=G.league?leaguePos(G.league,G.clubIdx):0;
    why.textContent=info.open
      ?`半程 ${viewRound} 轮踢完，球队排在第 ${pos} 位。真实足坛的冬窗就是为这种时刻存在的：看清了这支队的天花板，要么换个地方，要么让俱乐部掏钱。这个窗口只够办一件事。`
      :'冬窗已经处理完毕。下一个转会窗口在本赛季结束后的休赛期。';
  }
  const box=$('#mk-choices');
  if(box){
    box.innerHTML='';
    /* 走：示好 */
    const apLocked=demandMadeThisWindow(G);
    const go=document.createElement('button');
    go.className='mk-choice';
    go.innerHTML=`<b>走 · 主动示好</b>
      <i>向心仪球队抛出橄榄枝，兴趣 ≥60 递报价。冬窗只有 1 次机会（夏窗 3 次）。</i>
      <span class="mk-tag">${apLocked?'已向母队开口 · 关闭':info.open?`剩余 ${info.approachesLeft} 次`:'已用'}</span>`;
    go.disabled=!info.open||apLocked||info.approachesLeft<=0;
    go.onclick=()=>{ closePanel('ov-market'); renderApproach(); openPanel('ov-approach',{from:'ov-market'}); };
    box.appendChild(go);
    /* 留：话语权（冬窗只受理补强/加薪） */
    const okKinds=WINTER_DEMAND_KINDS.filter(k=>canDemand(G,k).ok);
    const stay=document.createElement('button');
    stay.className='mk-choice';
    stay.innerHTML=`<b>留 · 向母队提要求</b>
      <i>冬窗只受理「补强」与「续约加薪」—— 战术倾斜和设施改善是季前工程。只能提 1 个。开口后本窗口不能再示好其他球队（无论成败）。</i>
      <span class="mk-tag">${transferredThisWindow(G)?'新东家 · 关闭'
        :okKinds.length?`可提：${okKinds.map(k=>VOICE_REQ_INFO[k].name.replace('要求','')).join(' / ')}`
        :info.open?'分量不够或已提过':'已用'}</span>`;
    stay.disabled=!info.open||!okKinds.length;
    stay.onclick=()=>{ closePanel('ov-market'); renderVoice(); openPanel('ov-voice',{from:'ov-market'}); };
    box.appendChild(stay);
  }
  const lb=$('#mk-log');
  if(lb){
    const rows=[];
    info.log.forEach(a=>rows.push(`<div class="mk-log-row"><span>${a.club}</span>
      <span class="mk-res ${a.offer?'yes':'no'}">兴趣 ${a.interest} · ${a.offer?'递报价':'婉拒'}</span></div>`));
    info.demands.forEach(r=>rows.push(`<div class="mk-log-row"><span>${r.name}</span>
      <span class="mk-res ${r.granted?'yes':'no'}">${r.granted?'俱乐部答应':'被拒绝'} · 成功率 ${r.chance}%</span></div>`));
    lb.innerHTML=rows.length?'<div class="mk-log-title">本冬窗记录</div>'+rows.join(''):'';
  }
}

/* ============================================================
   杯赛 UI（1203 Phase C）
   ------------------------------------------------------------
   分工与赛程格一致：外面是摘要，里面是细节。
     格子  外：本周有杯赛 → 对手 + 轮次 + 出场状态
                没有     → 三项赛事各自走到哪
     面板  内：出场三选一（含体能账）+ 签表进度 + 逐轮战绩
   ============================================================ */
function cupTierLabel(tier){
  return tierName(tier);
}
/* 跨级别对阵的一句话定性：杯赛的魅力全在这里 */
function cupGapText(gap){
  if(gap>=3) return {txt:'低几个级别的对手 · 必须拿下',cls:'easy'};
  if(gap===2) return {txt:'低两个级别 · 必须拿下',cls:'easy'};
  if(gap===1) return {txt:'低一个级别 · 理应拿下',cls:'easy'};
  if(gap===0) return {txt:'同级别对话',cls:'even'};
  if(gap===-1) return {txt:'高一个级别 · 硬仗',cls:'hard'};
  if(gap===-2) return {txt:'高两个级别 · 巨人杀手之战',cls:'giant'};
  return {txt:'隔着几个级别的巨人 · 掀翻他们就是历史',cls:'giant'};
}
/* 1205.19 C1：杯赛对手定性（单一入口，两个消费点共用）。
   ------------------------------------------------------------
   欧洲冠军杯的对手全是英超名册前 16 ×1.10 的「欧洲豪门」，
   tierGap 恒 0 —— 直接走 cupGapText 会写「同级别对话」，
   把欧洲最高舞台说成一场普通英超内战，感知完全错位。
   这里按 cupId 分流：euro 走专属文案（hard/giant 情绪色），
   其余赛事**原样调 cupGapText**，一字未改（国内杯的巨人杀手叙事不动）。
   零 RNG，纯函数。 */
function cupOppGapText(cupId,gap){
  if(cupId==='euro'){
    return gap===0
      ? {txt:'欧洲豪门 · 单场定生死',cls:'hard'}
      : {txt:'欧洲豪门 · 一场输了就回家',cls:'giant'};
  }
  return cupGapText(gap);
}
/* 1203.10 赛事中心重做：主界面一个入口格 + ov-comps 面板。
   玩家原话：「赛事中心里面的数据应该像数据里面一样的风格，点开后也应该
   和个人影响一样单独弹出，并且下面的三个赛事点开后应该是独立的」。

   旧版是「联赛通栏大按钮 + 三个小按钮」，点任意杯赛都进同一个 ov-cup，
   三项赛事的进度与战绩混在一屏。现在与「数据」面板同构：
     上排 6 张 stat-card —— 本赛季全部赛事的合计数据
     下排 4 张可点开的卡 —— 联赛 + 三项杯赛，各自独立面板
   格子外露仍是：联赛名次/集团（renderLeagueTile）+ 杯赛一句话摘要。 */
/* 每项杯赛的卡片状态（1203.11 重做）。
   玩家原话：「杯赛外面不应该写类似7/9这样，而是应该写资格赛/第几轮，
   然后下面不用写是否出局，出局用红色，继续用黄色，夺冠用绿色显示。
   然后不要写类似本级别无此赛事，没有就用灰色，不可点开就可以了。」

   所以卡片三行各司其职：
     大字 num  = 轮次名（资格赛 / 第三轮 / 决赛 / 冠军），不是分数式进度
     标签 lab  = 赛事名（HTML 里写死）
     注脚 sub  = 本周对手，或下一轮周次；**不写「出局」「无资格」这类判词**
   状态全部交给颜色（cls）：
     live 本周要踢 → 实心酒红（最紧迫，先看见）
     alive 仍在签表 → 黄（继续）
     won  夺冠     → 绿
     out  出局     → 红
     none 无资格   → 灰 + disabled，不可点开
   注脚在出局时给「止步于第 X 轮」的事实（不是判词），无资格时留空。 */
function cupCompStatus(c,pv,id){
  const over=viewRound>=fixtures.length;
  const isLive=pv&&pv.cupId===id&&!over;
  /* 无资格：灰卡、空注脚、不可点。不写「本级别无此赛事」——
     灰色 + 点不动已经把话说完了，再写一行字是噪音。 */
  if(!c||!c.available) return {cls:'none',num:'—',txt:'',disabled:true};
  if(c.won) return {cls:'won',num:'冠军',txt:c.champion?'奖杯已入陈列室':'',disabled:false};
  if(isLive){
    return {cls:'live',num:pv.roundName,
      txt:pv.bye?'本轮轮空晋级':`${pv.home?'主':'客'} ${pv.opp}`,disabled:false};
  }
  if(!c.alive){
    /* 出局：大字停在止步的那一轮，注脚只说停在哪，不写「出局」二字 */
    return {cls:'out',num:c.eliminated||'—',txt:'',disabled:false};
  }
  if(c.nextRound) return {cls:'alive',num:c.nextRound,txt:cupWeekLabel(c.nextWeek),disabled:false};
  return {cls:'none',num:'—',txt:'',disabled:false};
}
/* 1203.11：杯赛周次的可读说法。week 0 是揭幕周（联赛第一轮之前），
   写「第 0 周」玩家看不懂，统一说「揭幕周」。 */
function cupWeekLabel(week){
  return (typeof week==='number'&&week<=SHIELD_WEEK)?'揭幕周':`第 ${week} 周`;
}
function renderCupTile(){
  if(!G) return;
  const all=cupViewAll(G);
  const pv=(!G.retired&&viewRound<fixtures.length)?cupWeekPreview(G):null;
  /* 主界面格子的杯赛摘要：本周有杯赛 → 对阵；否则存活项数 */
  const sumEl=$('#tile-cup-sum');
  if(sumEl){
    if(pv){
      sumEl.textContent=pv.bye?`${pv.cupName} 轮空晋级`:`${pv.cupName} ${pv.roundName} vs ${pv.opp}`;
      sumEl.className='comps-cupsum live';
    }else{
      const alive=all.filter(c=>c.available&&c.alive&&!c.won).length;
      const won=all.filter(c=>c.won).length;
      sumEl.textContent=won?`杯赛 ${alive} 项进行中 · ${won} 冠`:(alive?`杯赛 ${alive} 项进行中`:'杯赛暂无进行项');
      sumEl.className='comps-cupsum';
    }
  }
  /* 上排：本赛季全部赛事合计（与数据面板的 6 张卡同一套字段与写法） */
  const statBox=$('#comp-stats');
  if(statBox){
    const S=G.seasonStats||{};
    const apps=S.apps||0, minutes=S.minutes||0, ratings=S.ratings||[];
    const avg=ratings.length?(ratings.reduce((a,b)=>a+b,0)/ratings.length):0;
    statBox.innerHTML=`
      <div class="stat-card"><div class="num">${apps}</div><div class="lab">出场</div></div>
      <div class="stat-card"><div class="num">${S.goals||0}</div><div class="lab">进球</div></div>
      <div class="stat-card"><div class="num">${S.assists||0}</div><div class="lab">助攻</div></div>
      <div class="stat-card"><div class="num">${avg?avg.toFixed(1):'—'}</div><div class="lab">场均评分</div></div>
      <div class="stat-card"><div class="num">${apps?Math.round(minutes/apps):0}</div><div class="lab">场均分钟</div></div>
      <div class="stat-card"><div class="num">${S.motm||0}</div><div class="lab">全场最佳</div></div>`;
  }
  /* 下排：三项杯赛卡，各自点开独立面板。
     1203.11：大字 = 轮次名，注脚不写判词，状态全靠颜色；
     无资格 → 灰卡 + disabled，点不动（不再写「本级别无此赛事」）。 */
  CUP_ORDER.forEach(id=>{
    const el=$('#comp-cup-'+id); if(!el) return;
    const stEl=$('#comp-'+id+'-status');
    const numEl=$('#comp-'+id+'-num');
    const c=all.find(x=>x.id===id);
    const st=cupCompStatus(c,pv,id);
    el.classList.remove('live','out','won','none','alive');
    el.classList.add(st.cls);
    if(stEl) stEl.textContent=st.txt;
    if(numEl) numEl.textContent=st.num;
    /* 无资格：真的禁用（按钮 disabled + aria），不是只染灰 */
    el.disabled=!!st.disabled;
    el.classList.toggle('disabled',!!st.disabled);
    if(st.disabled){ el.onclick=null; return; }
    /* 1203.11：压一层而非换一层 —— 赛事中心留在下面，
       子面板右上角变返回箭头，点它回到赛事中心。 */
    el.onclick=()=>{ openPanel('ov-cup-'+id,{from:'ov-comps'}); };
  });
  /* 联赛卡：名次 + 级别 + 轮次 */
  const lgOpt=$('#comp-opt-league');
  if(lgOpt){
    lgOpt.onclick=()=>{ openPanel('ov-league',{from:'ov-comps'}); };
    const L=G.league;
    const posEl=$('#comp-lg-pos'), subEl=$('#comp-lg-sub');
    if(L){
      const rows=leagueSort(L.teams).map((t,i)=>({t,pos:i+1}));
      const my=rows.find(r=>r.t.idx===L.clubIdx);
      if(posEl) posEl.textContent=my?`${my.pos}`:'—';
      if(subEl) subEl.textContent=`${tierName(G.clubTier)} · 第 ${Math.min(viewRound+1,fixtures.length)}/${fixtures.length} 轮`;
    }else{
      if(posEl) posEl.textContent='—';
      if(subEl) subEl.textContent='暂无联赛';
    }
  }
}
/* ---------- 单项杯赛面板（1203.10 重做） ----------
   玩家原话：「下面的三个赛事点开后应该是独立的，这里应该是
   对阵情况/历史对战数据（最近5场）。现在这里的设计不好。」

   旧版三项共用一个面板：进度混排 + 战绩混排，想看足总杯得自己在
   一屏里筛。现在每项一个 overlay（ov-cup-fa / lc / shield），
   结构与「个人影响」面板同构，数据卡与「数据」面板同款：
     英雄区   这项赛事走到哪了（大数字 = 已过轮次 / 总轮次）
     数据卡   这项赛事的出场/进球/助攻/场均评分/场均分钟/全场最佳
     对阵情况 本周那场（或下一轮）+ 逐轮进度条 + 已公布签表
     历史对战 这项赛事最近 5 场（season-table）

   ---- 零随机消耗 ----
   面板会被反复打开，所以这里绝不主动抽签：只读 st.drawnRound 缓存
   （开赛前一周的抽签动画已经抽过并公布）。没有缓存就只显示轮次与周次，
   不现场抽 —— 否则「只是看了一眼」就推进了独立流，签表与动画对不上。 */
function renderCupCompPanel(id){
  if(!G) return;
  const hero=$('#cup-'+id+'-hero');
  const statBox=$('#cup-'+id+'-stats');
  const duel=$('#cup-'+id+'-duel');
  const log=$('#cup-'+id+'-log');
  if(!hero&&!statBox&&!duel&&!log) return;
  const def=CUP_DEFS[id];
  const all=cupViewAll(G);
  const c=all.find(x=>x.id===id)||null;
  const over=viewRound>=fixtures.length;
  const pv=(!G.retired&&!over)?cupWeekPreview(G):null;
  const live=(pv&&pv.cupId===id)?pv:null;

  /* ---- 英雄区：走到哪了 ----
     1203.11：大字与卡片一致，用轮次名而不是「7/9」这种分数式进度。
     面板里可以写完整判词（这里是详情，玩家主动点进来看的），
     卡片外面才不写。 */
  if(hero){
    if(!c||!c.available){
      hero.innerHTML=`<div class="cc-hero-num none">—</div>
        <div class="cc-hero-lab">${def?def.name:id}</div>
        <div class="cc-hero-note">${c?c.reason:'本级别无此赛事'}</div>`;
    }else{
      const prog=Math.min(c.roundIdx,c.total);
      let cls='alive',num=c.nextRound||'—',note;
      const lab=`${def.name} · 共 ${c.total} 轮`;
      if(c.won){ cls='won'; num='冠军'; note='奖杯已经进陈列室了。'; }
      else if(!c.alive){ cls='out'; num=c.eliminated||'—'; note=`止步${c.eliminated||'—'}。${c.champion?`冠军：${c.champion}。`:''}`; }
      else if(live){ cls='live'; num=live.roundName; note=live.bye?'本周轮空，直接晋级下一轮。':`本周${live.home?'主场迎战':'客场挑战'} ${live.opp}。`; }
      else if(c.nextRound){ note=`下一轮：${c.nextRound} · ${cupWeekLabel(c.nextWeek)}（已过 ${prog} 轮）。`; }
      else { cls='none'; num='—'; note='本赛季这项赛事已经踢完。'; }
      hero.innerHTML=`<div class="cc-hero-num ${cls}">${num}</div>
        <div class="cc-hero-lab">${lab}</div>
        <div class="cc-hero-note">${note}</div>`;
    }
  }

  /* ---- 数据卡：这项赛事的分项统计（与数据面板同一套字段） ---- */
  if(statBox){
    const S=G.seasonStats||{};
    const cb=(S.cupByComp&&S.cupByComp[id])||{apps:0,goals:0,assists:0,minutes:0,ratings:[],motm:0};
    const apps=cb.apps||0, minutes=cb.minutes||0, ratings=cb.ratings||[];
    const avg=ratings.length?(ratings.reduce((a,b)=>a+b,0)/ratings.length):0;
    statBox.innerHTML=`
      <div class="dcd-card"><b>${apps}</b><span>出场</span></div>
      <div class="dcd-card"><b>${cb.goals||0}</b><span>进球</span></div>
      <div class="dcd-card"><b>${cb.assists||0}</b><span>助攻</span></div>
      <div class="dcd-card"><b>${avg?avg.toFixed(1):'—'}</b><span>场均评分</span></div>
      <div class="dcd-card"><b>${apps?Math.round(minutes/apps):0}</b><span>场均分钟</span></div>
      <div class="dcd-card"><b>${cb.motm||0}</b><span>全场最佳</span></div>`;
  }

  /* ---- 对阵情况 ---- */
  if(duel){
    const parts=[];
    if(!c||!c.available){
      parts.push(`<p class="muted">${c?c.reason:'本级别无此赛事'}，这项赛事与你无关。</p>`);
    }else{
      /* 本周那场：对手 + 级别差定性 + 体能 + 出场说明 */
      if(live&&!live.bye){
        const gap=cupOppGapText(id,live.tierGap);
        const roleName=live.roleName||(ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—');
        /* 1203.11：揭幕战排周六、本周没有联赛；其余杯赛排周三、周六还有联赛。
           训练上限与赛后流程两句话都要跟着分开说。 */
        const isShield=!!live.shield;
        const whenTxt=isShield?'揭幕周 · 周六':`第 ${live.week} 周周三`;
        const capTxt=isShield
          ?`揭幕周训练上限 ${TRAIN_DAYS_MAX} 天`
          :`双赛周训练上限 ${CUP_WEEK_TRAIN_CAP} 天`;
        const flowTxt=isShield
          ?'周六揭幕战 → 周日休整。联赛第一轮下周才开打，回主界面点「继续」，训练动画播到周六自动开打。'
          :'周三杯赛 → 休整 → 周六联赛。回主界面点「继续」，训练动画播到杯赛日自动开打。';
        parts.push(`
          <div class="cw-head">
            <div class="cw-title">${live.roundName} · ${whenTxt}</div>
            <div class="cw-sub">${live.home?'主场':'客场'} vs ${crestHtml(live.oppTier,live.oppIdx,live.opp,16,live.oppCrestKey)}${live.opp}
              <span class="cw-tier">${cupTierLabel(live.oppTier)}</span></div>
            <div class="cup-gap ${gap.cls}">${gap.txt}</div>
          </div>
          <div class="cw-fit">当前体能 <b style="color:${fitNumColor(live.fitPct)}">${live.fitPct}%</b>
            <span class="cw-cap">${capTxt}</span></div>
          <div class="cw-label">出场安排<span class="cw-hint">教练按你的定位（${roleName}）安排，与联赛同一套规则，没体能就换下</span></div>
          <div class="cw-confirm-note">${flowTxt}</div>`);
      }else if(live&&live.bye){
        parts.push(`<div class="cw-head">
          <div class="cw-title">${live.roundName} · ${live.shield?'揭幕周':`第 ${live.week} 周`}</div>
          <div class="cw-sub">本轮轮空，直接晋级下一轮。不消耗体能。</div></div>
          <div class="cw-confirm-note">点主界面「继续」时自动晋级。</div>`);
      }
      /* 逐轮进度条：这项赛事自己的，不再和另外两项混排 */
      const prog=Math.min(c.roundIdx,c.total);
      const bar=Array.from({length:c.total},(_,i)=>
        `<i class="${i<prog?'done':''}${i===prog&&c.alive?' next':''}"></i>`).join('');
      const rdNames=def.rounds.map(r=>r.name).join(' → ');
      parts.push(`<div class="cl-row ${c.won?'won':(c.alive?'alive':'out')}">
        <div class="cl-top"><span class="cln">${c.name}</span>
          <span class="cls">${c.won?'冠军':(c.alive?(c.nextRound?`${c.nextRound} · ${cupWeekLabel(c.nextWeek)}`:'—'):`${c.eliminated||'—'}出局`)}</span></div>
        <div class="cl-bar">${bar}</div>
        <div class="cl-champ">${rdNames}</div>
        ${c.champion&&!c.won?`<div class="cl-champ">冠军：${c.champion}</div>`:''}
      </div>`);
      /* 已公布的整轮签表：只读缓存，不抽签（见函数头注释）。
         玩家那场黄底高亮，其余纸白行，与抽签动画同一套视觉。 */
      const st=cupState(id,G);
      const drawn=(st&&st.drawnRound)?st.drawnRound:null;
      if(drawn&&Array.isArray(drawn.pairs)&&drawn.pairs.length){
        /* Phase D：idx 透传（与 cupDrawView 同一口径），签表行才能定位队徽 */
        const slim=t=>t?{name:t.name,tier:t.tier,idx:t.idx,crestKey:t.crestKey,isPlayer:!!t.isPlayer}:null;
        const rows=drawn.pairs.map(pr=>({h:slim(pr.h),a:slim(pr.a),
          mine:!!(pr.h.isPlayer||pr.a.isPlayer)}));
        const ordered=[...rows.filter(r=>r.mine),...rows.filter(r=>!r.mine)];
        const side=t=>`${crestHtml(t.tier,t.idx,t.name,15,t.crestKey)}${t.name}<small>L${t.tier}</small>`;
        parts.push(`<div class="cc-draw-head">${drawn.roundName} 签表 · ${drawn.pairs.length} 场对决${drawn.bye?' · 1 队轮空':''}</div>
          <div class="cd-list cc-draw">${ordered.map(pr=>`
            <div class="cd-row${pr.mine?' mine':''}">
              <span class="cd-h">${side(pr.h)}</span>
              <span class="cd-vs">vs</span>
              <span class="cd-a">${side(pr.a)}</span>
              ${pr.mine?'<span class="cd-tag">你的比赛</span>':''}
            </div>`).join('')}</div>`);
      }else if(c.alive&&!live&&c.nextRound){
        parts.push(`<p class="muted cc-draw-wait">${c.nextRound}的签表在开赛前一周抽签公布。</p>`);
      }
    }
    duel.innerHTML=parts.join('');
  }

  /* ---- 历史对战：这项赛事最近 5 场（与数据面板同款表格） ---- */
  if(log){
    const rows=(G.cupLog||[]).filter(r=>r.cup===id).slice().reverse().slice(0,5);
    if(!rows.length){
      log.innerHTML=`<p class="muted">${def?def.name:id}还没有比赛记录。</p>`;
    }else{
      log.innerHTML='<table class="season-table"><tr><th>轮次</th><th>对手</th><th>比分</th><th>分钟</th><th>球/助</th><th>评分</th></tr>'+
        rows.map(r=>{
          const sc=r.score?`${r.score[0]}-${r.score[1]}`:'—';
          const extra=r.pens?`<small> 点球${r.pens[0]}-${r.pens[1]}</small>`:(r.et?'<small> 加时</small>':'');
          const rating=r.played===false||r.rating==null
            ?`—<small> ${r.injured?'伤缺':'未登场'}</small>`:Number(r.rating).toFixed(1);
          const res=r.win?'<small class="up-txt"> 晋级</small>':'<small class="down-txt"> 出局</small>';
          return `<tr><td>${r.round}</td><td>${crestHtml(null,null,r.opp,14)} ${r.home?'主':'客'} ${r.opp||'—'}</td>
            <td>${sc}${extra}${res}</td><td>${r.minutes||0}</td>
            <td>${r.goals||0}/${r.assists||0}</td><td>${rating}</td></tr>`;
        }).join('')+'</table>';
    }
  }
}

/* ---------- 杯赛比赛流程 ----------
   与 playMatch 平行的第二条路径。区别：
     · 不推进 viewRound（杯赛不占联赛轮次）
     · 不写 matchLog（独立 cupLog）
     · 平局必须走加时/点球（引擎 cupPlayWeek 已处理）
   播放模式复用 startMatchPlayback，但结算走 settleCupMatch。 */
let pendingCupSettle=null;
/* 返回 true = 走了转播层（联赛由 closeMatchLayer 续接）；
   false = 已直接结算完，调用方可以立刻接着跑联赛。 */
function playCupMatch(auto){
  if(!G||G.retired) return false;
  const pv=cupWeekPreview(G);
  if(!pv){ toast('本周没有杯赛。'); return false; }
  /* 1203.11：揭幕周快照必须在结算**之前**取 —— cupPlayWeek 会把
     shieldDone 置 true，事后再问 shieldPending 就变成联赛第 1 周了。 */
  const shield=!!pv.shield;
  /* 1203.9：出场按球员定位自动安排（cupPlayWeek 默认 play），
     不再检查玩家是否手选过。 */
  /* 1205.16 B2：关键轮判定必须在 cupPlayWeek **之前**采样 ——
     结算会推进 st.roundIdx，事后再问就是下一轮（或 null）。 */
  const kcB2=keyMatchSample(G);
  const r=cupPlayWeek(null,G);
  if(!r){ toast('杯赛数据异常。'); return false; }
  saveChecked();
  const m=r.m;
  /* 1205.16 B2：关键轮后果入账。胜负按**最终晋级方**（点球赢了但
     比分是平局，不能说平），夺冠用 r.res.won（权威标记）。
     轮空没有比赛，不发新闻。转播路径的终场卡随后从账本读回同一条。 */
  const knC=(!r.bye&&kcB2&&kcB2.kind==='cup')
    ?settleKeyMatch(G,{win:m.penalties?!!m.penWin:!!m.win,draw:false,
      champion:!!(r.res&&r.res.won)},kcB2)
    :null;
  if(r.bye){
    renderAll();
    toast(`${pv.cupName} ${pv.roundName}：轮空，直接晋级。`);
    afterCupSettled(r);
    return false;
  }
  if(auto||!Array.isArray(m.beats)||!m.beats.length){
    renderAll();
    const champion=!!(r.res&&r.res.won);
    const res=champion?'夺冠':(m.penalties?(m.penWin?'点球晋级':'点球出局'):(m.win?'胜':'负'));
    toast(`${pv.cupName}：${m.score[0]}-${m.score[1]} ${res} ${pv.opp}${m.played?` · 评分 ${m.rating.toFixed(1)}`:(m.injured?' · 伤缺':' · 未登场')}`);
    /* 1205.16 B2：自动路径没有转播层，后果补一条 toast（与联赛
       settleMatchWith 的自动分支同纪律）。排在 afterCupSettled 的
       600ms 之后，两条提示不互相盖掉。 */
    if(knC) setTimeout(()=>toast(knC.text),1500);
    afterCupSettled(r);
    /* 1203.9：自动模式（模拟/收官）杯赛结算后直接续联赛，
       恢复已在 cupPlayWeek 入账；播放模式由 closeMatchLayer 续播。
       1203.11：揭幕周例外 —— 社区盾踢完本周就没有比赛了，
       联赛第 1 轮属于下一周，必须由调用方走完周日休息再开。 */
    if(auto && !shield && viewRound<fixtures.length && !G.retired) playMatch(true);
    return false;
  }
  /* 播放模式：转播层播完再提示结果。杯赛已在 cupPlayWeek 里入账，
     所以这里不需要 pendingSettle（那是联赛的延迟结算机制）。
     resumeFrom：杯赛日之后一天 —— 双赛周是周四（索引 3），续播到周六联赛；
     揭幕周是周日（索引 6），续播只点亮赛后休息日收尾。
     shield/double/weekNo 都在开播这一刻锁定，结算后状态已变，不能再问。 */
  pendingCupSettle={r,pv,shield,
    resumeFrom:shield?SHIELD_MATCH_DAY+1:CUP_MATCH_DAY+1,
    double:shield?false:isDoubleWeekNow(G),weekNo:viewRound+1};
  /* 揭幕周标题不写「第 1 轮」——这一场在联赛第一轮之前 */
  startMatchPlayback(m,{opp:pv.opp,home:pv.home,round:viewRound+1,
    title:shield?`揭幕战 · ${pv.cupName}`:null},viewRound+1,[],[]);
  return true;
}
/* 杯赛结算后的统一提示：成长 / 成就 / 淘汰 / 夺冠 */
function afterCupSettled(r){
  if(!r||!r.res) return;
  const res=r.res;
  const msgs=[];
  if(res.won) msgs.push(`${r.pend?r.pend.roundName:''}夺冠！`);
  else if(res.eliminated) msgs.push(`${res.round}出局`);
  else if(res.win) msgs.push('晋级下一轮');
  if(res.giantKill) msgs.push('巨人杀手');
  if(res.unl&&res.unl.length) msgs.push('成就：'+res.unl.map(u=>u.name).join('、'));
  if(msgs.length) setTimeout(()=>toast(msgs.join(' · ')),600);
  renderAll();
}

/* 赛程方格（v1201.12：外面只回答"踢谁、多难"）
   ------------------------------------------------------------
   玩家原话：「赛程外面就写踢谁，难度如何，点开里面才是最近状态以及排名，
              并且把里面的积分榜删掉」

   v1201.11 把四组信息压进了 105px 高的半格：
   双方队名 + 双方近 5 场点 + 双方名次 + 难度胶囊。
   玩家扫一眼要处理 4 组信息，才能得到"我要踢谁"这个唯一答案。

   v1201.12 掰正分工 —— **外面只回答一个问题。**
   近 5 场与双方名次全部退进面板（renderFixturePanel 的 #fx-duel），
   因为那是"点开才想知道"的二手信息。

   这一格里现在只有三样东西：
     标题行   赛程 + 第 N 轮
     .fx-who  主/客小胶囊 + 大字号对手名（主角）
     .fx-meta 难度胶囊（红/橙/绿）

   数据来源仍是现成的，没有新增引擎字段：
     · 轮次/对手/主客 = nextFixture()
     · 难度           = fixtureDifficulty()（用联赛内强度排名差，不用 atk/def 相除） */
function renderFixtureTile(){
  const oppEl=$('#tile-fx-opp');
  if(!oppEl) return;                       /* 老结构页面：整格跳过，不砸掉别的格 */
  const haEl=$('#tile-fx-ha'), rdEl=$('#tile-fx-round'), diffEl=$('#tile-fx-diff');
  const crestEl=$('#tile-fx-crest');

  const fx=nextFixture();

  if(!fx){
    /* 赛季结束 / 退役：四个位置都写兜底文案。
       不整格清空 —— 那样格高会塌，和旁边五格对不齐。

       v1201.19：难度胶囊现在是实心底色块，兜底态不能再写
       `--dot:transparent`（会变成一颗透明胶囊 + 白字，等于消失）。
       所以整颗藏掉，底栏改写成一句灰色说明。 */
    oppEl.textContent=G.retired?'已退役':'赛季结束';
    if(crestEl) crestEl.innerHTML='';
    if(haEl){
      haEl.textContent=G.retired?'运动员生涯已结束':'下赛季再来';
      haEl.classList.remove('away');
      haEl.style.display='';
    }
    if(rdEl) rdEl.textContent='—';
    if(diffEl){
      diffEl.innerHTML='';
      diffEl.style.display='none';
    }
    return;
  }
  /* 有赛程时把两处都恢复显示（可能被上一轮藏过） */
  if(haEl) haEl.style.display='';
  if(diffEl) diffEl.style.display='';

  /* 1203.11：揭幕周这一格讲的是社区盾（本周六），不是联赛第 1 轮。
     对手/主客/难度全部换成社区盾那场 —— 否则格子写着联赛对手、
     角标写着「揭幕战」，两件事对不上。 */
  const shieldWk=shieldPending(G);
  const cw=shieldWk?cupWeekSummary(G):null;
  const showHome=(shieldWk&&cw)?cw.home:fx.home;
  const showOpp=(shieldWk&&cw)?(cw.bye?'本轮轮空':cw.opp):fx.opp;

  /* 主/客：底栏的**小色点 + 小字**（v1201.19 降级）。
     玩家原话：「主客场应该放在下面，颜色用小点显示，难度放在球队名下面」。
     v1201.17 曾是队名下面的胶囊 —— 那样主/客的分量压过了难度，反了。
     现在它退回底栏：7px 色点（主场红 / 客场蓝）+ 10.5px 墨字，
     JS 只管文字与 .away 类（颜色只写在 CSS）。 */
  if(haEl){
    haEl.textContent=showHome?'主场':'客场';
    haEl.classList.toggle('away', !showHome);
  }
  oppEl.textContent=showOpp;
  /* Phase D：对手队徽挂兄弟节点 —— #tile-fx-opp 的 textContent
     必须保持纯队名（测试与无障碍都读它）。轮空/无对手时不挂徽。 */
  if(crestEl){
    const bye=shieldWk&&cw&&cw.bye;
    crestEl.innerHTML=(!bye&&showOpp&&showOpp!=='本轮轮空')
      ?crestHtml(shieldWk&&cw?cw.oppTier:G.clubTier,
        shieldWk&&cw?cw.oppIdx:null,showOpp,34,
        shieldWk&&cw?cw.oppCrestKey:null):'';
  }

  if(rdEl){
    /* 1203.1：关键战打标 —— 德比/争冠/保级/升级卡位/杯赛关键轮。
       角标从「第 N 轮」换成关键战标签，让玩家在主界面就看到「这场不一样」。
       揭幕周写「揭幕战」，联赛的关键战标签不贴（那是下一周的事）。 */
    const km=shieldWk?null:keyMatchOf(G);
    rdEl.textContent=shieldWk?'揭幕战':(km?km.label:`第 ${fx.round} 轮`);
    rdEl.classList.toggle('key',!!km||shieldWk);
  }
  /* 难度：揭幕周按社区盾对手的级别差估（跨级别提示同一套口径），
     没有对手（轮空）就不显示胶囊。 */
  const d=(shieldWk&&cw)
    ?(cw.bye?null:cupTileDifficulty(cw.oppTier-G.clubTier,cw.home))
    :fixtureDifficulty(fx);
  /* 难度胶囊（v1201.19 提级）：队名正下方的实心胶囊。
     三档色来自 fixtureDifficulty，写到 --dot 上，CSS 用它当底色；
     白字 + 墨描边 + 硬投影，是这一格唯一的彩色块。 */
  if(diffEl){
    if(!d){ diffEl.innerHTML=''; diffEl.style.display='none'; }
    else{
      diffEl.style.display='';
      diffEl.style.setProperty('--dot',d.color);
      diffEl.innerHTML=`<span>${d.label}</span>`;
    }
  }
  /* 名次不再写在格子上 —— 它现在归属积分榜格（那里写着"第几名 + 哪个集团"）。
     同一件事在相邻两格里各说一遍，玩家会以为是两个不同的指标。 */
}
/* 积分榜方格（v1201.11 新增，v1201.12 重划职责）
   ------------------------------------------------------------
   玩家原话（v1201.11）：「右边的积分榜就专门放积分榜，外面显示联赛名次，
                          里面……升降级红绿分割线太难看了，应该用底色」
   玩家原话（v1201.12）：「积分榜外面也是只写第几名，属于哪个集团，
                          点开里面才是具体积分榜」

   v1201.11 在这一格外面放了三块：名次 + 档位分差副文 + 迷你榜（我上下 3 行）。
   迷你榜的问题是它**没有上下文** —— 玩家看到三行排名，
   既不知道榜首是谁，也不知道榜尾，信息量为零却占掉半格高度。
   v1201.12 删掉迷你榜，把整格让给两个真正的外露信息：
     封面字  我方名次（28px）
     胶囊    所属集团（四档）

   注意：集团必须按"当前积分榜名次"分档，不能复用引擎的 bandOf()。
   引擎的 bandOf() 是按**球队 CA 在联赛里的排名**分的（开赛前就定死），
   那是"球迷预期"，不是"当前战绩"。直接复用会出现
   「第 14 名 · 争冠集团」这种自相矛盾的说法 —— 预赛季看着对，
   赛程过半一定错。这里另算一套按名次的分档（bandByRank）。 */
function renderLeagueTile(){
  const posEl=$('#tile-lg-pos');
  if(!posEl) return;
  const bandEl=$('#tile-lg-band');
  const L=G.league;

  if(!L){
    posEl.innerHTML='—';
    if(bandEl) setLeagueBand(bandEl,null,0);
    return;
  }

  const rows=leagueSort(L.teams).map((t,i)=>({t,pos:i+1}));
  const my=rows.find(r=>r.t.idx===L.clubIdx);
  const total=rows.length;

  /* 封面字：名次 + 小一号的「名」。
     用 <small> 而不是整串同号：数字是"封面字"，单位是"注释"，
     两者同号会让「第 3 名」看起来一样重，反而看不清数字。 */
  posEl.innerHTML=my?`${my.pos}<small>名</small>`:'—';
  if(bandEl) setLeagueBand(bandEl,my,total);
}

/* 按当前名次分档。分档线沿用引擎注释里的 20 队口径
   （前 4 / 5~8 / 9~15 / 16~19），但这里多处理两件事：
     1. 队数不是 20 时按比例缩放 —— tier 里每级都是 20 队，
        但赛季中途或测试场景可能更少，写死 15 会越界。
     2. 末位单独算「力争保级」—— 20 队时第 20 名落在 16~19 之外，
        按比例算会落到 releg 里，符合语义。 */
function bandByRank(pos,total){
  if(!pos||!total) return null;
  const p=pos/total;                       /* 0~1 的相对位置 */
  if(p<=0.20) return {id:'title', name:'争冠集团'};
  if(p<=0.40) return {id:'upper', name:'中上游'};
  if(p<=0.80) return {id:'safe',  name:'保级无忧'};
  return {id:'releg', name:'力争保级'};
}

/* 把集团写进格子标签。data-band 决定底色（CSS 里四条规则），
   不用 inline style —— 这样配色可以纯静态校验，不会被 JS 绕过。

   v1201.14：文字包一层 <span>。
   标签改成了「左色标 + 右文字」的票根形（CSS .lg-band::before 画色标），
   flex 容器里的裸文本会成为一个匿名 flex 项，和 ::before 一起被拉伸；
   包上 span 之后，色标是色标、文字是文字，两层各管各的。 */
function setLeagueBand(el,my,total){
  if(!el) return;
  if(!my){
    el.innerHTML='<span>暂无排名</span>';
    el.setAttribute('data-band','none'); return;
  }
  const b=bandByRank(my.pos,total);
  el.innerHTML=`<span>${b?b.name:'暂无排名'}</span>`;
  el.setAttribute('data-band',b?b.id:'none');
}
/* ---------- 赛程：下一场对手 + 难度（v1201.9） ---------- */

/* 当前该踢的那一场。赛季踢完返回 null。
   索引就是 viewRound —— 与 playMatch 里的 fixtures[viewRound] 同一个口径，
   不要另算（曾经这里用 viewRound+1，结果卡片上显示的是再下一轮）。 */
function nextFixture(){
  if(!G||!fixtures||!fixtures.length) return null;
  if(viewRound>=fixtures.length) return null;
  const f=fixtures[viewRound];
  if(!f) return null;
  return { opp:f.opp, home:f.home, round:viewRound+1, oppIdx:f.oppIdx };
}

/* 对手难度：六级人话 + 绿→黄→橙→红渐变（1203.9，玩家要求
   「应该是 6 级，旗鼓相当也分主客场……绿到红的过渡，中间是黄色和橙色」）。

   注意：踩过的坑（别再用 atk/def 相除）：
   第一版写的是 `(op.atk/op.def) / (me.atk/me.def)`，看着很讲道理 ——
   引擎里进球就是用 atk/def 算的。但实测全跑一遍，**9.5% 的场次落在
   「旗鼓相当」，其他全是「强敌」**。原因在 leagueStrength：
   玩家那一队的 atk 会被存在感修正，而它是全联赛里唯一被这样处理
   的一队，于是「我方比值」天然偏低，拿它当分母等于把每个对手都放大。
   这个比值**跨队不可比**。

   改用「联赛内强度分位」：把所有 20 队的 strength 排一遍，
   看我方排第几、对手排第几，用名次差说话。
   这是同一把尺子量所有队，也正好对上玩家的直觉 ——
   「联赛第 3 打第 18，是弱旅」。

   1203.9 六级口径：名次差定基础档（1~4），主客场再推一档 ——
     gap ≤ -8   强敌（基础 4）     客场 → 6 级「地狱客场」，主场仍 5
     -8 < gap ≤ -3 偏强（基础 3） 客场 → 5 级「硬仗」，主场仍 4
     -3 < gap < 3  旗鼓相当（基础 3）主场 → 3「主场之利」/ 客场 → 4「客场硬仗」
     3 ≤ gap < 8   偏弱（基础 2）  主场 → 1 级，客场仍 2
     gap ≥ 8    弱旅（基础 1）     主场 1 级「稳拿三分」，客场仍 2
   主客场只推一档、不叠加：强队主场仍是 5 级（强敌就是强敌），
   弱队客场仍是 2 级（再弱也是客场）。两个极端「强队+客场=6、
   弱队+主场=1」成立；旗鼓相当不再被主客场洗掉 —— 主场占便宜（3），
   客场吃亏（4），同一档实力两种处境。

   六色走 绿→黄绿→黄→橙→红→深红 的色相过渡，全部验过
   WCAG AA（白字 ≥4.5:1）且相邻 ΔE ≥25、与赛程紫 ΔE ≥25
   （见 tools/check-tile-colors.js）：
     1 深绿 #0e7a3e / 2 橄榄 #647f1c / 3 芥末黄 #937000
     4 深橙 #b35200 / 5 绯红 #cf2330 / 6 深红 #870d1f */
const DIFF_LEVELS=[
  null,
  {label:'稳拿三分',color:'#0e7a3e'},
  {label:'胜算不小',color:'#647f1c'},
  {label:'主场之利',color:'#937000'},
  {label:'客场硬仗',color:'#b35200'},
  {label:'硬仗',color:'#cf2330'},
  {label:'地狱客场',color:'#870d1f'}
];
/* 1203.11：杯赛难度胶囊（揭幕周赛程格用）。
   社区盾对手是别家英超豪门，不在本联赛 teams 里，fixtureDifficulty
   查不到会退回「主场之利」——那是错的。杯赛只能按级别差估：
   同级别（社区盾两家都是英超）→ 主场 3 / 客场 4；
   对手低级别 → 往下压；对手高级别 → 往上推。口径与 cupGapText 一致。 */
function cupTileDifficulty(tierGap,home){
  let lv;
  if(tierGap>=2) lv=1;
  else if(tierGap===1) lv=home?1:2;
  else if(tierGap===0) lv=home?3:4;
  else if(tierGap===-1) lv=home?4:5;
  else lv=home?5:6;
  const d=DIFF_LEVELS[lv];
  return {label:d.label,color:d.color,gap:tierGap,level:lv};
}
function fixtureDifficulty(fx){
  const near={label:'主场之利',color:'#937000',gap:0,level:3};
  if(!fx||!G||!G.league) return near;
  const L=G.league;
  const me=L.teams.find(t=>t.idx===L.clubIdx);
  const op=L.teams.find(t=>t.name===fx.opp);
  if(!me||!op) return near;

  /* 强度排名：strength 在 leagueStrength 里算好并挂在每队身上 */
  const rank=(t)=>{
    const st=(t&&typeof t.strength==='number')?t.strength:(t.atk||1)/(t.def||1);
    let n=0;
    for(const x of L.teams){
      const s=(typeof x.strength==='number')?x.strength:(x.atk||1)/(x.def||1);
      if(s>st) n++;          /* 比我强的有几队，名次就是 n+1 */
    }
    return n+1;
  };
  const myRank=rank(me), opRank=rank(op);
  /* gap > 0 表示对手名次比我靠后（比我弱）。
     基础档 1~5，主客场再推一档（客场 +1 上限 6 / 主场 -1 下限 1）：
       gap ≤ -8      强敌（基础 5）   客场 → 6 地狱客场 / 主场仍 5
       -8 < gap ≤ -3 偏强（基础 4）   客场 → 5 硬仗 / 主场仍 4
       -3 < gap < 3  旗鼓相当        主场 3 主场之利 / 客场 4 客场硬仗
       3 ≤ gap < 8   偏弱（基础 2）   主场 → 1 / 客场仍 2
       gap ≥ 8       弱旅（基础 1）   主客都是 1（再弱也是稳拿）
     旗鼓相当在基础档就按主客分开，不再二次推 ——
     否则「主场打同档队」会被洗成 2 级，实力差被主客场吃掉。 */
  const gap=opRank-myRank;
  let lv;
  if(gap<=-8) lv=fx.home?5:6;
  else if(gap<=-3) lv=fx.home?4:5;
  else if(gap<3) lv=fx.home?3:4;
  else if(gap<8) lv=fx.home?1:2;
  else lv=1;
  const d=DIFF_LEVELS[lv];
  return {label:d.label,color:d.color,gap,level:lv};
}

/* 1203.10：赛前主客场场面描写（氛围句池 + 取句函数）已移除。
   玩家原话：「赛程的对手信息里面的主客场描述有些多余，去掉」
             「比赛前的主客场描写效果不好，去掉」。
   主客场事实仍由 fxn-ha 徽标（主场/客场）与难度档体现，不再铺氛围句。 */

/* 赛程面板（v1201.12：只讲这一场 —— 下一场 + 双方近况/名次）
   ------------------------------------------------------------
   玩家原话：「点开里面才是最近状态以及排名，并且把里面的积分榜删掉」

   v1201.11 的赛程面板里有三块：下一场卡、联赛积分榜（6 行）、
   「查看完整积分榜」按钮。于是"赛程"点开看到的是别的两件事，
   而这一场真正的上下文（对手最近踢得怎么样）反而没地方放。

   v1201.12 只留两块：
     #fx-next  这一场是什么（对手 / 主客 / 难度）
     #fx-duel  双方各自最近 5 场 + 现在第几名
   积分榜整块搬去积分榜面板（renderLeaguePanel），两边各管一件事。

   近 5 场数据源 = team.form（js/league.js:56 初始化，90-93 推进，超 5 个 shift）。
   名次 = leaguePos(L, idx)（js/league.js:131）。
   两者与积分榜同源，不会互相打架。 */
function renderFixturePanel(){
  if(!G) return;
  /* ---- 上半：本周赛事日历（1203.1） ----
     真实世界周中杯赛（周三）+ 周末联赛（周六），中间 2 天恢复。
     日历把「哪天练、哪天踢、哪天休」摆清楚，双赛周不再无缝连踢。 */
  const calBox=$('#week-cal');
  if(calBox){
    const days=(G.trainPlan&&G.planRound===viewRound)?G.trainPlan.days:trainDays;
    const cal=weekCalendar(G,days);
    calBox.innerHTML=cal.map(d=>{
      let detail=d.note;
      if(d.kind==='cup'){
        const cw=cupWeekSummary(G);
        detail=cw?(cw.bye?'轮空晋级':cw.opp):'杯赛';
      }else if(d.kind==='league'){
        const fx=nextFixture();
        detail=fx?fx.opp:'联赛';
      }
      return `<div class="wc-day ${d.kind}">
        <span class="wc-l">${d.label}</span>
        <span class="wc-k">${d.note}</span>
        <span class="wc-d">${detail}</span>
      </div>`;
    }).join('');
  }
  const calNote=$('#fx-cal-note');
  if(calNote){
    /* 1205.0c：伤期日历说明 —— 训练照常、比赛观战，还剩几周 */
    if(playerInjured(G)){
      calNote.innerHTML=`伤缺期：周一~周五<b>照常训练</b> → 比赛日你只能观战（球队按没有你的阵容踢）。还剩 <b>${G.playerInjury.weeks} 周</b>康复，归零自动复出。`;
      calNote.style.display='';
    }else if(shieldPending(G)){
      calNote.innerHTML=`揭幕周：周一~周五照常训练 → <b>周六社区盾</b> → 周日休整。联赛第一轮下周才开打，本周只有这一场比赛。`;
      calNote.style.display='';
    }else if(isDoubleWeekNow(G)){
      calNote.innerHTML=`一周双赛：周三杯赛 → <b>周四/周五休整 2 天</b> → 周六联赛。杯赛与联赛之间体能按休息日恢复率回血，不是终场哨响立刻再踢。`;
      calNote.style.display='';
    }else{
      calNote.style.display='none';
      calNote.innerHTML='';
    }
  }
  /* ---- 杯赛对手卡（本周有杯赛时） ---- */
  const cupCard=$('#fx-cup-card');
  if(cupCard){
    const cw=cupWeekSummary(G);
    const over=viewRound>=fixtures.length;
    if(cw&&!over){
      const gap=cw.bye?null:cupOppGapText(cw.cupId,cw.oppTier-G.clubTier);
      const roleName=ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—';
      /* 1203.11：揭幕战排周六，其余杯赛排周三 */
      const cupDay=cw.cupId==='shield'?'周六':'周三';
      cupCard.innerHTML=`<div class="fxc-card">
        <div class="fxc-head"><span class="fxc-tag">${cw.cupName}</span>
          <span class="fxc-rd">${cw.roundName} · ${cupDay}</span></div>
        <div class="fxc-opp">${cw.bye?'本轮轮空 · 直接晋级':(cw.home?'主场 vs ':'客场 @ ')+crestHtml(cw.oppTier,cw.oppIdx,cw.opp,16,cw.oppCrestKey)+cw.opp}</div>
        <div class="fxc-foot">
          ${gap?`<span class="cup-gap ${gap.cls}">${gap.txt}</span>`:''}
          <span class="fxc-app">${roleName} · 按定位出战</span>
        </div>
      </div>`;
    }else{
      cupCard.innerHTML='';
    }
  }
  /* ---- 下半：联赛对手信息 ---- */
  const box=$('#fx-next');
  const fx=nextFixture();
  if(box){
    if(!fx){
      box.innerHTML=`<div class="fxn-done">${G.retired?'你已经退役了。':'本赛季联赛已全部结束。'}</div>`;
    }else{
      const d=fixtureDifficulty(fx);
      const lv=d.level||3;
      const meter=[1,2,3,4,5,6].map(i=>`<i class="${i<=lv?'on':''}"></i>`).join('');
      /* 关键战打标（1203.1）：德比/争冠/保级/升级卡位。
         1203.11：揭幕周本周踢的是社区盾，联赛那场属于下一周 ——
         不能把下一轮的德比/关键战标签贴到这一周来。 */
      const km=shieldPending(G)?null:keyMatchOf(G);
      const kmTag=km?`<span class="fxn-key ${km.kind}">${km.label}</span>`:'';
      const kicker=shieldPending(G)
        ?`下周 · 第 ${fx.round} 轮 · 周六（本周先踢社区盾）`
        :`下一场 · 第 ${fx.round} 轮 · 周六`;
      box.innerHTML=`
        <div class="fxn-top">
          <span class="fxn-kicker">${kicker}</span>
          <span class="fxn-ha${fx.home?'':' away'}"><i></i>${fx.home?'主场':'客场'}</span>
        </div>
        <div class="fxn-opp">${fx.opp}${kmTag}</div>
        <div class="fxn-diff" style="--dot:${d.color}">
          <span class="fxn-pill">${d.label}</span>
          <span class="fxn-meter">${meter}</span>
        </div>
        ${km?`<div class="fxn-keydesc">${km.desc}</div>`:''}`;
    }
  }
  renderFixtureDuel(fx);
  /* ---- 下周预告（1203.1：玩家要求下一周赛程可见） ---- */
  renderNextWeekPreview();
}
/* 下周预告：下一轮的联赛对手 + 落在下一周的杯赛轮次。
   只读展示，不生成 pending（抽签在玩家真正进入那一周时才发生）。 */
function renderNextWeekPreview(){
  const el=$('#fx-nextweek');
  if(!el||!G) return;
  /* 1203.11：揭幕周的「下一周」就是联赛第 1 周（viewRound 仍是 0），
     不能用 viewRound+1 当索引 —— 那会把本周要踢的社区盾当成下周，
     而联赛第 1 轮反倒被跳过。 */
  const shieldWk=shieldPending(G);
  const nextRound=shieldWk?viewRound:(viewRound+1);   /* 下一轮的 0-based 索引 */
  if(nextRound>=fixtures.length){
    el.innerHTML='<div class="fxnw-done">下周已是赛季最后一轮之后，暂无赛程。</div>';
    return;
  }
  const fx=fixtures[nextRound];
  const d=fixtureDifficulty({opp:fx.opp,home:fx.home,oppIdx:fx.oppIdx});
  const parts=[`<div class="fxnw-row">
    <span class="fxnw-tag lg">联赛</span>
    <span class="fxnw-opp">第 ${nextRound+1} 轮 · ${fx.home?'主':'客'} ${fx.opp}</span>
    <span class="fxnw-diff" style="color:${d.color}">${d.label}</span>
  </div>`];
  /* 下一周（week=nextRound+1）有哪些杯赛轮次。
     1203.9：若抽签动画已播（doWeek 里抽过），直接显示对阵；
     未抽则写「待定对手」—— 抽签在玩家进入那一周时才发生。 */
  const cupsNext=cupRoundsAtWeek(shieldWk?(viewRound+1):(nextRound+1),G);
  cupsNext.forEach(c=>{
    const dr=(c.st.drawnRound&&c.st.drawnRound.rIdx===c.rIdx)?c.st.drawnRound:null;
    let oppTxt='待定对手';
    if(dr&&dr.myPair){
      oppTxt=dr.myPair.bye?'轮空晋级'
        :(dr.myPair.h.isPlayer?'主场 vs ':'客场 @ ')+(dr.myPair.h.isPlayer?dr.myPair.a:dr.myPair.h).name;
    }
    parts.push(`<div class="fxnw-row">
      <span class="fxnw-tag cup">${c.def.name}</span>
      <span class="fxnw-opp">${c.rd.name} · ${c.rd.week<=SHIELD_WEEK?'揭幕周周六':'周三'}</span>
      <span class="fxnw-diff">${oppTxt}</span>
    </div>`);
  });
  el.innerHTML=parts.join('');
}

/* 近 5 场小方块：从旧到新、从左往右排（引擎 push 到尾部，form 本身就是旧→新，
   所以顺序画即可，最右边是最近一场）。
   W 绿 / D 白 / L 红，与结果框的进球/失球语义一致（绿好红坏）。
   不足 5 场时右侧留空格 —— 赛季初 form 只有 1~4 个，不补的话
   小方块会随轮次变宽变窄，面板看起来在跳。
   时间方向：第 1 场在最左，之后往右长满；满 5 场后每场左移一格（v1202.9.2）。 */
function formDotsHtml(team){
  const f=(team&&Array.isArray(team.form))?team.form:[];
  let out='';
  for(let k=0;k<5;k++){
    /* v1202.9.2：左对齐。form 是 旧→新，第 k 格就画第 k 场：
       第 1 场落在最左边，之后逐场往右长；满 5 场后 shift() 顶掉最旧的一场，
       整条自然左移一格。旧版做了右对齐（`k-(5-f.length)`），
       首场反而贴在最右边、后续向左补，读起来是「从右往左长」，方向反了。 */
    const v=k<f.length?f[k]:null;
    out+=v? `<i class="${v==='W'?'w':v==='D'?'d':'l'}">${v}</i>`
           : '<i class="none">·</i>';
  }
  return out;
}

/* 用一句话点出近况，比 5 个点更快读懂。
   只统计"最近连续"的胜/负，因为球迷说的"状态"就是这样一句话：
   「三连胜」/「两连败」。中间夹平的（WDLW）不算连胜，归到"起伏"。 */
function formNote(team){
  const f=(team&&Array.isArray(team.form))?team.form:[];
  if(!f.length) return {txt:'还没有比赛',cls:''};
  let n=0, last=f[f.length-1];
  for(let i=f.length-1;i>=0;i--){ if(f[i]===last) n++; else break; }
  const w=f.filter(x=>x==='W').length, l=f.filter(x=>x==='L').length;
  if(last==='W'&&n>=2) return {txt:`${n} 连胜`,cls:'hot'};
  if(last==='L'&&n>=2) return {txt:`${n} 连败`,cls:'cold'};
  if(w>=4) return {txt:'近 5 场只丢 1 分以内'.replace('只丢 1 分以内','状态火热'),cls:'hot'};
  if(l>=4) return {txt:'近 5 场几近全败',cls:'cold'};
  return {txt:`近 5 场 ${w} 胜 ${l} 负`,cls:''};
}

/* 双方近况两列。对手在左、我方在右 —— 与积分榜「客队在前」的
   惯例一致，也与上面 #fx-next 的阅读顺序一致（先看对手）。 */
function renderFixtureDuel(fx){
  const el=$('#fx-duel');
  if(!el) return;
  const L=G.league;
  if(!L){
    el.innerHTML='<div class="fx-duel-empty">本赛季暂无联赛数据</div>';
    return;
  }
  const meTeam=L.teams.find(t=>t.idx===L.clubIdx)||null;
  const opTeam=fx?(L.teams.find(t=>t.idx===fx.oppIdx)||L.teams.find(t=>t.name===fx.opp)||null):null;

  const sideHtml=(team,tag,isMe)=>{
    if(!team){
      return `<div class="fx-side${isMe?' me':''}">
        <span class="fx-side-tag">${tag}</span>
        <div class="fx-side-name">—</div>
        <div class="fx-form">${formDotsHtml(null)}</div>
        <div class="fx-side-rank">名次 <b>—</b></div>
      </div>`;
    }
    const pos=leaguePos(L,team.idx);
    const note=formNote(team);
    return `<div class="fx-side${isMe?' me':''}">
      <span class="fx-side-tag">${tag}</span>
      <div class="fx-side-name">${crestHtml(L.tier,team.idx,team.name,20,team.crestKey)}<span class="cc-name">${team.name}</span></div>
      <div class="fx-form">${formDotsHtml(team)}</div>
      <div class="fx-side-rank">第 <b>${pos}</b> 名<span class="fx-side-of">/ ${L.teams.length} 队</span></div>
      <div class="fx-side-note ${note.cls}">${note.txt}</div>
    </div>`;
  };

  /* v1201.14：玩家原话「赛程里面"我的队"太生硬了，直接叫"我"就可以了」。
     这里确实该是「我」—— 整个界面的叙述人称都是第二人称（你/你的队），
     「我的队」是第一人称的书面说法，摆在一块讲「你这场踢谁」的卡片里，
     读起来像在替玩家念球队名册。玩家自己就是「我」。 */
  el.innerHTML = sideHtml(opTeam,'对手',false) + sideHtml(meTeam,'我',true);
}
/* 数据面板（1203.1：顶部总数据 + 每赛事独立统计入口） */
let dataCompFocus='total';
function renderDataPanel(){
  if(!G) return;
  const s=G.seasonStats;
  $('#v-seasonapps').textContent=s.apps;
  $('#v-seasongoals').textContent=s.goals;
  $('#v-seasonassists').textContent=s.assists;
  $('#v-seasonmotm').textContent=s.motm||0;
  const avg=s.ratings.length?Math.round(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length*10)/10:0;
  $('#v-seasonrating').textContent=avg?avg.toFixed(1):'—';

  /* ---- 分赛事统计入口（1203.1） ----
     玩家原话：「最上面是总数据，下面每个赛事独立数据统计按钮入口」。
     总览 / 联赛 / 足总杯 / 联赛杯 / 社区盾 —— 点击切换下方详情。 */
  const btnBox=$('#data-comp-btns');
  if(btnBox){
    const comps=[{id:'total',name:'总览'}];
    comps.push({id:'league',name:'联赛'});
    CUP_ORDER.forEach(id=>{
      const st=G.cups?G.cups[id]:null;
      /* 只列真正参赛的杯赛（无资格的不占版面） */
      if(st&&st.involved) comps.push({id,name:CUP_DEFS[id].name});
    });
    btnBox.innerHTML=comps.map(c=>
      `<button class="dcb-btn${dataCompFocus===c.id?' active':''}" data-comp="${c.id}">${c.name}</button>`).join('');
    btnBox.onclick=e=>{
      const b=e.target.closest('.dcb-btn'); if(!b) return;
      dataCompFocus=b.dataset.comp;
      renderDataPanel();
    };
  }
  renderDataCompDetail();

  /* 1205.0b：本赛季实时评选（射手王 / 助攻王）。
     零 RNG，每次渲染重算 —— 玩家想知道「我现在算第几号人物」。
     文案写「暂列」：赛季没踢完，这不是最终结果。 */
  const lv=$('#data-awards');
  if(lv) lv.innerHTML=liveAwardHtml(G);
  /* 生涯累计荣誉（与生涯页同口径） */
  const dh=$('#data-honors');
  if(dh) dh.innerHTML=honorWallHtml(G);

  const log=$('#season-log');
  if(!log) return;
  const arr=(G.matchLog||[]).slice().reverse().slice(0,5);
  if(!arr.length){ log.innerHTML='<p class="muted">本赛季还没有比赛记录。</p>'; return; }
  const tbl=document.createElement('table');
  tbl.className='season-table';
  tbl.innerHTML='<tr><th>轮</th><th>对手</th><th>比分</th><th>分钟</th><th>球/助</th><th>评分</th></tr>';
  arr.forEach(h=>{
    const tr=document.createElement('tr');
    const rating=h.played===false?`${Number(h.rating).toFixed(1)}<small> ${h.injured?'伤缺':'未登场'}</small>`:`${Number(h.rating).toFixed(1)}`;
    tr.innerHTML=`<td>${h.round}</td><td>${h.home?'主':'客'} ${h.opp}</td>
      <td>${h.score[0]}-${h.score[1]}</td><td>${h.minutes||0}</td>
      <td>${h.goals}/${h.assists}</td><td>${rating}</td>`;
    tbl.appendChild(tr);
  });
  log.innerHTML='';
  log.appendChild(tbl);
}
/* 分赛事详情：选中赛事的出场/进球/助攻/评分 + 该赛事最近比赛。
   联赛读 lgApps/lgGoals/...（recordMatch 里按 m.cupId 区分），
   杯赛读 cupByComp[id]（settleCupMatch 里逐项累计）。 */
function renderDataCompDetail(){
  const el=$('#data-comp-detail');
  if(!el||!G) return;
  const S=G.seasonStats||{};
  let apps=0,goals=0,assists=0,minutes=0,ratings=[],motm=0,name='总览',rows=[];
  if(dataCompFocus==='total'){
    apps=S.apps||0; goals=S.goals||0; assists=S.assists||0;
    minutes=S.minutes||0; ratings=S.ratings||[]; motm=S.motm||0;
    rows=(G.matchLog||[]).slice().reverse().slice(0,5).map(h=>({
      tag:'联赛',round:h.round,opp:h.opp,home:h.home,score:h.score,
      minutes:h.minutes,goals:h.goals,assists:h.assists,rating:h.rating,played:h.played,injured:h.injured}));
  }else if(dataCompFocus==='league'){
    name='联赛';
    apps=S.lgApps||0; goals=S.lgGoals||0; assists=S.lgAssists||0;
    minutes=S.lgMinutes||0; ratings=S.lgRatings||[]; motm=S.lgMotm||0;
    rows=(G.matchLog||[]).slice().reverse().slice(0,5).map(h=>({
      tag:'联赛',round:h.round,opp:h.opp,home:h.home,score:h.score,
      minutes:h.minutes,goals:h.goals,assists:h.assists,rating:h.rating,played:h.played,injured:h.injured}));
  }else{
    const def=CUP_DEFS[dataCompFocus];
    name=def?def.name:dataCompFocus;
    const cb=(S.cupByComp&&S.cupByComp[dataCompFocus])||{apps:0,goals:0,assists:0,minutes:0,ratings:[],motm:0};
    apps=cb.apps||0; goals=cb.goals||0; assists=cb.assists||0;
    minutes=cb.minutes||0; ratings=cb.ratings||[]; motm=cb.motm||0;
    rows=(G.cupLog||[]).filter(r=>r.cup===dataCompFocus).slice().reverse().slice(0,5).map(r=>({
      tag:r.round,round:null,opp:r.opp,home:r.home,score:r.score,
      minutes:r.minutes,goals:r.goals,assists:r.assists,rating:r.rating,played:r.played,injured:r.injured}));
  }
  const avg=ratings.length?(ratings.reduce((a,b)=>a+b,0)/ratings.length):0;
  const avgMin=apps?Math.round(minutes/apps):0;
  const statHtml=`<div class="dcd-stats">
    <div class="dcd-card"><b>${apps}</b><span>出场</span></div>
    <div class="dcd-card"><b>${goals}</b><span>进球</span></div>
    <div class="dcd-card"><b>${assists}</b><span>助攻</span></div>
    <div class="dcd-card"><b>${avg?avg.toFixed(1):'—'}</b><span>场均评分</span></div>
    <div class="dcd-card"><b>${avgMin}</b><span>场均分钟</span></div>
    <div class="dcd-card"><b>${motm}</b><span>全场最佳</span></div>
  </div>`;
  let logHtml;
  if(!rows.length){
    logHtml=`<p class="muted">${name}还没有比赛记录。</p>`;
  }else{
    logHtml='<table class="season-table"><tr><th>赛事</th><th>对手</th><th>比分</th><th>分钟</th><th>球/助</th><th>评分</th></tr>'+
      rows.map(r=>{
        const rating=r.played===false?`${Number(r.rating||0).toFixed(1)}<small> ${r.injured?'伤缺':'未登场'}</small>`:`${Number(r.rating||0).toFixed(1)}`;
        const sc=r.score?`${r.score[0]}-${r.score[1]}`:'—';
        return `<tr><td>${r.tag}</td><td>${r.home?'主':'客'} ${r.opp||'—'}</td>
          <td>${sc}</td><td>${r.minutes||0}</td><td>${r.goals}/${r.assists}</td><td>${rating}</td></tr>`;
      }).join('')+'</table>';
  }
  el.innerHTML=`<div class="dcd-title">${name} · 本赛季</div>${statHtml}${logHtml}`;
}

/* ---------- 训练面板：方向 × 性质 × 子项 × 天数 ---------- */
function renderTrainUI(){
  if(!G) return;
  const lineBox=$('#train-lines'); if(!lineBox) return;
  const avail=TRAIN_LINES.filter(l=>lineAttrs(l.id).length>0);
  if(!avail.some(l=>l.id===trainLine)) trainLine=avail[0].id;

  lineBox.innerHTML=avail.map(l=>{
    /* 1203.5：训练适应度已移除（衰减惩罚补短板），不再显示适应度标签 */
    return `
    <button class="cat-btn${l.id===trainLine?' active':''}" data-line="${l.id}">
      <span class="cat-name">${l.name}</span>
      <span class="cat-sub">${lineAttrs(l.id).map(k=>ATTR_LABEL[k]).join('·')}</span>
    </button>`;
  }).join('');

  /* 1203.5：只剩均衡 / 专项，两者体能消耗相同、总收益相同，
     区别只在分布（4 项均分 vs 2 项高权重）。副标题直接说清取舍。 */
  const natBox=$('#train-natures');
  natBox.innerHTML=TRAIN_NATURES.map(n=>`
    <button class="cat-btn${n.id===trainNature?' active':''}" data-nature="${n.id}">
      <span class="cat-name">${n.name}</span>
      <span class="cat-sub">${n.id==='basic'?'4 项均分':n.picks+' 项重点'}</span>
    </button>`).join('');

  const module=currentModule();
  const need=Math.min(module.picks,lineAttrs(module.line).length);
  normalizePicks();

  /* 专项：手动选 2 项；均衡则整条线全练，不需要选 */
  const pickBox=$('#train-picks');
  if(need<lineAttrs(module.line).length){
    pickBox.innerHTML=`<div class="pick-label">选择 ${need} 项</div>`+
      lineAttrs(module.line).map(k=>`
        <button class="pick-btn${trainPicks.indexOf(k)>=0?' on':''}" data-attr="${k}">${ATTR_LABEL[k]}</button>`).join('');
    pickBox.style.display='';
  }else{
    pickBox.innerHTML='';
    pickBox.style.display='none';
  }

  /* 天数：普通周 1~5；双赛周自动缩到 1~3（1203.9）。
     恢复日固定排在杯赛之后（周五），日历上明明白白。
     面板下方给出本周逐日日历，让玩家看清训练/杯赛/联赛/恢复的排布。 */
  const dayRow=$('#day-row');
  const dayCap=currentTrainCap(G);
  if(trainDays>dayCap) trainDays=dayCap;
  dayRow.innerHTML=Array.from({length:dayCap-TRAIN_DAYS_MIN+1},(_,i)=>{
    const d=TRAIN_DAYS_MIN+i;
    return `<button class="int-btn${d===trainDays?' active':''}" data-days="${d}">${d}</button>`;
  }).join('');
  const capNote=$('#train-cap-note');
  const dbl=isDoubleWeekNow(G);
  /* 1203.11：揭幕周（社区盾）—— 只有一场比赛、排在周六，训练照常 5 天。
     不写「一周双赛」（那会把上限说成 3 天），单独给一句揭幕周说明。 */
  const shieldWk=shieldPending(G);
  if(capNote){
    if(shieldWk){
      const cw=cupWeekSummary(G);
      capNote.style.display='';
      capNote.innerHTML=`<b>揭幕周</b> · 周六先踢${cw?cw.cupName:'社区盾'}，联赛下周才开打。本周只有这一场，训练照常最多 <b>${TRAIN_DAYS_MAX} 天</b>（周一~周五），赛后周日休整。`;
    }else if(dbl){
      const cw=cupWeekSummary(G);
      capNote.style.display='';
      capNote.innerHTML=`<b>一周双赛</b> · 本周还有${cw?cw.cupName+' '+cw.roundName:'杯赛'}。训练上限自动缩到 <b>${CUP_WEEK_TRAIN_CAP} 天</b>，排在周一/周二/周五 —— 周三踢杯赛，周四（杯赛后一天）固定恢复，周六再踢联赛，周日休整。`;
    }else{
      capNote.style.display='none';
      capNote.innerHTML='';
    }
  }
  /* 本周逐日日历（训练面板内嵌）：双赛周显示杯赛日/联赛日/恢复日 */
  const calBox=$('#train-week-cal');
  if(calBox){
    const cal=weekCalendar(G,trainDays);
    calBox.innerHTML=cal.map(d=>
      `<div class="twc-day ${d.kind}"><span class="twc-l">${d.label}</span><span class="twc-k">${d.note}</span></div>`).join('');
    calBox.style.display='';
  }

  const peek=weekFitnessPreview(module,trainDays,{stopAt:(dbl||shieldWk)?'cup':'league'});
  const targets=moduleAttrs(module,G,trainPicks);
  const plusStr='+'.repeat(module.plus);
  const attrTxt=targets.map(k=>ATTR_LABEL[k]+plusStr).join('  ');
  /* 1203.5：适应度已移除，改为说明「两种性质消耗相同、只是分布不同」，
     让玩家知道这是宽 vs 尖的取舍，而不是找哪个更划算。 */
  const distTxt=`<div class="tp-adapt">${module.nature==='basic'
    ?'四项均分 · 打基础补短板（与专项同样耗体能）'
    :'两项重点 · 磨尖刀练绝活（与均衡同样耗体能）'}</div>`;
  const youthTxt=(module.nature==='basic'&&G.age<=TRAIN_YOUTH_BASIC_AGE)
    ?`<div class="tp-adapt good">年轻就是本钱 · 这个阶段打基础，长得比谁都快</div>`:'';
  /* 1205.4 M2：低体能训练折扣披露（可解释性）。周均训练日开场体能
     <60% 时经验打折，面板必须提前告诉玩家「这周练了会亏」，
     否则权衡是黑箱。与 doTraining 结算 msg 同口径（trainFitMul）。
     满血/高体能周不渲染（不制造噪音）。 */
  const fitMul=trainFitMul(peek,G);
  const fitDiscTxt=fitMul<1
    ?`<div class="tp-fitdisc">体能不足 · 本周训练收益 ×${fitMul.toFixed(2)}（周均体能低于 ${FIT_TRAIN_FRESH_PCT}%，休息几天再练更划算）</div>`:'';
  /* v1138：回退成百分比数值，配色沿用「<50 红 / <70 橙 / 其余绿」 */
  $('#train-preview').innerHTML=
    `<div class="tp-focus" data-line="${module.line}">${attrTxt}</div>
     ${distTxt}${youthTxt}${fitDiscTxt}
     <div class="tp-fit"><span class="tp-label">预计体能</span><b style="color:${fitNumColor(peek.afterPct)}">${peek.afterPct}%</b></div>`;

  const over=viewRound>=fixtures.length;
  const confirmed=!!G.trainPlan && G.planRound===viewRound;
  const btn=$('#btn-train');
  btn.disabled=over||G.retired;
  btn.textContent=G.retired?'已退役':over?'本赛季已结束':(confirmed?'更新训练安排':'确认训练安排');
  $('#train-week').textContent=shieldWk
    ?`揭幕周 · 社区盾赛前 · ${confirmed?'已确认，可修改':'确认后点底部「继续」开练'}`
    :`第 ${Math.min(viewRound+1,fixtures.length||1)} 轮赛前 · ${confirmed?'已确认，可修改':'确认后点底部「继续」开练'}`;
}

/* ---------- 个人影响（三维：进攻/策应/防守） ---------- */
function impactTotal(){ return (G&&G.seasonStats&&G.seasonStats.impact)||0; }

function renderImpactPanel(){
  const S=G.seasonStats||{};
  const v=impactTotal(), atk=S.impactAtk||0, org=S.impactOrg||0, def=S.impactDef||0;
  $('#ih-num').textContent=(v>0?'+':'')+v.toFixed(1);
  $('#ih-num').className='ih-num '+(v>0.5?'up':v<-0.5?'down':'flat');
  $('#id-atk').textContent=(atk>0?'+':'')+atk.toFixed(1);
  $('#id-org').textContent=(org>0?'+':'')+org.toFixed(1);
  $('#id-def').textContent=(def>0?'+':'')+def.toFixed(1);
  /* 特点画像：三个维度里最强的一项 */
  const max=Math.max(atk,org,def,0.001);
  let shape='均衡型';
  if(atk>=max*0.85 && atk>=org && atk>=def) shape='进攻尖刀';
  else if(org>=max*0.85 && org>=atk && org>=def) shape='组织枢纽';
  else if(def>=max*0.85 && def>=atk && def>=org) shape='防守铁闸';
  const note = v>8?`球队的分数里有一大块是你挣来的——${shape}。`
    : v>3?`稳定的输出，${shape}的样子已经出来了。`
    : v>1?'帮得上忙，但还谈不上左右比赛。'
    : v>-2?'贡献和失误大致相抵，存在感不强。'
    : '失误吃掉了贡献，尤其是防守端丢的那几个球。';
  $('#impact-note').textContent=note;

  const arr=(G.matchLog||[]).slice().reverse().slice(0,5);
  $('#impact-log').innerHTML=arr.length?arr.map(h=>{
    const imp=typeof h.impact==='number'?h.impact:(h.played===false?null:0);
    if(imp===null) return `<div class="il-row"><span>第 ${h.round} 轮 · ${h.opp}</span><b class="muted">${h.injured?'伤缺':'未登场'} · 无法评估</b></div>`;
    const cls=imp>0.15?'up':imp<-0.15?'down':'flat';
    return `<div class="il-row"><span>第 ${h.round} 轮 · ${h.home?'主':'客'} ${h.opp}</span>
      <b class="${cls}">${imp>0?'+':''}${imp.toFixed(1)}</b></div>`;
  }).join(''):'<div class="muted">本赛季还没有比赛记录</div>';
}

/* ---------- 积分榜 ---------- */
function leagueTableHtml(limit){
  if(!G||!G.league) return '<div class="muted">本赛季暂无联赛数据</div>';
  const L=G.league;
  const rows=leagueSort(L.teams).map((t,i)=>({t,pos:i+1}));
  const my=rows.find(r=>r.t.idx===L.clubIdx);
  let show=rows;
  if(limit){
    const top=rows.slice(0,limit);
    show=(my&&my.pos>limit)?top.concat([{sep:true}],my?[my]:[]):top;
  }
  return `<div class="lg-table-wrap"><table class="lg-table">
    <thead><tr><th>#</th><th class="lg-club">球队</th><th>场</th><th>胜</th><th>平</th><th>负</th><th>净</th><th>分</th></tr></thead>
    <tbody>${show.map(r=>{
      if(r.sep) return '<tr class="lg-sep"><td colspan="8">⋯</td></tr>';
      const t=r.t, gd=t.gf-t.ga;
      const zone=r.pos<=3?'up':(r.pos>=18?'down':'play');
      return `<tr class="lg-row ${zone}${t.idx===L.clubIdx?' me':''}">
        <td class="lg-pos">${r.pos}</td><td class="lg-club"><span class="crest-cell">${crestHtml(L.tier,t.idx,t.name,16,t.crestKey)}<span class="cc-name">${t.name}</span></span></td>
        <td>${t.pl}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td>
        <td>${gd>0?'+':''}${gd}</td><td class="lg-pts">${t.pts}</td></tr>`;
    }).join('')}</tbody></table></div>`;
}

function renderLeaguePanel(){
  if(!G||!G.league) return;
  const L=G.league;
  $('#lg-title').textContent=`${tierName(G.clubTier)} · 积分榜`;
  $('#lg-table').innerHTML=leagueTableHtml(0);
  const rd=L.schedule[L.round-1]||[];
  const out=rd.slice(0,6).map(m=>{
    const h=L.teams[m.h], a=L.teams[m.a];
    const me=(m.h===L.clubIdx||m.a===L.clubIdx);
    return `<div class="lg-result${me?' me':''}"><span>${crestHtml(L.tier,h.idx,h.name,15,h.crestKey)}<span class="cc-name">${h.name}</span></span><b>${m.gh!=null?m.gh:'-'} : ${m.ga!=null?m.ga:'-'}</b><span>${crestHtml(L.tier,a.idx,a.name,15,a.crestKey)}<span class="cc-name">${a.name}</span></span></div>`;
  });
  $('#lg-results').innerHTML=out.length?out.join(''):'<div class="muted">还没有比赛</div>';
}

/* ---------- 月度成长报告 ---------- */
let reportTimer=null;
/* 1205.13 M4：训练量的周口径披露（成长报告 hero 下方）
   ------------------------------------------------------------
   病因（复核后大幅更正原报告）：报告说「均值 3.95 天/周，边界场景才低」。
   实测真实入口（normalizeSimPlan 强制 fit:'focus'，1203.21 用户定案）：
     天才 2.77 天/周（38 周里 12.8 周只练 1 天）
     弃子 1.17 天/周（35.0 周）
     中流 1.11 天/周（37.0 周）
   —— 不是边界场景，是**常态**。而 hero 只给一个总天数，玩家看不出
   「模拟一季只涨 8 CA」是体能把训练量吃掉了。
   载体本来就有（seasonLog.days → buildSeasonReport → #rp-days），
   缺的只是周均口径。这里纯展示，不改任何反解逻辑。
   低量周阈值取 ≤1 天（TRAIN_DAYS_MIN），与引擎计数同源。 */
function renderTrainLoad(rep){
  const box=$('#rp-load');
  if(!box) return;
  const weeks=(rep&&rep.weeks)||0;
  if(!rep||weeks<=0){ box.style.display='none'; box.innerHTML=''; return; }
  box.style.display='';
  const per=(rep.days||0)/weeks;
  const low=rep.lowWeeks||0;
  const lowPct=Math.round(low/weeks*100);
  /* 周均 <2 天视为「训练量被体能压住」，用琥珀警示色 */
  const tight=per<2;
  let html=`<span class="tr-load-chip${tight?' warn':''}">周均 ${per.toFixed(1)} 天/周</span>`
    +`<span class="tr-load-chip">${weeks} 周</span>`;
  if(low>0) html+=`<span class="tr-load-chip${lowPct>=50?' warn':''}">其中 ${low} 周只练 1 天</span>`;
  html+=`<span class="tr-load-note">${tight
    ?'训练量被体能压住了：模拟为保证每场满血开场，会按体能反解训练天数。想多练就回到手动模式自己卡体能。'
    :'训练量正常。模拟按体能反解训练天数，保证每场满血开场。'}</span>`;
  box.innerHTML=html;
}
function showMonthReport(rep){
  if(!rep) return;
  $('#rp-title').textContent=rep.seasonTail
    ? `第 ${rep.season||G.season} 赛季 · 成长报告`
    : `第 ${rep.idx} 个月 · 成长报告`;
  $('#rp-days').textContent='0';
  renderTrainLoad(rep);
  $('#rp-match').innerHTML= rep.apps
    ? `${rep.apps} 场比赛 · ${rep.goals} 球 ${rep.assists} 助攻 · 场均 ${rep.avg.toFixed(1)}`
    : '本月没有出场';
  const grid=$('#rp-growth');
  /* 成长来源：本月训练 / 比赛各占多少。
     v1201.3：口径从「涨了几级」改成「投入经验量」。
     旧口径下比赛几乎永远涨不出整级（一场约 1 点经验、一级要 40~90 点），
     于是哪怕每场踢满 75 分钟，来源条也显示 100% 训练 —— 与事实相反。

     v1201.5：不再显示具体经验数值。
     玩家要的是「我这段是靠练还是靠踢」这个比例，不是账本。
     段旁挂着「训练 381 / 比赛 96」这种数字，既不指导决策，
     还会让人去算「为什么 381 才涨 2 级」——那是引擎内部单位，不该出现在界面。
     现在只留百分比和一个总量。 */
  const srcBox=$('#rp-src');
  if(srcBox){
    if(rep.xpTotal>0){
      srcBox.style.display='';
      /* 头部不能挂「+N 级」——
         经验够投入不代表这个月攒够了一级（一场约投 1 点、一级要 40~90 点），
         于是「本月 +0 级」会跟下面有条有色的百分比进度条直接打架：
         条明明在动，字却说没长。
         改成报告「涨了几个属性项」，它和下方「属性成长」列表严格同源，
         永远不会自相矛盾；一项都没涨才写「积累中」。
         两处都不出现属性数值与经验数值，玩家只看比例和有无。 */
      $('#rp-src-total').textContent=rep.up>0?`${rep.up} 项提升`:'积累中';
      const tSeg=$('#rp-src-train'), mSeg=$('#rp-src-match');
      tSeg.style.flex=`${Math.max(rep.trainPct,0)} 1 0`;
      mSeg.style.flex=`${Math.max(rep.matchPct,0)} 1 0`;
      tSeg.querySelector('b').textContent=rep.trainPct+'%';
      mSeg.querySelector('b').textContent=rep.matchPct+'%';
      /* 段内只留「训练 / 比赛」两个词，不写数值。
         占比过小时把词也藏掉，否则会挤成竖排。 */
      tSeg.querySelector('span').textContent='训练';
      mSeg.querySelector('span').textContent='比赛';
      tSeg.querySelector('span').style.display=rep.trainPct>=16?'':'none';
      mSeg.querySelector('span').style.display=rep.matchPct>=16?'':'none';
    }else{
      srcBox.style.display='none';
    }
  }
  const up=rep.growth.filter(g=>g.d>0);
  if(up.length){
    grid.innerHTML=up.map((g,i)=>`
      <div class="rg-item" style="animation-delay:${0.12+i*0.06}s">
        <span class="rg-name">${ATTR_LABEL[g.k]}</span>
        <span class="rg-val">${g.from} <i>→</i> <b>${g.to}</b></span>
        <span class="rg-up">+${g.d}</span>
      </div>`).join('');
    $('#rp-empty').style.display='none';
  }else{
    grid.innerHTML='';
    $('#rp-empty').style.display='';
  }
  $('#ov-report').classList.add('show');
  /* 训练天数做一段数字滚动，作为小动画 */
  const target=rep.days||0;
  clearInterval(reportTimer);
  let cur=0;
  reportTimer=setInterval(()=>{
    cur=Math.min(target,cur+Math.max(1,Math.ceil(target/12)));
    $('#rp-days').textContent=cur;
    if(cur>=target) clearInterval(reportTimer);
  },45);
}
function closeMonthReport(){
  clearInterval(reportTimer);
  $('#ov-report').classList.remove('show');
}
function maybeShowReport(){
  /* 1205.0c：队医报告优先于月报 —— 受伤是大事，先让玩家知道要缺几周，
     月报随后再弹（pendingReport 不丢，下次 maybeShowReport 会取到）。
     1205.1 P3：管理层约谈排在伤病之后、月报之前 —— 都是「大事优先」，
     伤病影响接下来几周怎么安排，比董事会的要求更急。 */
  if(maybeShowInjury()) return true;
  if(maybeShowBoard()) return true;
  const rep=takePendingReport();
  if(rep){ showMonthReport(rep); return true; }
  return false;
}

/* ---------- 教练沟通面板（1202.7 已移除） ----------
   周期谈判层删除：定位纯表现驱动（engine.checkRoleChange），
   变动时弹「主教练谈话」（showRoleTalk）。coach-layer DOM 与
   renderCoachUI/ensureCoach/bindCoachUI 一并删除。 */
let offseasonPending=false;   /* 赛季结算 → 休赛期 → 进入新赛季 期间为 true */

/* ---------- 属性页：综合评价用星级，具体属性用 FM 的 1~20 ---------- */
function renderData(){
  const ca=calcCA(G);
  const caev=$('#data-ca');
  if(caev){
    caev.innerHTML=starsText(caStars(ca));
  }
  $('#data-pot').textContent=starsText(caStars(G.potential));
  /* 体能：v1138 按玩家要求回退成百分比数值。
     仍然只占一格（保留 v1135「去掉重复的体能评级格」这个决定）——
     数值 + 三色提示（<50 红 / <70 橙 / 其余绿）已经能同时回答
     「还剩多少」和「够不够用」，不需要再挂一个「够用/偏紧」的词。 */
  const fitEl=$('#data-fit');
  if(fitEl){
    const nowPct=fitPctOf(G);
    fitEl.textContent=nowPct+'%';
    fitEl.className='';
    fitEl.style.color=fitNumColor(nowPct);
    fitEl.title=`体能 ${nowPct}%（低于 ${FIT_LOW_SUB_PCT}% 的「疲惫」档会被换下）`;
  }
  /* 场上角色：开档选定的角色（进攻红 / 策应黄 / 防守蓝） */
  const edgeEl=$('#data-edge');
  if(edgeEl){
    const r=roleInfoOf(G);
    edgeEl.textContent=r.name;
    edgeEl.style.color=r.color;
  }
  const roleEl=$('#data-role');
  if(roleEl){
    const plan=appearancePlan(G);
    roleEl.textContent=plan.role;
  }
  renderStatusPanel();

  const box=$('#attr-groups'); if(!box) return;
  const groups=ATTR_GROUPS_BY_POS[G.position]||ATTR_GROUPS_BY_POS['中场'];
  /* 两级高亮：关键（前二，绿）/ 优势（三~五，黄） */
  const _ka=keyAttrsOf(G);
  const keyAttrs=_ka.key, strongAttrs=_ka.strong;
  /* v1136：分组标题不再挂「吃重 %」「效率 %」两种百分比标记。
     玩家反馈这两枚标签把属性页变成了报表 —— 打开属性就想看「我现在多强」，
     不是想算「这条线在我角色里占几成 CA 权重」。
     仍然保留 trainLineEff 的判定，只用来决定 dom-line（吃饭线的配色高亮），
     不对外显示任何数字。 */
  box.innerHTML=groups.map(g=>{
    const avg=g.keys.reduce((a,k)=>a+(G.attr[k]||0),0)/Math.max(1,g.keys.length);
    const ln=g.line||'tech';
    const eff=trainLineEff(G,ln);
  /* v1202.4：三条线的孔洞外圈光统一给满 —— 旧版只有「吃饭线」
     （dom-line，效率 ≥0.97）才加外晕，前锋的技术/精神有、身体没有，
     玩家读成「身体缺了一圈」。现在外晕是三线共有的基础样式，
     dom-line 只保留「环加粗到 3px」这一处差异。 */
  const dom=eff>=0.97?' dom-line':'';
    /* v1136：玩家要求去掉「吃重 N%」「效率 N%」两个标记。
       这两枚标签把「你该练哪条线」直接算成百分比摊在脸上，
       属性页变成了报表，反而盖过了属性数字本身。
       dom-line 保留 —— 它是配色（边框染色 + 标题加重），
       不显示任何数字，只是让吃饭线看起来更「亮」一点。 */
    return `
    <div class="attr-group line-${ln}${dom}" data-line="${ln}">
      <h4><i class="lg-dot"></i>${g.name}
        <span class="lg-avg">${ATTR_KEYS_CN(g.keys)}</span></h4>
      <div class="attr-list">${g.keys.map(k=>`
        <div class="attr-line">
          <span class="attr-label${keyAttrs.indexOf(k)>=0?' key-attr-label':strongAttrs.indexOf(k)>=0?' strong-attr-label':''}">${ATTR_LABEL[k]}</span>
          <b class="attr-num ${attrClass(G.attr[k])}${keyAttrs.indexOf(k)>=0?' key-attr-num':strongAttrs.indexOf(k)>=0?' strong-attr-num':''}">${G.attr[k]}</b>
        </div>`).join('')}
      </div>
    </div>`;}).join('');
}
/* 场上角色信息：名字 + 职能配色（进攻红 / 策应黄 / 防守蓝） */
function roleInfoOf(g){
  const def={name:'—', color:'var(--muted)'};
  if(!g||!g.fieldRoleId) return def;
  const role=(ROLES_BY_POS[g.position]||[]).find(r=>r.id===g.fieldRoleId);
  if(!role) return def;
  /* 按角色的比赛戏份归类：偏进攻 → 红，偏组织/衔接 → 黄，偏防守 → 蓝
     1203.17：伪九号/边前腰已删除。拖后中锋（球助双修）与边锋（主助次球）
     融合后组织戏份过半，归策应黄更贴合新定位。 */
  const atkRoles=['poacher','insidef','wingback','AM'];
  const orgRoles=['target','winger','box2box'];
  const defRoles=['DM','fullback','stopper','ballplaying'];
  const color=atkRoles.indexOf(role.id)>=0?'var(--comic-red-d)'
    :orgRoles.indexOf(role.id)>=0?'#b8860b'
    :defRoles.indexOf(role.id)>=0?'var(--cyan-d)':'var(--muted)';
  return {name:role.name, color};
}

/* 该线平均等级，四舍五入到 .1，用于分组标题右侧 */
function ATTR_KEYS_CN(keys){
  if(!G) return '';
  const a=keys.reduce((s2,k)=>s2+(G.attr[k]||0),0)/Math.max(1,keys.length);
  return '均 '+(Math.round(a*10)/10);
}
/* 1~20 数值的 FM 色阶 */
/* 金额显示：全部按欧元口径
   身价用「万 / 亿」，周薪用「千欧 / 欧」 */
function fmtEur(euros){
  euros=Number(euros)||0;
  if(euros>=1e6) return '€'+(euros/1e6).toFixed(euros>=1e7?1:2)+'M';
  if(euros>=1e3) return '€'+Math.round(euros/1e3)+'k';
  return '€'+Math.round(euros);
}
/* 身价：内部单位是万欧 → 转成欧元再格式化 */
function moneyW(v){ return fmtEur((Number(v)||0)*10000); }
/* 周薪：内部单位是千欧 */
function moneyWk(v){ return fmtEur((Number(v)||0)*1000); }

function attrClass(v){
  if(v<=5) return 'lv-poor';
  if(v<=10) return 'lv-normal';
  if(v<=15) return 'lv-good';
  return 'lv-elite';
}

/* ---------- 现状面板：定位/预期时间/教练态度/球队预期/球迷态度 ---------- */
/* 观察期：本赛季前 5 轮不做判断 —— 教练与球迷同一把尺子。
   原因：球迷态度原来直接拿实时排名和档位基准比，首轮 0 分也照样开骂，
   开局一场没踢就「低于预期」；教练则是看近 5 场评分。
   现在两者共用同一个 5 场窗口，赛季初统一回「还在观察 / 还在观望」。 */
const STATUS_OBSERVE_GAMES=5;
function renderStatusPanel(){
  if(!G) return;
  const plan=appearancePlan(G);
  $('#st-role').textContent=plan.role;
  /* 1204.8c：升档进度可见 —— 玩家该知道「还差几场达标」，
     而不是对着均分 6.8 疑惑为什么还是替补。门槛按目标档位：
     升先发 6.5 / 升核心 7.0（ROLE_UP_MIN）。冷却期单独提示。 */
  const upEl=$('#st-up');
  if(upEl){
    const i=ROLE_ORDER.indexOf(G.roleId);
    if(i<0||i>=ROLE_ORDER.length-1){
      upEl.textContent='已是队内核心，保持状态';
    }else if((G.roleChangeCd||0)>0){
      upEl.textContent=`刚调整过定位，${G.roleChangeCd} 轮内不再变动`;
    }else{
      const to=ROLE_ORDER[i+1], min=ROLE_UP_MIN[to]||7.0;
      const log=Array.isArray(G.lowStreakLog)?G.lowStreakLog:[];
      let streak=0;
      for(let k=log.length-1;k>=0;k--){ if(log[k]>=min) streak++; else break; }
      const need=Math.max(0,ROLE_UP_STREAK-streak);
      upEl.textContent=need>0
        ?`升${ROLE_PLAN[to].name}：连续 ${ROLE_UP_STREAK} 场 ≥${min.toFixed(1)}，当前连续 ${streak} 场达标`
        :`已连续 ${streak} 场 ≥${min.toFixed(1)}，下一场结算升${ROLE_PLAN[to].name}`;
    }
  }
  /* 1205.0c：伤期预期上场 = 0（观战），康复后回到定位计划 */
  $('#st-expect').textContent=playerInjured(G)
    ?`0 分钟 · 伤缺 ${G.playerInjury.weeks} 周`
    :plan.expectMinutes+' 分钟';
  /* 近5场评分 */
  const recent=G.seasonStats.ratings.slice(-5);
  const recentAvg=recent.length?(recent.reduce((a,b)=>a+b,0)/recent.length):null;
  const rEl=$('#st-recent');
  rEl.textContent=recentAvg==null?'—':recentAvg.toFixed(1);
  rEl.style.color=recentAvg==null?'':recentAvg>=7?'var(--grass-d)':recentAvg<5.9?'var(--comic-red-d)':'var(--pop-d)';
  /* 球队已踢场次（决定是否过了观察期）。没有联赛数据的旧档退回个人出场数。 */
  const meTeam=(G.league&&Array.isArray(G.league.teams))
    ? G.league.teams.find(t=>t.idx===G.league.clubIdx) : null;
  const teamPlayed=meTeam?(meTeam.pl||0):(G.seasonStats.apps||0);
  const observing=teamPlayed<STATUS_OBSERVE_GAMES;
  /* 教练态度：只留一句态度本身，不再复述定位 */
  let coach;
  if(recentAvg==null||observing) coach='还在观察你';
  else if(recentAvg>=7.5) coach='位置稳固';
  else if(recentAvg>=6.8) coach='信任持续';
  else if(recentAvg>=6.2) coach='需要更稳定';
  else if(recentAvg>=5.6) coach='竞争加剧';
  else coach='可能失去位置';
  /* 1205.1 P3：coachSystem 档把教练名字带上 —— 说话的人现在是实体。
     stable 档文案与 1204.x 完全一样（不多一个字）。 */
  if(narrativeCfg(G).coachSystem&&G.coach) coach=`${G.coach.name}：${coach}`;
  $('#st-coach').innerHTML=coach;
  /* 球队预期：只报名次，档位名在「球队目标」里已经有了 */
  const bandDef=TEAM_BANDS.find(b=>b.id===bandOf(G.clubTier,G.clubIdx))||TEAM_BANDS[2];
  const exEl=$('#st-team-expect');
  if(exEl) exEl.textContent=`第 ${bandDef.basePos} 名`;
  /* 1203.1：球迷态度已移除 —— 杯赛加入后，球队氛围由赛事成绩承载，
     不再单独维护一条「球迷满意度」读数（玩家要求删除）。 */
  /* 1205.0c：伤期教练态度 = 安心养伤（不拿近 5 场评分说事，
     那段时间你根本没上场；定位也不会因伤缺被降档） */
  if(playerInjured(G)) $('#st-coach').textContent='安心养伤，位置给你留着';
  renderInjuryBlock();
  renderCoachCard();
  renderCaptainBlock();
  renderBoardBlock();
  renderEuroBlock();
  renderOutputPreview();
  renderFormStreak();
  renderKeyConsequence();
}
/* ============================================================
   1205.15 B1 · 连续状态条（现状面板，与「近5场评分」并列）
   ------------------------------------------------------------
   玩家能区分「状态差」与「踢得差」：近 5 场评分低可能是对手强/
   战术不合，连续 form 低迷才是「你这个人最近没踢出来」。
   数据源 = matchLog 尾部的 form 字段（结算时留档，纯读）——
   不读 meTeam.pForm：那是下一场的惯性种子，不是「最近几场」的账。
   连续 >=3 场低迷（form<0.85）才显示（v14 门槛）；伤缺期不显示
   （那段时间你根本不上场）。老档 matchLog 无 form → 整块隐藏。
   文案铁律：只说「当场状态」，绝不出现「实力/能力下降」类措辞。
   ============================================================ */
function renderFormStreak(){
  const box=$('#st-form');
  if(!box||!G) return;
  const n=playerInjured(G)?0:formStreakOf(G);
  if(n<3){ box.style.display='none'; return; }
  box.style.display='';
  const head=$('#st-form-head');
  if(head) head.textContent=`连续 ${n} 场状态低迷`;
  const note=$('#st-form-note');
  if(note){
    note.textContent=n>=5
      ?'低迷已经持续一段时间了 —— 这是当场状态的连续波动，不是你的能力变了。保证体能、等它回来。'
      :'最近几场你的发挥打了折扣 —— 这是当场状态，不是你的能力。体能充足时状态更容易回来。';
  }
}
/* ============================================================
   1205.13 N1 · 产量预览渲染（现状面板）
   ------------------------------------------------------------
   纯读、零 RNG：全部数字来自引擎 outputPreview（与 simMatch 同源，
   见 engine.js 该函数注释）。UI 这里**不重算任何公式**，只做格式化。
   ------------------------------------------------------------
   披露口径（owner 裁决「每场预期 + 门控分解」）：
   · 主数字 = 典型一场个人预期进球 + 占球队期望的百分比；
   · **不报整季预测**：真实进球/预期 24 样本 sd 0.446、区间 [0.00,1.73]，
     单季方差远大于均值。脚注明确写「这是期望不是保证」；
   · 门控只列净效果偏离 1 超过 0.5% 的层 —— 8 个真实画像实测份额封顶
     全部不触顶、starGate 低星恒 0，列出来只会把玩家引向不起作用的层；
   · 一层都没拦时显式说「没有任何衰减」，这本身是重要信息。
   ============================================================ */
function renderOutputPreview(){
  const box=$('#st-output');
  if(!box||!G) return;
  const p=(typeof outputPreview==='function')?outputPreview(G):null;
  /* 伤缺期不显示：那段时间你根本不上场，报产量预期是误导 */
  if(!p||playerInjured(G)){ box.style.display='none'; return; }
  box.style.display='';
  const main=$('#st-out-main');
  if(main) main.textContent=`${p.expect.toFixed(2)} 球`;
  const sub=$('#st-out-sub');
  if(sub){
    sub.textContent=`占球队进球期望 ${(p.share*100).toFixed(0)}%（球队典型一场 ${p.teamXG.toFixed(2)} 球）· ${p.stars.toFixed(1)}★ / CA ${p.ca}`;
  }
  const gwrap=$('#st-out-gates');
  if(gwrap){
    /* 份额封顶只在**真的触顶**时才是拦你的那一层 */
    const list=p.gates.filter(x=>Math.abs(x.mul-1)>0.005).slice();
    if(p.capped) list.push(p.capGate);
    if(!list.length){
      gwrap.innerHTML='<div class="st-out-none">当前没有任何产量衰减：属性、级别、年龄都在正常区间</div>';
    }else{
      gwrap.innerHTML=list.map(x=>{
        const down=x.mul<1;
        const pct=Math.round((x.mul-1)*100);
        const txt=down?`${pct}%`:`+${pct}%`;
        /* label/why 全部是引擎内的固定文案常量（无用户输入），直接内插 */
        return `<div class="st-out-gate ${down?'down':'up'}">`
          +`<span class="g-txt"><span class="g-l">${x.label}</span>`
          +`<span class="g-why">${x.why}</span></span>`
          +`<span class="g-r">${txt}</span></div>`;
      }).join('');
    }
  }
  const note=$('#st-out-note');
  if(note){
    note.textContent='按本级联赛平均对手、主客各半估算，不含当场发挥波动。'
      +'这是期望不是保证 —— 实测单季实际进球在期望的 0~1.7 倍之间浮动，'
      +'所以这里不给「本季预计 N 球」。';
  }
}
/* ============================================================
   1205.1 P3 · 教练卡 / 队长袖标 / 管理层目标（现状面板三块）
   ------------------------------------------------------------
   全部只在 coachSystem 档（drama/brutal）显示，stable 整块隐藏 ——
   稳定档面板与 1204.x 完全一样。三块都是**纯读渲染，零 RNG**：
   教练名字/风格来自存档实体，绝不现抽（现抽会让每次开面板消耗随机流，
   那是本作明令禁止的「预览路径消耗 RNG」）。
   ============================================================ */
function renderCoachCard(){
  const box=$('#st-coach-card');
  if(!box||!G) return;
  const c=narrativeCfg(G).coachSystem?G.coach:null;
  box.style.display=c?'':'none';
  if(!c) return;
  const st=COACH_STYLE_BY_ID[c.style];
  const nm=$('#st-cc-name'); if(nm) nm.textContent=c.name||'主教练';
  const sy=$('#st-cc-style'); if(sy) sy.textContent=st?st.name:'—';
  const de=$('#st-cc-desc');
  if(de){
    /* 风格说明 + 对你这个位置的适配（让玩家知道该练哪条线） */
    const fit=coachFitMul(G);
    const fitTxt=fit>1.005?`他的打法适合你（个人产出 +${Math.round((fit-1)*100)}%）`
      :fit<0.995?`他的打法不太用得上你（个人产出 ${Math.round((fit-1)*100)}%）`
      :`他的打法对你中性`;
    de.textContent=(st?st.desc:'')+' '+fitTxt+'。';
  }
  const me=$('#st-cc-meta');
  if(me){
    const trust=coachTrustOf(G);
    const tTxt=trust>=75?'非常信任':trust>=60?'信任':trust>=45?'观望':'信任不足';
    me.textContent=`在队 ${c.tenure||1} 年 · 带你 ${c.seasons||0} 季 · 信任度 ${trust}（${tTxt}）`;
  }
}
function renderCaptainBlock(){
  const box=$('#st-captain');
  if(!box||!G) return;
  const on=isCaptain(G);
  box.style.display=on?'':'none';
  if(!on) return;
  const since=$('#st-cap-since');
  if(since) since.textContent=`第 ${G.captain.season} 季戴上`;
  const note=$('#st-cap-note');
  if(note) note.textContent=`话语权 +${CAPTAIN_VOICE_BONUS} · 队友为你多跑一步（球队期望 +2%）。袖标跟着核心定位走，掉出核心就交还。`;
}
function renderBoardBlock(){
  const box=$('#st-board');
  if(!box||!G) return;
  const goal=narrativeCfg(G).coachSystem?G.boardGoal:null;
  const listed=boardListed(G);
  /* 1205.18 C4a：传奇压力披露（rep>80 容差收紧，零 RNG 纯读）。
     没有半程目标/挂牌时也要让玩家看到「董事会对你的要求变了」——
     否则压力悄悄抬升、玩家只觉得「这季怎么更容易被约谈」。 */
  const legend=narrativeCfg(G).coachSystem&&G.boardLegend===true;
  box.style.display=(goal||listed||legend)?'':'none';
  if(!goal&&!listed&&!legend) return;
  const tg=$('#st-bd-target'), nt=$('#st-bd-note');
  if(goal){
    if(tg) tg.textContent=`赛季末进前 ${goal.target}`;
    if(nt) nt.textContent=`半程第 ${goal.from} 名，管理层要求后半程爬到第 ${goal.target} 名。达成有声望奖励；没达成会被放上转会名单。`;
  }else if(listed){
    if(tg) tg.textContent='已挂牌';
    if(nt) nt.textContent='上季没兑现承诺，母队愿意听报价 —— 这段时间接触下家更容易谈成。';
  }else{
    /* 传奇压力：只说「要求变了」，不报 expect 小数（与 st-team-expect
       的集团基准是两回事 —— 那是球队标尺，这是「因为你传奇」的加码） */
    if(tg) tg.textContent='传奇压力';
    if(nt) nt.textContent='你的声望已经让董事会不再容忍退步 —— 本季预期就是上季名次，没有容差。踢回去，或者被问责。';
  }
}
/* ============================================================
   1205.19 C1 · 欧洲冠军杯资格披露（现状面板，零 RNG 纯读）
   ------------------------------------------------------------
   与队长块 / 管理层目标块同范式：静态容器 + 两个子节点 textContent，
   零 innerHTML 清空、零 RNG、不读随机流。
   显示条件：本届**真的有签表**（cups.euro 非 null 且 involved）——
   即 cupEuroQualified 已通过。stable / 无资格 → 整块隐藏。
   文案说三件事：
     ① 席位从哪来（上季英超第几）；
     ② 现在走到哪（还在签表 / 止步哪轮 / 夺冠）；
     ③ 下一轮什么时候（第几周），或「本赛季这条战线已结束」。
   不承诺任何数值（声望回报在夺冠时才发生，写在这里就是假承诺）。
   ============================================================ */
function renderEuroBlock(){
  const box=$('#st-euro');
  if(!box||!G) return;
  const st=(G.cups&&G.cups.euro)?G.cups.euro:null;
  const on=!!(st&&st.involved);
  box.style.display=on?'':'none';
  if(!on) return;
  const def=CUP_DEFS.euro;
  const hist=(G.history&&G.history.length)?G.history[G.history.length-1]:null;
  const pos=(hist&&typeof hist.standing==='number')?hist.standing:0;
  const stateEl=$('#st-eu-state'), noteEl=$('#st-eu-note');
  let state,note;
  if(st.won){
    state='冠军';
    note=`上季英超第 ${pos} 名换来的席位，你们一路走到了最后 —— 奖杯已经进陈列室。`;
  }else if(!st.alive){
    state=st.eliminated||'已出局';
    note=`上季英超第 ${pos} 名换来的席位，止步${st.eliminated||'—'}。单场淘汰没有第二次机会，这条战线今年到此为止。`;
  }else{
    const rd=def.rounds[Math.max(st.roundIdx,st.myEntry)]||null;
    state=rd?rd.name:'进行中';
    note=rd
      ?`上季英超第 ${pos} 名换来的席位。下一轮${rd.name}在第 ${rd.week} 周周三，单场淘汰 —— 那一周是双赛周，训练上限 ${CUP_WEEK_TRAIN_CAP} 天。`
      :`上季英超第 ${pos} 名换来的席位。本赛季这条战线已经踢完。`;
  }
  if(stateEl) stateEl.textContent=state;
  if(noteEl) noteEl.textContent=note;
}
/* 管理层谈话层（半程约谈）。与队医报告同纪律：reported 打开即置 true，
   ESC/遮罩关掉也不会再弹第二次。 */
function showBoardTalk(talk,onDone){
  if(!talk){ if(onDone) onDone(); return; }
  const layer=$('#board-layer');
  if(!layer){ if(onDone) onDone(); return; }
  $('#bd-say').textContent=`半程过去，我们排在第 ${talk.from} 名。董事会当初给的目标是第 ${talk.expect} 名 —— 这个成绩，更衣室外面已经有人在问了。`;
  $('#bd-goal').innerHTML=
    `<div class="bd-goal-row"><b>后半程目标</b><span>赛季末进前 ${talk.target} 名</span></div>`+
    `<div class="bd-goal-row"><b>达成</b><span>声望 +${BOARD_REP_OK}，董事会记你一功</span></div>`+
    `<div class="bd-goal-row"><b>未达成</b><span>声望 −${BOARD_REP_FAIL}，你会被放上转会名单</span></div>`;
  $('#bd-note').textContent='挂牌不是解约 —— 是母队愿意听报价，那段时间你接触下家更容易谈成。想留下就把名次踢回来。';
  const ok=$('#bd-ok');
  if(ok) ok.onclick=()=>{
    layer.classList.remove('show');
    if(G&&G.boardTalk) G.boardTalk.reported=true;
    if(G) G.boardTalkPending=null;
    saveChecked();
    if(onDone) onDone();
  };
  layer.classList.add('show');
}
/* 周结算后检查：管理层约谈优先于月报（与队医报告同一条链）。
   返回 true = 弹了东西。 */
function maybeShowBoard(){
  const t=G&&(G.boardTalkPending||G.boardTalk);
  if(!t||t.reported) return false;
  t.reported=true;
  if(G) G.boardTalkPending=null;
  saveChecked();
  showBoardTalk(t);
  return true;
}
/* 教练/袖标/挂牌的轻量提示（不弹层，一条 toast）。
   模拟路径改走 simCineRow，见 runSimSeason。 */
function flushCoachNews(){
  const arr=takeCoachNews(G);
  if(!arr.length) return false;
  /* 1205.4 F1：文案收敛到 engine.coachNewsText 单一来源（措辞逐字
     不变），与成绩单 rp-news 行同口径，不再两张皮。周中袖标是轻量
     好消息，仍走 toast（不打断）；赛季末关键新闻已改走成绩单持久展示。 */
  arr.forEach((n,i)=>{
    const txt=coachNewsText(n);
    if(txt) setTimeout(()=>toast(txt),260+i*2600);
  });
  return true;
}
/* 1205.0c 球员伤病块（现状面板底部）。
   只在「你本人」在伤时显示：伤情 + 还剩几周 + 康复进度条。
   stable 档 playerInjury 恒 null → 整块隐藏，面板与 1204.x 完全一样。 */
function renderInjuryBlock(){
  const box=$('#st-injury');
  if(!box||!G) return;
  const inj=playerInjured(G)?G.playerInjury:null;
  box.style.display=inj?'':'none';
  if(!inj) return;
  const cnt=$('#st-inj-count');
  if(cnt) cnt.textContent=`还缺 ${inj.weeks} 周`;
  const lb=$('#st-inj-list');
  if(lb){
    const done=Math.max(0,(inj.total||inj.weeks)-inj.weeks);
    const total=inj.total||inj.weeks;
    const pct=Math.round(done/total*100);
    lb.innerHTML=
      `<div class="st-inj-row"><span>${inj.name}</span><b>${inj.minor?'轻伤':'重伤'}</b></div>`+
      `<div class="st-inj-bar"><i style="width:${pct}%"></i></div>`+
      `<div class="st-inj-note">康复进度 ${done}/${total} 周 · 伤期照常训练，比赛只能观战（球队按没有你的阵容踢）。${(G.medicalTier||0)>0?'医疗中心已生效：康复更快。':''}</div>`;
  }
}

/* ============================================================
   1205.0b · 荣誉室（冠军按数量聚合 + 个人荣誉）
   ------------------------------------------------------------
   玩家原话：「冠军用数量计算，现在每条都用金色底直接写，联赛和杯赛
   不好区分（最好能直接搞到真实奖杯的小素材），另外加入射手王和助攻王
   逻辑…也加入到个人荣誉中。」

   三处展示（生涯页 / 退役报告 / 数据面板）共用下面这一套函数，
   保证「英超 ×3」在哪个面板里都是同一个数、同一张图。

   素材：assets/trophies/*.svg —— 按真实奖杯的标志性轮廓手绘的美漫风
   矢量图（粗墨描边与全站 --ink 一致）。为什么不用真实照片：
     ① 真实奖杯照片有版权，本作是公开发布的作品；
     ② 照片缩到 20~28px 只剩一团金属色，反而分不清；
     ③ 照片的写实光影与全站的粗描边 + 硬投影语言冲突。
   轮廓取的是各奖杯**真正可辨的特征**：英超宽口双耳带王冠、
   足总杯带盖银罐、联赛杯细高球颈、社区盾是盾不是杯、
   金靴是鞋、助攻王是传球弧线。20px 下就能分辨。
   ============================================================ */

/* 冠军分组：联赛按级别、杯赛按赛事、未知按名称。
   返回 [{ key, kind, label, icon, count, years:[...] }]，按展示权重排序。
   老档的 kind 已在 migrateSave 里回填；这里对缺 kind 的条目再兜一次，
   保证任何来源的存档都不会把奖杯漏掉。 */
/* 1205.19 C1：euro 追加在末位 —— 欧洲冠军杯分量最重，但既有三杯的
   相对顺序与权重值（10/11/12）一字未动，老档冠军室排序逐比特不变。
   注：indexOf 找不到时返回 -1 → 权重 9，会排到三杯之前；
   这里把 euro 显式列进来，保证它拿到 13（末位），不会因缺项而乱序。 */
const TROPHY_CUP_ORDER=['fa','lc','shield','euro'];
function trophyGroups(g){
  const gg=g||G;
  const list=(gg&&Array.isArray(gg.trophies))?gg.trophies:[];
  const map={};
  list.forEach(t=>{
    if(!t) return;
    let key,kind,label,icon;
    if(t.kind==='cup'||(!t.kind&&t.cup&&CUP_DEFS[t.cup])){
      const id=t.cup;
      key='cup-'+id; kind='cup';
      label=CUP_DEFS[id]?CUP_DEFS[id].name:String(t.name||'杯赛');
      icon=id;
    }else if(t.kind==='league'||(!t.kind&&typeof t.tier==='number')){
      const tier=t.tier||1;
      key='lg-'+tier; kind='league';
      label=tierName(tier)+'冠军'; icon='league';
    }else{
      /* 兜底：按 name 反查（migrateSave 已处理绝大多数情形） */
      const nm=String(t.name||'');
      const hit=CLUB_TIERS.find(c=>nm===c.name+'冠军');
      const cupHit=CUP_ORDER.find(id=>nm===CUP_DEFS[id].name+'冠军');
      if(hit){ key='lg-'+hit.tier; kind='league'; label=nm; icon='league'; }
      else if(cupHit){ key='cup-'+cupHit; kind='cup'; label=CUP_DEFS[cupHit].name; icon=cupHit; }
      else { key='other-'+nm; kind='other'; label=nm||'其他冠军'; icon='other'; }
    }
    if(!map[key]) map[key]={key,kind,label,icon,count:0,years:[],tier:t.tier||0};
    map[key].count++;
    if(typeof t.year==='number') map[key].years.push(t.year);
  });
  /* 排序：联赛（级别从高到低）→ 足总杯 → 联赛杯 → 社区盾 → 其他。
     这是现实里球迷心中的分量顺序，也是玩家最想先看到的那一座。 */
  const weight=r=>{
    if(r.kind==='league') return r.tier||9;
    if(r.kind==='cup') return 10+TROPHY_CUP_ORDER.indexOf(r.key.slice(4));
    return 20;
  };
  return Object.values(map).sort((a,b)=>weight(a)-weight(b)||a.label.localeCompare(b.label));
}
/* 奖杯图（img + 文字兜底，与 crestHtml 同范式：图挂不上也不塌版） */
function trophyIconHtml(icon,size){
  const s=size||28;
  return `<img class="tp-ico" src="assets/trophies/${icon}.svg" width="${s}" height="${s}" alt="">`;
}
/* 年份列表压成紧凑串：2026、2028~2030、2033 —— 十几座奖杯也不刷屏 */
function trophyYearsText(years){
  const ys=(years||[]).slice().sort((a,b)=>a-b);
  if(!ys.length) return '';
  const out=[]; let i=0;
  while(i<ys.length){
    let j=i;
    while(j+1<ys.length&&ys[j+1]===ys[j]+1) j++;
    out.push(j>i?`${ys[i]}~${ys[j]}`:String(ys[i]));
    i=j+1;
  }
  return out.join('、');
}
/* 冠军室 HTML（分组计数卡）。compact=true 用于退役报告的深色墙。 */
function trophyWallHtml(g,compact){
  const rows=trophyGroups(g);
  if(!rows.length) return '';
  return `<div class="tp-wall${compact?' compact':''}">`+rows.map(r=>
    `<div class="tp-card k-${r.kind}">
      ${trophyIconHtml(r.icon,compact?26:32)}
      <div class="tp-txt">
        <div class="tp-name">${r.label}</div>
        <div class="tp-years">${trophyYearsText(r.years)||'—'}</div>
      </div>
      <b class="tp-count">×${r.count}</b>
    </div>`).join('')+`</div>`;
}

/* 个人荣誉：射手王 / 助攻王按奖项聚合计数 + 逐季明细。
   与团队冠军**分开陈列** —— 一个是球队赢的，一个是你自己赢的。 */
function honorGroups(g){
  const gg=g||G;
  const list=(gg&&Array.isArray(gg.awards))?gg.awards:[];
  return AWARD_DEFS.map(def=>{
    const mine=list.filter(a=>a.id===def.id&&a.won)
      .slice().sort((a,b)=>a.season-b.season);
    return { id:def.id, name:def.name, icon:def.icon, unit:def.unit, rule:def.rule,
      count:mine.length, items:mine };
  });
}
function honorWallHtml(g){
  const rows=honorGroups(g);
  const any=rows.some(r=>r.count>0);
  if(!any){
    return `<div class="hn-empty">还没有个人奖项。射手王与助攻王按<b>联赛</b>数据评选（杯赛不计），
      且出场需达到联赛轮次的 60%。</div>`;
  }
  return `<div class="hn-wall">`+rows.filter(r=>r.count>0).map(r=>
    `<div class="hn-card">
      ${trophyIconHtml(r.icon,32)}
      <div class="hn-txt">
        <div class="hn-name">${r.name}<b class="hn-count">×${r.count}</b></div>
        <div class="hn-list">${r.items.map(a=>
          `<span class="hn-item">${a.year} ${tierName(a.tier)} ${a.value}${r.unit}</span>`).join('')}</div>
      </div>
    </div>`).join('')+`</div>`;
}
/* 评选标准说明（生涯页与数据面板共用；玩家明确要求「思考怎么生成一个评选标准」，
   标准必须能被玩家看到，不能是黑箱）。 */
function awardRuleHtml(){
  return `<div class="hn-rule">
    <div class="hn-rule-t">评选标准</div>
    <div class="hn-rule-row"><b>口径</b><span>只算联赛进球 / 助攻，杯赛不计</span></div>
    <div class="hn-rule-row"><b>门槛</b><span>出场 ≥ 联赛轮次的 60%（38 轮 → 23 场）</span></div>
    <div class="hn-rule-row"><b>对手</b><span>全联赛 20 队各一名头号射手 / 助攻手，按球队真实进球、
      队内份额、球队风格与球员能力推算</span></div>
    <div class="hn-rule-row"><b>并列</b><span>产量相同先比场均效率，再比球队排名</span></div>
  </div>`;
}

/* 本赛季实时评选（数据面板用）：零 RNG，可每次渲染重算。
   还没踢完的赛季给的是「当下排名」，不是最终结果 —— 文案写清「暂列」。 */
function liveAwardHtml(g){
  const gg=g||G;
  if(!gg||!gg.league) return '';
  const S=gg.seasonStats||{};
  const board=leagueAwardBoard(gg.league,{
    name:gg.name, clubIdx:gg.clubIdx,
    goals:S.lgGoals||0, assists:S.lgAssists||0, apps:S.lgApps||0
  });
  const cards=AWARD_DEFS.map(def=>{
    const mine=awardMyRow(board,def.kind);
    if(!mine) return '';
    const top=board[def.kind][0];
    const gap=Math.max(0,Math.round(top.value)-Math.round(mine.value));
    const lead=mine.eligible&&mine.rank===1;
    const state=lead?'暂列第一':`暂列第 ${mine.rank}`;
    const note=!mine.eligible
      ? `出场 ${mine.apps}/${board.minApps} 场，未达评选门槛`
      : (lead?`领先第二名 ${Math.max(0,Math.round(mine.value)-Math.round((board[def.kind][1]||{value:0}).value))} ${def.unit}`
             :`距榜首 ${gap} ${def.unit}（${top.club}）`);
    return `<div class="lv-card${lead?' lead':''}">
      ${trophyIconHtml(def.icon,28)}
      <div class="lv-txt">
        <div class="lv-name">${def.name}<b>${Math.round(mine.value)} ${def.unit}</b></div>
        <div class="lv-state">${state}</div>
        <div class="lv-note">${note}</div>
      </div>
    </div>`;
  }).join('');
  return `<div class="lv-wall">${cards}</div>`;
}

/* ---------- 生涯页（每场同步更新） ---------- */
function renderCareer(){
  const valEl=$('#career-value');
  if(valEl) valEl.textContent=moneyW(G.marketValue);
  const c=$('#career-summary');
  const avg=G.careerStats.ratings.length?
    (G.careerStats.ratings.reduce((a,b)=>a+b,0)/G.careerStats.ratings.length).toFixed(1):'—';
  c.innerHTML=`
    <div class="grid2">
      <div class="stat-card"><div class="num">${G.careerStats.apps}</div><div class="lab">出场</div></div>
      <div class="stat-card"><div class="num">${G.careerStats.goals}</div><div class="lab">进球</div></div>
      <div class="stat-card"><div class="num">${G.careerStats.assists}</div><div class="lab">助攻</div></div>
      <div class="stat-card"><div class="num">${G.trophies.length}</div><div class="lab">冠军</div></div>
      <div class="stat-card"><div class="num">${(G.awards||[]).length}</div><div class="lab">个人荣誉</div></div>
      <div class="stat-card"><div class="num">${avg}</div><div class="lab">生涯评分</div></div>
    </div>`;
  const hist=$('#career-history'); hist.innerHTML='';
  if(!G.history.length){ hist.innerHTML='<p class="muted">还没有完成任何赛季。</p>'; }
  else{
    const tbl=document.createElement('table');
    tbl.className='season-table';
    tbl.innerHTML='<tr><th>赛季</th><th>俱乐部</th><th>出场</th><th>球</th><th>助</th><th>评分</th><th>排名</th></tr>';
    G.history.forEach(h=>{
      const tr=document.createElement('tr');
      let stand=h.standing===1?'1（冠军）':
        (typeof h.standing==='number'?h.standing:'—');
      if(h.promoted) stand+=' 升'; if(h.relegated) stand+=' 降';
      tr.innerHTML=`<td>${h.season}</td><td>${h.club}</td><td>${h.apps}</td><td>${h.goals}</td><td>${h.assists}</td><td>${h.avgRating||'—'}</td><td>${stand}</td>`;
      tbl.appendChild(tr);
    });
    hist.appendChild(tbl);
  }
  const tp=$('#trophies-list');
  if(tp){
    /* 1205.0b：冠军室改分组计数（赛事名 + ×N + 年份），不再每座一条金底 chip */
    tp.innerHTML=G.trophies.length?trophyWallHtml(G):
      '<span class="muted">暂无冠军奖杯。</span>';
  }
  /* 1205.0b：个人荣誉区（射手王 / 助攻王），与团队冠军分开陈列 */
  const hn=$('#honors-list');
  if(hn) hn.innerHTML=honorWallHtml(G)+awardRuleHtml();
  /* 1205.4 F1：生涯大事记（换帅/管理层/袖标/定位变动）永久可回看 */
  renderCareerEvents();
}

/* 生涯大事记（1205.4 F1）：消费引擎一直在写、UI 从未消费的 eventsLog。
   ------------------------------------------------------------
   病因：关键新闻（换帅/目标结算/袖标）只走 toast，播完即焚，
   玩家无法回看「我的生涯里发生过什么」。eventsLog 引擎写了 8 处
   却没有任何 UI 入口。
   修法：生涯页新增「生涯大事记」区块，倒序（最新在前）+ 赛季轮次
   标注（S{n} R{round}），永久可回看。空账本占位文案；stable 档
   整块隐藏（零教练零袖标，与教练三块同纪律，不占版面）。
   纯读 G.eventsLog，零 RNG，不写任何状态。 */
function renderCareerEvents(){
  const box=$('#career-events');
  if(!box) return;
  /* stable 档无教练系统 → 大事记恒空，整块隐藏（与现状三块同纪律） */
  if(!narrativeCfg(G).coachSystem){ box.style.display='none'; box.innerHTML=''; return; }
  box.style.display='';
  const log=Array.isArray(G.eventsLog)?G.eventsLog:[];
  if(!log.length){ box.innerHTML='<p class="muted">还没有大事记。踢出表现，更衣室会记住你。</p>'; return; }
  /* 倒序：最新在前。slice 防原地反转污染存档数组。 */
  const items=log.slice().reverse();
  box.innerHTML=items.map(e=>{
    const sNo=(typeof e.season==='number')?e.season:'?';
    const rNo=(typeof e.round==='number')?e.round:0;
    return `<div class="ce-row"><span class="ce-when">S${sNo} R${rNo}</span><span class="ce-text">${e.text}</span></div>`;
  }).join('');
}

/* ---------- 成就页 ---------- */
function renderAchv(){
  const box=$('#achv-grid'); box.innerHTML='';
  ACHIEVEMENTS.forEach(a=>{
    const got=!!G.achievements[a.id];
    const d=document.createElement('div');
    d.className='achv-card'+(got?' got':'');
    d.innerHTML=`<div class="achv-name">${a.name}</div><div class="achv-desc">${a.desc}</div>`;
    box.appendChild(d);
  });
  $('#achv-count').textContent=`${ACHIEVEMENTS.filter(a=>G.achievements[a.id]).length} / ${ACHIEVEMENTS.length}`;
}

/* ============================================================
   比赛逐步播放
   ============================================================ */
function startMatchPlayback(m,fx,roundNo,ups,unl){
  matchToken++;
  const token=matchToken;
  matchState={m,fx,roundNo,ups,unl,playing:true};
  /* 1203.11：fx.title 可覆盖标题（揭幕战不写「第 N 轮」）
     1205.0d：伤缺观战在标题上明说「伤缺观战」—— 玩家一眼知道
     这场自己不在场上，看到的是球队级转播而不是个人镜头。 */
  $('#match-title').textContent=m.spectate
    ?`伤缺观战 · ${fx.title||`第 ${roundNo} 轮`} · ${fx.home?'主场':'客场'} vs ${fx.opp}`
    :(fx.title
      ?`${fx.title} · ${fx.home?'主场':'客场'} vs ${fx.opp}`
      :`第 ${roundNo} 轮 · ${fx.home?'主场':'客场'} vs ${fx.opp}`);
  $('#match-hud').style.display='flex';
  $('#match-hud').classList.remove('hud-hidden');
  /* Phase D：HUD 队名行带双方队徽（主左客右，与比分行同序）。
     杯赛对手只有名字时走 CREST_BY_NAME 反查；找不到徽自动落兜底盾。 */
  const myN=myClubName(G), opN=fx.opp;
  const myC=crestHtml(G.clubTier,G.league?G.league.clubIdx:null,myN,20,G.clubCrestKey);
  const opTeam=G.league?G.league.teams.find(t=>t.name===opN):null;
  const opC=crestHtml(null,null,opN,20,opTeam?opTeam.crestKey:null);
  $('#mh-teams').innerHTML=fx.home
    ?`<span class="mh-teams-row">${myC}<span class="mh-name">${myN}</span><span class="mh-name">${opN}</span>${opC}</span>`
    :`<span class="mh-teams-row">${opC}<span class="mh-name">${opN}</span><span class="mh-name">${myN}</span>${myC}</span>`;
  /* 注：两种写法都是「主队徽-主队名-客队名-客队徽」，主左客右。 */
  /* 1205.0d：伤缺观战没有个人评分可播（你 0 分钟出场）。
     HUD 第三格改写成「伤缺」而不是摆一个 6.0 的假评分 ——
     那个数字会让玩家以为自己上场了还被打了低分。 */
  const rtLab=$('#mh-rating-label');
  if(m.spectate){
    setHud(0,[0,0],null);
    const rt=$('#mh-rating'); if(rt) rt.textContent='—';
    if(rtLab) rtLab.textContent='伤缺';
  }else{
    setHud(0,[0,0],m.startRating||6.0);
    if(rtLab) rtLab.textContent='评分';
  }
  const body=$('#match-lines');
  body.scrollTop=0; body.innerHTML='';
  $('#match-layer').classList.add('show');
  $('#btn-match-close').textContent='跳过';
  $('#btn-again').style.display='none';
  renderCamSwitch();
  bindCamSwitch();
  runMatchBeats(token).catch(e=>toast('比赛播放出错: '+e.message));
}

/* ============================================================
   镜头档位（FM 式）
   ------------------------------------------------------------
   full     完整：过场(kickoff/scene) + 非关键(bg/sub/benchOn) + 关键(key)
   extended 加长：非关键 + 关键（去掉过场铺垫）
   key      关键：只播关键镜头（进球/助攻/关键防守/失球）+ 半场 + 终场
   档位存在 G.camMode，跨存档保留；播放中切换立即生效。

   v1136 重要修正：档位只决定「播哪些镜头」，不再决定「每个镜头放多慢」。
   ------------------------------------------------------------
   旧实现里 camMode() 同时控制两件事：
     ① 保留哪几类 beat（CAM_KEEP）—— 这是档位该干的事
     ② 每一拍的停顿长短（key 700 / extended 1050 / full 1500 之类）
   结果是同一场进球，「关键」档 1.4 秒读完、「完整」档 2.4 秒读完，
   信息量完全一样，只是慢。玩家反馈「镜头调整不要影响速率」，
   并且指出「关键和加长的延时不一致」—— 加长档只砍了过场，
   关键镜头却仍然走 1250ms，比关键档的 950ms 慢 32%，
   等于「加长」在关键镜头上比「关键」还拖。两个档位的定位就此错位。

   现在砍掉所有按档位分支的时长：每一拍的停顿只由「内容」决定
   （这句话多长、是不是进球、评分结算几行）。档位省时间的唯一来源
   变成「少播几个镜头」—— 干净、可预期，也不会出现档位错位。
   ============================================================ */
const CAM_MODES=['full','extended','key'];
const CAM_LABEL={full:'完整',extended:'加长',key:'关键'};
/* 各档位保留的 beat 类型：
   - kickoff（开场）与 halftime（半场战术）永不裁剪——前者是比赛起点的锚，
     后者是玩家每场都要做的决策，裁掉等于删玩法。
   - fulltime 也保留，用来展示终场评分结算。

   v1201.2 关键修正：背景进球（bgGoal）进入「关键」档。
   ------------------------------------------------------------
   旧实现把所有 bg 归成同一类，于是「关键」档（只播关键镜头）里
   队友和对手的进球全部被裁掉 —— 玩家看到的是一场只有自己戏份的比赛，
   比分牌却在跳。这不是「省镜头」，是「藏掉了比赛」。
   任何一次比分变动都是比赛的核心事实，必须让玩家亲眼看到它发生。

   所以拆成两类：
     bgGoal  进球（双方）      → 三个档位全保留
     bgNear  射门未果（双方）  → 只在完整/加长播；关键档跳过
   未果没有改变比分，属于「气氛镜头」，按档位裁剪是合理的。 */
const CAM_KEEP={
  full:     ['kickoff','scene','bgGoal','bgNear','sub','benchOn','key','halftime','fulltime','incidentRed','incidentOwn','incidentLate'],
  extended: ['bgGoal','bgNear','sub','benchOn','key','halftime','fulltime','kickoff','incidentRed','incidentOwn','incidentLate'],
  key:      ['bgGoal','key','halftime','fulltime','kickoff','incidentRed','incidentOwn']
};
/* 把一个 beat 归一化成「档位分类键」：bg 要按是否进球再分一次，
   其余类型直接用 type。所有档位过滤都要走这里，不能直接看 b.type。
   1205.17 C3：incident 按 kind 拆三键 —— 红牌与乌龙改变比赛事实
   （少一人/比分改写），三档全保留；绝杀叙事（lateWin）不改比分，
   关键档可裁（与 bgNear 同性质：气氛镜头）。 */
function beatKind(b){
  if(b.type==='bg') return b.near?'bgNear':'bgGoal';
  if(b.type==='incident') return b.kind==='red'?'incidentRed':b.kind==='ownGoal'?'incidentOwn':'incidentLate';
  return b.type;
}
function camMode(){
  const m=(G&&G.camMode)||'full';
  return CAM_MODES.indexOf(m)>=0?m:'full';
}
function setCamMode(mode){
  if(CAM_MODES.indexOf(mode)<0) return;
  if(G) G.camMode=mode;
  renderCamSwitch();
  saveChecked();
  /* 播放中切档：**只影响还没播的镜头，当前这一拍一定播完**（v1201.17）
     ------------------------------------------------------------
     玩家原话：「比赛过程中改变镜头会跳过当前的镜头。我需要播放完当前的
               镜头之后，后面的镜头再改变」。

     旧实现（v1201.4）走的是「打断 + 续播」：
       matchToken++  →  正在 await 的 renderBeat 下一次 token 检查立刻 return
                     →  resumeMatchBeats(idx+1) 从下一拍重开循环
     看起来「只影响后面」，实际观感是**当前镜头被当场掐断**：
     进球那一下刚弹出结果框就被切走，球员名还没读完就跳下一拍。

     真正需要做的事只有一件：**改 G.camMode**。
     runMatchBeats 的循环每一拍都会重新读 `CAM_KEEP[camMode()]`，
     所以新档位天然从「下一拍」开始生效，不需要另起一条播放链路，
     也就不需要换 token —— 当前这一拍继续按原节奏演完。

     代价：切到「关键」档时，正在播的过场镜头会多停留一两秒。
     这是玩家明确选择的取舍：宁可多等这一下，也不要画面被切断。
     顺带删掉 resumeMatchBeats（只有这里在调用，留着就是死代码），
     以及为「换 token 会丢待推比分」而加的 hudScorePending 机制 ——
     token 不再因切档而变，比分不会再被拦掉。 */
}
function renderCamSwitch(){
  const cur=camMode();
  $$('#cam-switch .cam-btn').forEach(b=>{
    b.classList.toggle('active',b.dataset.cam===cur);
  });
}
function bindCamSwitch(){
  $$('#cam-switch .cam-btn').forEach(b=>{
    b.onclick=()=>setCamMode(b.dataset.cam);
  });
}

function setHud(minute,score,rating){
  const mn=$('#mh-minute'), sc=$('#mh-score'), rt=$('#mh-rating');
  if(mn && typeof minute==='number') mn.textContent=minute>=90?'FT':minute+"'";
  if(sc && score){
    sc.textContent=`${score[0]} : ${score[1]}`;
    /* 比分牌按局面着色：领先绿 / 平局黄 / 落后红 */
    sc.classList.remove('gain','draw','lost');
    sc.classList.add(score[0]>score[1]?'gain':score[0]<score[1]?'lost':'draw');
  }
  if(rt && typeof rating==='number' && isFinite(rating)) rt.textContent=rating.toFixed(1);
}

/* 延迟推比分（v1201.10 引入，v1201.17 延到 1100ms）
   ------------------------------------------------------------
   用途：结果框里有比分徽章弹入时，HUD 记分牌要等徽章落定再变，
   否则「上面的数字先跳，下面的比分后弹」，进球失去揭晓感。
   （玩家原话：上边的比分比动画出来的早。）

   注意：必须带 token 校验。这一拍是 async 的，玩家完全可能在这 1.1s 内
   点「跳过」或比赛结束 —— 那时 matchToken 已经换了，
   迟到的回调会把**上一场**的比分写到新一场的记分牌上。
   这类 bug 只在快速点击时出现，肉眼极难复现，所以从一开始就拦掉。

   v1201.17 删掉了 v1201.17 早期加的 hudScorePending 快照机制：
   它是为「切镜头会换 token、待推比分被拦掉」准备的；现在切镜头
   根本不换 token（见 setCamMode），这条备用链路就是死代码。 */
function hudScoreAfter(score,ms){
  if(!score) return;
  const t=matchToken;
  setTimeout(()=>{
    if(t!==matchToken) return;
    setHud(null,score,null);
  },ms);
}

/* 1204.8c 延迟推评分（用户：「评分会先于事件结果刷新，看一眼评分
   就知道成功还是失败了」）。
   ------------------------------------------------------------
   引擎在 push 节拍前就把 rating 算完了（成功 +0.x / 失败 −0.x），
   旧实现在**铺垫段**就 setHud(b.rating) —— 结果框还没弹，HUD 评分
   已经跳了：涨=成功、跌=失败，提前剧透。
   现在评分与比分同一条纪律：铺垫段只推分钟，评分等结果徽章落定
   （1100ms，与 hudScoreAfter 同拍）再确认。
   token 校验同理：迟到回调不得把上一场的评分写进新一场。 */
function hudRatingAfter(rating,ms){
  if(typeof rating!=='number'||!isFinite(rating)) return;
  const t=matchToken;
  setTimeout(()=>{
    if(t!==matchToken) return;
    setHud(null,null,rating);
  },ms);
}

/* v1138：体能数值的三色提示。
   玩家要求体能回到「显示数值」，但纯黑数字读不出危险 ——
   63% 和 28% 在小字号下是一个感觉。所以数值为主、颜色为辅：
     <50% 红（已经压在 40% 的换人线上，随时可能被换下）
     <70% 橙（踢得动，但不经跑）
     其余 绿
   档位（完美/充足/…）仍在引擎里计算，只是界面不再显示。

   色值没有直接沿用 v1134 的 --comic-red(#ff4757) / --pop-d(#f07300)：
   那两个在米色底上对比度只有 3.09 / 2.72，小字号下红橙几乎一样糊。
   这里压深成 #cf2330 / #b35200，三色对比度拉到 4.7~5.3 且彼此接近，
   看起来是同一"重量"的一组提示色，不会一个抢眼一个发虚。 */
function fitNumColor(pct){
  return pct<50 ? '#cf2330' : pct<70 ? '#b35200' : '#0e7a3e';
}

function wait(ms){ return new Promise(res=>setTimeout(res,ms)); }

/* v1136：按「读得完」估算字数。
   中文一个字占一格，英文/数字按半格算 —— 一句话的阅读时间取决于
   视觉宽度，不取决于字符数。用来替代旧版「按镜头档位定死时长」：
   停顿长短应该跟着内容走，而不是跟着玩家选的档位走。 */
function textLen(txt){
  let n=0;
  for(const ch of String(txt||'')){
    n += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 1 : 0.5;
  }
  return Math.round(n);
}


/* 逐字错峰延迟，配合 CSS 的 waveText 动画形成「文字波浪」 */
function waveText(txt){
  return Array.from(String(txt||'')).map((ch,i)=>{
    const c=ch===' '?'&nbsp;':(ch==='<'?'&lt;':ch);
    return `<span style="animation-delay:${(i*0.045).toFixed(2)}s">${c}</span>`;
  }).join('');
}

function stage(html){
  const body=$('#match-lines');
  if(!body) return;
  body.innerHTML=html;
  body.scrollTop=0;
}

/* ============================================================
   1205.0d · 伤缺观战转播（球队级进球时间轴）
   ------------------------------------------------------------
   玩家原话：「现在遇到伤病时，比赛画面太粗糙」。旧版伤缺只有三行
   纯文字（第 N 轮 / 球队 x-y / 你因伤缺阵），玩家看不到这场比赛
   是怎么踢的 —— 而伤期恰恰是最需要「球队没有我也在踢」这件事
   有画面感的时候。

   这里在 **UI 表现层** 把已掷定的比分铺成一条时间轴：
     · 进球分钟/文案：复用 BG_EVENTS 的 teamGoal / oppGoal
       （你不在场上，视角就是场边旁观者，正是这套文案的立场）
     · 射门未果：teamMiss / oppMiss，让 0-0 也有内容可看
     · 半场拍：伤缺**不给战术选择权**（你不在场上，喊不了这一嗓子），
       只播一句「教练在中场休息时布置，你在看台上听着」
     · 终场：走 renderSpectateFinal（伤情 + 康复进度 + 还剩几周）

   随机纪律（硬约束）：生成前后快照/恢复 G.rngState。
   观战画面是纯表现，**绝不能消耗引擎随机流** —— 否则同一存档
   「看不看这场转播」会改变后续所有掷骰，stable 叙事档的逐比特
   基线当场崩掉。stable 档 playerInjury 恒 null，这条路径根本不会走。
   ============================================================ */
function spectateTimeline(m,fx){
  const snap=(G&&typeof G.rngState==='number')?G.rngState:0;
  const beats=[];
  const my=clamp(m.score[0]||0,0,12), op=clamp(m.score[1]||0,0,12);
  beats.push({type:'kickoff',minute:0,
    text:`你因${(G.playerInjury&&G.playerInjury.name)||'伤'}缺阵，坐在看台上。哨响，球队没有你也照常开踢。`});
  /* 进球事件：side 0=我方 / 1=对手。分钟互不重复（同分钟两球读起来像 bug） */
  const goals=[];
  for(let i=0;i<my;i++) goals.push({side:0});
  for(let i=0;i<op;i++) goals.push({side:1});
  const used=new Set();
  const minuteIn=(lo,hi)=>{
    for(let k=0;k<24;k++){ const v=ri(lo,hi); if(!used.has(v)){ used.add(v); return v; } }
    for(let v=lo;v<=hi;v++) if(!used.has(v)){ used.add(v); return v; }
    return hi;
  };
  goals.forEach(g=>{ g.minute=minuteIn(3,89); });
  goals.sort((a,b)=>a.minute-b.minute);
  /* 射门未果：按进球数配 2 倍上下（与引擎 BG_MISS_RATIO 同口径），
     封顶 5 个 —— 观战没有个人镜头，无效进攻铺太多会把节奏拖垮。 */
  const missN=clamp(Math.round((my+op)*1.6)+1,1,5);
  const misses=[];
  for(let i=0;i<missN;i++){
    misses.push({side:ri(0,1),minute:minuteIn(4,88),near:true});
  }
  /* 比分逐球累加：每一拍都带「到这一分钟为止」的比分，
     HUD 与结果框才对得上（引擎 bg 拍就是这个结构） */
  let s0=0,s1=0;
  const evs=[...goals.map(g=>({...g,near:false})),...misses]
    .sort((a,b)=>a.minute-b.minute);
  const h1=[];
  evs.forEach(e=>{
    if(!e.near){ if(e.side===0) s0++; else s1++; }
    const pool=e.near
      ?(e.side===0?BG_EVENTS.teamMiss:BG_EVENTS.oppMiss)
      :(e.side===0?BG_EVENTS.teamGoal:BG_EVENTS.oppGoal);
    const t=pick(pool);
    const b={type:'bg',minute:e.minute,side:e.side,offPitch:true,near:e.near,
      phase:'open',goal:!e.near,
      narrative:t.narrative,
      outcome:e.near?t.miss:t.goal,
      score:[s0,s1]};
    /* 半场拍插在 45' 之前最后一个事件之后 */
    if(e.minute<=45) h1.push(b); else beats.push(b);
  });
  const h1Score=h1.length?h1[h1.length-1].score:[0,0];
  /* 半场：伤缺没有战术选择权，只播一句旁观者视角的中场休息 */
  const ht={type:'halftime',minute:45,score:[h1Score[0],h1Score[1]],
    spectate:true,
    text:`中场休息 ${h1Score[0]}-${h1Score[1]}。教练在更衣室布置下半场，你在看台上听着。`};
  const out=[beats[0],...h1,ht,...beats.slice(1)];
  out.push({type:'fulltime',minute:90,score:[my,op],rating:6.0,spectate:true});
  if(G) G.rngState=snap;   /* 恢复随机流：观战画面零引擎消耗 */
  return out;
}

/* 伤缺终场卡：比分 + 伤情 + 康复进度。
   与 renderFinal（个人数据六宫格）分开 —— 你没有出场数据可展示，
   摆六个 0 只会让玩家以为系统坏了。这里展示的是「球队踢成什么样」
   与「你还要缺几周」，那才是伤期真正关心的两件事。 */
function renderSpectateFinal(m){
  const fx=matchState.fx;
  const home=fx.home?myClubName(G):fx.opp;
  const away=fx.home?fx.opp:myClubName(G);
  const inj=G.playerInjury||{};
  const left=inj.weeks||0, total=Math.max(left,inj.total||left||1);
  const done=clamp(total-left,0,total);
  const pct=total?Math.round(done/total*100):0;
  const cup=m.cupId?cupOutcomeText(m):null;
  $('#match-hud').classList.add('hud-hidden');
  setHud(m.minutes>90?120:90,m.score,null);
  stage(`<div class="stage center">
    <div class="final-card ${m.win?'win':(m.draw?'draw':'loss')}">
      ${m.cupId?`<div class="cup-kicker">${m.cupName} · ${m.cupRound}</div>`:''}
      <div class="result-kicker">伤缺观战 · ${m.win?'球队取胜':m.draw?'双方战平':'球队失利'}</div>
      <div class="final-score">${m.score[0]} : ${m.score[1]}</div>
      ${m.penalties?`<div class="final-pens">点球 ${m.penalties.score[0]} - ${m.penalties.score[1]}</div>`
        :(m.extraTime?`<div class="final-pens">加时决胜</div>`:'')}
      <div class="final-teams">${home} <span>vs</span> ${away}</div>
      ${cup?`<div class="cup-outcome ${cup.cls}">${cup.txt}</div>`:''}
      <div class="sp-inj">
        <div class="sp-inj-head"><b>${inj.name||'伤病'}</b><span>还剩 ${left} 周</span></div>
        <div class="st-inj-bar"><i style="width:${pct}%"></i></div>
        <div class="sp-inj-note">康复进度 ${done}/${total} 周 · 归零自动复出</div>
      </div>
      <div class="final-note">队友替你踢完了这场 · 训练照常 · 伤缺不计入场均评分</div>
    </div>
  </div>`);
}

/* 1205.2 · 播放顺序归位（第 7 问：替补登场时间与实际比赛时间不符）
   ------------------------------------------------------------
   引擎 beats 的**数组顺序**有两处与分钟不符，播放层按数组走就会时间倒流：

   ① benchOn（替补登场）固定紧跟 kickoff，但它的 minute 可能是 62/66/68。
      于是先播「第 66 分钟你上场了」，紧接着回到 12'、24' 的背景事件 ——
      玩家读到的就是「说 62 分钟上场，比赛却还在 45 分钟之前」。
   ② scene（过场）在 key 之前 push，但它的分钟 sm 可能**大于**那个 key 的分钟。
      实测：key@48 的过场被 clamp 成 49（sm 的下界 startMin+1=49 高于上界 47），
      数组里成了 [scene@49, key@48] —— 播完 49 分钟又回到 48 分钟。

   为什么修在 UI 而不是引擎：引擎里 scene 要不要 push，取决于
   `sm > beats[beats.length-1].minute`，push 时 pick(FILLER_TEXTS) 消耗一次 rnd()。
   挪动数组位置会改变那个 prevMin，让「要不要播过场」翻转 → stable 档整条
   随机流漂移，违反逐比特铁律。所以引擎数据一个字不动，只在呈现层按分钟排。

   做法：**按分钟稳定排序**。同分钟保持引擎原顺序（key 仍在 bg 之前、
   过场仍在它所铺垫的关键镜头之前），不同分钟一律按时间先后。
   kickoff(0') 自然第一、fulltime(90') 自然最后，加时/点球(91~120') 自然在终场后。
   纯函数、零 RNG、不改任何 beat 对象本身，也不改 matchState.m.beats。 */
function orderBeatsForPlay(beats){
  if(!Array.isArray(beats)||beats.length<3) return beats;
  const minOf=b=>(b&&typeof b.minute==='number')?b.minute:0;
  /* 已经单调不减 → 原样返回（首发场次的绝大多数，省一次分配） */
  let ordered=true;
  for(let k=1;k<beats.length;k++){ if(minOf(beats[k])<minOf(beats[k-1])){ ordered=false; break; } }
  if(ordered) return beats;
  return beats.map((b,k)=>({b,k}))
    .sort((x,y)=>(minOf(x.b)-minOf(y.b))||(x.k-y.k))
    .map(x=>x.b);
}

async function runMatchBeats(token){
  const m=matchState.m;
  /* 1205.0d：伤缺观战走球队级转播（有 beats），不再落进「未登场」文字层。
     轮休/未登场（无 beats）仍走原来的等待 + renderNotPlayed。 */
  if(!m.played && !(m.spectate && Array.isArray(m.beats) && m.beats.length)){
    stage(`<div class="stage center">
      <div class="loader-text">比赛模拟中<span class="waiting"><i></i><i></i><i></i></span></div>
      <p class="stage-sub">教练正在观察场上局势……</p>
    </div>`);
    await wait(1300);
    if(token!==matchToken) return;
    renderNotPlayed(m);
    finishPlayback();
    return;
  }

  /* 1205.2：按分钟归位后再播（替补登场拍不再抢在 12'/24' 的事件前面）。
     只改呈现顺序，matchState.m.beats 原数组不动 —— 引擎数据与随机流不受影响。 */
  let beats=orderBeatsForPlay(m.beats);
  let i=0;
  /* 被镜头档位裁掉的节拍：HUD 必须同步到「裁掉这段时间里的最后一个状态」，
     否则跳过 20 分钟后比分牌还停在旧比分，玩家会觉得比赛是假的。
     所以跳过的 bg（背景进球）要把比分/评分补到 HUD 上。 */
  let lastScore=[0,0], lastRating=(m.startRating||6.4), lastMin=0;
  while(i<beats.length){
    const b=beats[i];
    if(token!==matchToken) return;
    matchState.beatIdx=i;   /* 记录播放进度：镜头切换后从这里续播 */
    /* 档位过滤：不保留的类型直接跳过（保留的做 HUD 状态追赶） */
    const keep=CAM_KEEP[camMode()]||CAM_KEEP.full;
    if(keep.indexOf(beatKind(b))<0){
      if(typeof b.minute==='number') lastMin=b.minute;
      if(b.score) lastScore=b.score;
      if(typeof b.rating==='number') lastRating=b.rating;
      i++;
      continue;
    }
    /* 补上被跳过时段的 HUD 状态。
       v1201.17：**只补分钟与评分，比分绝不能在这里推。**
       b.score 是这一拍**已经算完**的新比分（引擎 push 前就 +1 了），
       在 renderBeat 之前 setHud(b.minute, b.score) 就等于
       「结果动画还没播，上面记分牌先跳」—— 玩家复测仍在报的正是这个。
       v1201.10 修过渲染分支里的那条路，但这条「追赶」路径
       绕过了 hudScoreAfter 的延迟，所以在镜头裁剪（加长/关键档）下
       问题会原样复现。
       比分一律交给 renderBeat：进球走 hudScoreAfter(1100) 等徽章落定，
       非进球的拍子比分本来就没变，不需要推。
       另外：会改比分的拍子（key / bgGoal / halftime / fulltime）
       在三档镜头里都永不裁剪，所以跳过的拍子永远不携带比分变化 ——
       这里不推比分不会丢状态。 */
    if(b.type==='key' && lastMin && !b.__hudCaught){
      b.__hudCaught=true;
      /* 1204.8c：评分与比分同一条纪律。这里只补**被跳过时段**的
         历史评分 lastRating，绝不推 b.rating —— 那是本拍已算完的
         成败加减值，提前跳等于剧透结果（涨=成功、跌=失败）。
         本拍评分交给 renderBeat 内的 hudRatingAfter(1100) 等徽章落定再确认。 */
      setHud(b.minute,null,lastRating);
    }
    try{
      const jumped=await renderBeat(b,token,i,beats);
      /* 半场选择了战术：renderBeat 已把 matchState.m 切到对应版本（其 beats
         上半场与战术版逐字一致），这里跳到第一个 46' 后的节拍继续播。
         注意 continue 会跳过循环末尾的 i++，所以 i 直接指向目标节拍本身，
         不能 -1（否则会重放半场拍，弹第二次战术选择） */
      if(jumped==='switch-tempo'||jumped==='switch-cautious'){
        /* 1205.2：切战术后同样走归位排序（替补登场拍仍按分钟排）。
           只有核心球员能选半场战术，核心恒首发、无 benchOn，
           所以这里实际是恒等变换；写上是为了口径统一，不留第二条路径。 */
        beats=orderBeatsForPlay(matchState.m.beats);
        i=beats.findIndex(x=>typeof x.minute==='number' && x.minute>45);
        if(i<0) i=beats.length;   /* 找不到下半场节拍（异常兜底）：直接进终场 */
        continue;
      }
    }catch(err){
      /* 单个节拍渲染失败不该让整场播放卡死：记一条日志，继续往下播 */
      console.warn('beat render failed',b,err);
      toast('比赛播放出现异常，已跳过该节拍');
    }
    if(token!==matchToken) return;
    i++;
  }
  /* 1205.0d：伤缺观战走专用终场卡（伤情 + 康复进度），
     不摆六个 0 的个人数据宫格 */
  if(matchState.m.spectate) renderSpectateFinal(matchState.m);
  else renderFinal(matchState.m);
  finishPlayback();
}

async function renderBeat(b,token,idx,beats){
  if(b.type==='fulltime'){
    /* v1201.3：赛后评分小记不再显示。
       原来是「实时评分 +4.20 +2.82 … → 最终评分」的逐项明细，
       相当于把引擎的加减法摊开给玩家看 —— 读起来像对账单，
       而且每项 450ms 的停留把终场拖得很长。
       现在只把评分与比分落到 HUD 上，直接进结果页。
       1205.0d：伤缺观战没有个人评分，第三格保持「—/伤缺」，不推 6.0。 */
    setHud(b.minute||90,b.score,b.spectate?null:b.rating);
    return;
  }
  /* ---- 1203 Phase C：杯赛加时 / 点球 ---- */
  if(b.type==='etStart'){
    setHud(91,b.score||null,null);
    stage(`<div class="stage center">
      <div class="et-badge">加时赛</div>
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    await wait(1250);
    return;
  }
  if(b.type==='etGoal'){
    setHud(b.minute,b.score,b.rating);
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="et-tag">加时</div>
      <div class="scene-text${b.side===0?' good':' bad'}">${b.text}</div>
      <div class="et-score">${b.score[0]} - ${b.score[1]}</div>
    </div>`);
    await wait(1350);
    return;
  }
  if(b.type==='etEnd'){
    setHud(120,b.score,b.rating);
    stage(`<div class="stage center">
      <div class="et-badge">加时结束</div>
      <div class="et-score">${b.score[0]} - ${b.score[1]}</div>
      <div class="scene-text">${b.text}</div>
    </div>`);
    await wait(1250);
    return;
  }
  if(b.type==='pens'){
    /* 点球大战：逐轮亮灯，玩家那一罚单独高亮。
       这是杯赛最紧张的一屏，节奏要比普通节拍慢。 */
    setHud(120,b.score,b.rating);
    const kicks=(matchState.m.penalties&&matchState.m.penalties.kicks)||[];
    const rounds=Math.max(5,...kicks.map(k=>k.round));
    const grid=[];
    for(let r=1;r<=rounds;r++){
      const mine=kicks.find(k=>k.round===r&&k.side===0);
      const theirs=kicks.find(k=>k.round===r&&k.side===1);
      grid.push(`<div class="pen-col">
        <span class="pen-no">${r}</span>
        <i class="pen-dot ${mine?(mine.scored?'in':'out'):'none'}${mine&&mine.mine?' mine':''}"></i>
        <i class="pen-dot ${theirs?(theirs.scored?'in':'out'):'none'}"></i>
      </div>`);
    }
    stage(`<div class="stage center">
      <div class="et-badge pens">点球大战</div>
      <div class="pen-grid">${grid.join('')}</div>
      <div class="pen-score">${b.pens[0]} - ${b.pens[1]}</div>
      <div class="scene-text${b.win?' good':' bad'}">${b.text}</div>
      ${b.decisive?'<div class="pen-hero">制胜点球！</div>':''}
    </div>`);
    await wait(2100);
    return;
  }
  if(b.type==='kickoff'){
    /* 1203.10：赛前主客场场面描写已移除（玩家：「比赛前的主客场描写
       效果不好，去掉」）。开球拍只留开球文案本身，不再铺氛围句。 */
    stage(`<div class="stage center">
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    setHud(0,[0,0],matchState.m.spectate?null:(matchState.m.startRating||6.0));
    await wait(640);
  } else if(b.type==='benchOn'){
    /* 1205.2：这一拍现在真的落在第 62~68 分钟（不再抢在开球后），
       所以**绝不能把记分牌推回 0-0**、也不能把评分重置成起步分 ——
       你坐在替补席的这段时间里比分已经动过了。
       只推分钟，比分/评分保持 HUD 现值（null = 跳过，见 setHud）。 */
    setHud(b.minute,null,null);
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    await wait(1000);
  } else if(b.type==='scene'){
    /* 非关键时刻不报时间：文字逐字错峰波动，代替一块静止的文本。
       v1136：时长按字数给，不再按档位给。一屏 20 个字和 40 个字
       本来就该停不一样久，这才叫「够读完一句」；
       档位不再是这里的变量（见文件上方 CAM_MODES 的说明）。 */
    setHud(null,null,null);
    stage(`<div class="stage center scene-stage">
      <div class="scene-text">${b.text}</div>
    </div>`);
    await wait(760+clamp(textLen(b.text)*47,0,600));
  } else if(b.type==='halftime'){
    setHud(45,b.score,null);
    /* 1205.0d 伤缺观战：你不在场上，喊不了中场这一嗓子 ——
       不给战术选择权（给了也改不了球队的基本盘踢法），
       只播一句旁观者视角的中场休息，然后直接进下半场。 */
    if(b.spectate){
      stage(`<div class="stage center ht-stage">
        <div class="half-badge">半场 ${b.score[0]}-${b.score[1]}</div>
        <div class="ht-coach-line">${b.text}</div>
      </div>`);
      await wait(1250);
      return;
    }
    /* 半场战术（v1135 改版）
       玩家的反馈很准：「不要显示几次关键处理、几次打成，这样的数据直给」。
       足球本该是感觉，不是报表。于是三件事一起改：
       ① 去掉「上半场 N 次关键处理 · M 次打成」这种统计行 ——
          比分牌上已经有 45 分钟的结果了，再列一遍数字只是噪音
       ② 选项不再写「10 次镜头 / -7% / +12%」，改成「镜头+ 成功率- 体能--」
          这种一把尺子的定性表达：玩家做的是战术选择，不是解方程
       ③ 选完也不再给「比常规多 2 次」的对比卡，只留教练一句话
       半场解锁条件保持原样（只有核心球员能改战术）。 */
    /* v1201.19：半场镜头整体放缓 —— 玩家要求「半场的延时稍长一点」。
       这里的 900/1500 是「半场只有一句话」时代的节奏，
       现在半场有比分徽标 + 标题 + 三个选项 + 每个选项两行注解，
       读完再点的时间明显更长，停顿跟着加。 */
    /* 半场改战术的解锁条件：核心球员。
       v1135：按玩家要求保持「只有核心球员能解锁」不变。
       判定用 G.roleId（球队给你的定位），这是唯一权威来源 ——
       之前写成 G.coachRole / matchState.plan.role，两个都不存在，
       等于永远判 false，核心球员也选不了。 */
    const isKeyPlayer=(G.roleId==='key');
    /* 非核心球员：跳过选择，直接按原战术进下半场。
       半场喊话是核心球员的特权（教练听你的），其余人没有这个话语权。 */
    if(!isKeyPlayer){
      matchState.tactic='normal';
      matchState.tacticInfo={nodes:8,succ:'±0',cost:'±0',name:'保持现状'};
      stage(`<div class="stage center ht-stage">
        <div class="half-badge">半场 ${b.score[0]}-${b.score[1]}</div>
        <div class="ht-coach-line">中场休息，你听着教练布置，没有说话的位置。</div>
      </div>`);
      await wait(1100);
      if(token!==matchToken) return;
      return;
    }
    /* 半场战术选择（v1201.26）：左三键 + 右共用说明区。
       玩家原话：「去掉上下三角与原点，加快节奏用红色按钮，保持现状用绿色，
                 保持耐心用蓝色，布局改成类似开始界面的左边三个按钮，
                 右边共用同一个解释区，并且此时把下面的跳过改为'确认'」。
       旧版一列三张横幅，每张前面一枚 ▲/●/▼，三张各写一遍三项标记；
       现在颜色承担语义（红=冒险 / 绿=维持 / 蓝=收着踢），
       说明区只开一块，点谁换谁。 */
    /* 1203.5 语义重做（玩家反馈）：加快节奏是「用体能换节奏」，
       成功率是双方共享的（互捅），不再是「我方成功率下降」的第二重代价。
       标记改用箭头，方向比 +/− 更直观。 */
    const TACTICS={
      tempo:{name:'加快节奏',lead:'用体能换节奏，压上去打对攻',
        body:'阵线整体前压、攻防转换加快。双方机会都变多也都更容易打成——比分容易变大，你的镜头也更多。代价只有一个：体能掉得最快，下一场会吃力。',
        marks:[['镜头','↑','up'],['双方成功率','↑','up'],['体能','↓↓','down2']]},
      normal:{name:'保持现状',lead:'照上半场继续',
        body:'不改站位与节奏，镜头、成功率、体能都维持上半场的水平。',
        marks:[['镜头','→','flat'],['双方成功率','→','flat'],['体能','→','flat']]},
      cautious:{name:'保持耐心',lead:'用节奏换体能，收着踢',
        body:'回收阵线、拖慢回合。双方机会都变少也都更难打成——比分容易变小，你的镜头会少。回报是体能省下来，双赛周下一场更有底气。',
        marks:[['镜头','↓','down'],['双方成功率','↓','down'],['体能','↑↑','up2']]}
    };
    stage(`<div class="stage center ht-stage">
      <div class="half-badge">半场 ${b.score[0]}-${b.score[1]}</div>
      <div class="ht-title">下半场怎么踢？<span class="ht-sub">你是核心球员，这一嗓子由你喊</span></div>
      <div class="ht-pick">
        <div class="ht-list">
          <button class="ht-btn" data-tac="tempo">加快节奏</button>
          <button class="ht-btn" data-tac="normal">保持现状</button>
          <button class="ht-btn" data-tac="cautious">保持耐心</button>
        </div>
        <div class="ht-desc" id="ht-desc"></div>
      </div>
    </div>`);
    let pick='normal';
    const desc=$('#ht-desc');
    const tacBtns=$$('.ht-btn');
    const setPick=id=>{
      pick=id;
      tacBtns.forEach(btn=>btn.classList.toggle('active',btn.dataset.tac===id));
      const t=TACTICS[id];
      desc.innerHTML=`<h4>${t.name}</h4>`
        +`<p class="ht-lead">${t.lead}</p>`
        +`<p class="ht-body">${t.body}</p>`
        +`<span class="ht-marks">${t.marks.map(([k,v,c])=>
            `<span>${k} <b class="${c}">${v}</b></span>`).join('')}</span>`;
    };
    tacBtns.forEach(btn=>{ btn.onclick=()=>setPick(btn.dataset.tac); });
    setPick('normal');
    /* 这一屏没有「跳过」可选 —— 下方的按钮变成「确认」，
       点它才把选择交出去（默认停在保持现状，一路确认也不会误改战术）。 */
    $('#btn-match-close').textContent='确认';
    const chosen=await new Promise(res=>{
      matchState.halfConfirm=()=>{
        matchState.halfConfirm=null;
        $('#btn-match-close').textContent='跳过';
        res(pick);
      };
    });
    matchState.tactic=chosen;
    /* 引擎仍按原来的三档参数跑，只是不再把这些数字摊给玩家看 */
    const TACTIC_PARAM={
      tempo:   {nodes:10,succ:'双方 +10%', cost:'体能 +22%',name:'加快节奏'},
      normal:  {nodes:8, succ:'双方 ±0',   cost:'体能 ±0',  name:'保持现状'},
      cautious:{nodes:6, succ:'双方 −10%', cost:'体能 −26%',name:'保持耐心'}
    };
    const info=TACTIC_PARAM[chosen]||TACTIC_PARAM.normal;
    matchState.tacticInfo={nodes:info.nodes,succ:info.succ,cost:info.cost,name:info.name};
    const coachLine=chosen==='tempo'?'「压上去，别怕丢球。」'
      :chosen==='cautious'?'「稳住，别急着往前送。」'
      :'「就这么踢。」';
    stage(`<div class="stage center ht-stage">
      <div class="half-badge">下半场 · ${info.name}</div>
      <div class="ht-coach-line">${coachLine}</div>
    </div>`);
    /* v1201.19：半场停顿加长（玩家原话「比赛半场的延时也稍长一点」）。
       1.5s 只够读一遍「下半场 · 加快节奏」+ 教练的那句话，
       而这两行是半场唯一的叙事。v1201.26 整体提速后收到 1.6s：
       这一屏是"确认之后"的转场，不是需要细读的战术页。 */
    await wait(1600);
    /* 切换到对应的下半场版本（评分/比分/事件全套） */
    if(chosen==='tempo' && matchState.m.altTempo){
      matchState.m=matchState.m.altTempo;
      return 'switch-tempo';
    }
    if(chosen==='cautious' && matchState.m.altCautious){
      matchState.m=matchState.m.altCautious;
      return 'switch-cautious';
    }
  } else if(b.type==='sub'){
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="scene-text warn-text">${b.text}</div>
    </div>`);
    await wait(1250);
  } else if(b.type==='bg'){
    /* 背景进攻（队友 / 对手）：v1201.2 改成和关键镜头同一套两段式。
       ------------------------------------------------------------
       旧实现是一句话 + 一个比分片：
         <div class="scene-text">队友在禁区弧顶起脚…</div>
         <div class="score-chip">1 - 0</div>
       玩家反馈「像过场动画」「只是哦，比分变了」。问题在两处：
         ① 铺垫和结果压在同一句话里，没有「等待」这个动作，
            所以进球没有揭晓感；
         ② 只有进球、没有射失，每次出现都必然改比分，
            于是「出现」本身不再意味着什么。

       现在：
         · 第 1 段只演情境 + 等待点（和 km-waiting 一样的三点呼吸）
         · 第 2 段才揭晓结果：
             进球     → 金色 km-outcome + 「进球」徽标 + 比分冲刺 + 闪光
             射失     → 中性色 km-outcome + 「被扑出 / 偏出」等，比分不动
             对手进球 → 红色，站在「被打进」的立场
       比分片只在进球时出现（射失没有比分可变），避免比分牌反复抖动。 */
    const isGoal=!b.near;
    const openMs=860+clamp(textLen(b.narrative)*38,0,420);
    /* v1201.13：停留时长跟着文案长度走，不再是一个固定值。
       旧值 1900 / 1400 是按「结果框只有一行、每句 12~14 字」配的。
       文案放宽到两行之后，最长的一句有 23 个汉字，1900ms 只够扫两眼 ——
       而玩家的阅读节奏差异很大，固定值无论取多少都会有人嫌快或嫌慢。
       这里按字数递推：基础时长 + 每多一个字加一点，
       并给一个上限，避免极长的句子把比赛节奏拖垮。
         进球：1280 + 字数×34，封顶 2300（进球值得多停）
         其余： 980 + 字数×34，封顶 1850
       v1201.26 整体再收 15%（玩家原话「镜头之间的延时降低一点」）：
       23 字的结果句 → 进球 2062ms / 其余 1762ms，两行仍读得完；
       短句（13 字）→ 1722 / 1422，比原来快 300ms 左右。 */
    const ocLen=textLen(b.outcome||'');
    const resultMs=isGoal
      ?Math.min(2300,1280+ocLen*34)
      :Math.min(1850,980+ocLen*34);

    /* v1201.3 时序修正：第 1 段（铺垫）绝不能推新比分。
       旧实现在 stage() 之前就 setHud(b.minute, b.score) ——
       而 b.score 在引擎里早就 +1 了，于是玩家的观感是
       「比分先变了，然后才弹出事件」，进球失去揭晓感。
       现在：铺垫段比分传 null（setHud 内部对 null 是跳过，牌面保持上一拍），
             结果揭晓之后才推新比分。 */
    /* 等待文案按「谁在进攻」定语气，不按「是否进球」——
       后者在铺垫阶段还没揭晓，用它等于提前剧透。
       v1201.4 修正：旧实现写的是 isGoal?'危险…':'看看这脚…'，
       于是「队友进球」这一拍显示「危险…」—— 队友进球对我方是好事，
       说危险完全反了。现在只分立场：对手进攻才是危险，队友进攻是机会。 */
    /* v1201.17：删掉「队友进攻 / 对手进攻」那枚方向签，分钟回到居中。
       玩家原话：「这个队友进攻和对手进攻其实可以去掉了，因为结果的颜色
                 可以很好区分，时间还是要居中」。
       这枚签是 v1201.2 补的「铺垫阶段不剧透」说明，但铺垫文案本身已经
       写了是谁在进攻，签只是复述；真正区分双方的是结果框底色
       （青=队友 / 红=对手 / 中性=射失）。删掉之后背景镜头与关键镜头
       版式完全一致，也顺带把这一拍的高度又降下来 ——
       之前「行数多就出滚动条」的根源正是它多占的那一行。 */
    const waitText=b.side===1?'危险…':'机会来了…';
    /* 1204.8c：铺垫段不推评分 —— b.rating 已含本拍成败加减，
       先跳评分等于剧透结果。只推分钟，评分等结果落定再确认。 */
    setHud(b.minute,null,null);
    /* 1205.2：还没登场时在分钟旁挂一枚「替补席」签。
       第 7 问的另一半是「玩家不知道自己此刻在不在场上」——
       文案换成替补席视角之后，再用一枚明确的身份签把状态钉死，
       登场那一拍（benchOn）之后签自动消失。
       已被换下（offPitch 且非 preOn）沿用原文案，不加签：
       那种情况玩家刚刚亲眼看过换人牌，不需要再提示一次。 */
    const benchTag=b.preOn?'<span class="bench-tag">替补席</span>':'';
    stage(`<div class="stage key-stage">
      <div class="key-moment" id="km">
        <div class="km-minute">${b.minute}'${benchTag}</div>
        <div class="km-narr">${b.narrative}</div>
        <div class="km-waiting"><span class="waiting"><i></i><i></i><i></i></span><span>${waitText}</span></div>
        <div class="km-outcome-slot"></div>
      </div>
    </div>`);
    await wait(openMs);
    if(token!==matchToken) return;

    const km=$('#km');
    const waitRow=km && km.querySelector('.km-waiting');
    if(waitRow) waitRow.remove();
    const slot=km && km.querySelector('.km-outcome-slot');
    /* 结果配色（v1201.6 定稿，四色互斥 + 无闪光）：
         自己进球 → 金（--sun）
         自己助攻 → 绿（--lime）
         队友进球 → 青（--cyan）
         对手进球 → 红（--comic-red）
       射失统一中性色：它既不是好事也不是坏事，给颜色会让玩家误判局势。 */
    const cls=isGoal?(b.side===1?'bg-conceded':'bg-scored'):'bg-missed';
    const badge=isGoal?(b.side===1?'失球':'队友进球'):'';
    if(slot){
      /* 胶囊只装事件名（v1201.25）。
         玩家原话：「胶囊里的比分太小了，且不必要（上面已经有记分牌了），
                   去掉比分，但是把胶囊的标签字放大一点」。
         旧版一颗胶囊两段：左段事件名、右段比分。比分在这里是第三种重复
         （顶部记分牌 + 结果框底色已经说清楚了），而且 15px 的数字
         压在 10px 的标签旁边，主次正好反了。删掉之后标签升到 13px，
         胶囊也短了一截，不再横着占掉半个框顶。 */
      const hasChip=!!badge;
      slot.innerHTML=`<div class="km-outcome ${cls}${hasChip?'':' no-chip'}">`
        +(hasChip
          ? `<span class="km-chip"><span class="chip-k">${badge}</span></span>`
          : '')
        +`<span>${b.outcome}</span>`
        +`</div>`;
    }
    /* v1201.6：不再挂任何闪光类。
       底色已经把「谁进的」讲清楚了（自己金 / 队友青 / 对手红），
       再叠一层 drop-shadow 脉冲，光晕会漫出结果框、和比分数字抢注意力。
       结果框只保留一次弹入（goalSlam / outcomeSlam），画面安静。
       随之而去的是旧版「队友进球用金色脉冲」那套同色系节奏区分 ——
       现在四个事件四个色相，不需要再用节奏暗示主次。 */
    /* v1201.10：HUD 记分牌的更新推迟到徽章弹完之后。
       玩家原话：「上边的比分比动画出来的早，应该等结果动画出来之后才改上面的记分牌。」
       旧实现是「插完 HTML 立刻 setHud」，徽章虽然带着 680ms 的入场动画
       （.58s + .1s 延迟），但上面的比分是当帧就变的 ——
       于是观感是「数字先跳，徽章后弹」，揭晓感被拆成两拍。
       现在把比分单独延后到徽章基本落定，分钟数/评分仍即时更新 ——
       那两项不是这段动画的主角，跟着等只会让整块镜头僵住。

       v1201.17 把 700ms 提到 1100ms（玩家复测：「实测依旧有类似问题」）。
       700 只比徽章标称总时长 680ms 多 20ms —— 而 CSS 动画的起跑点是
       「插入后第一次渲染机会」，主线程忙时会比 setTimeout 的时钟晚
       几十毫秒起跑，20ms 的余量根本挡不住，徽章还在弹、回调已经到了，
       问题原样复现。
       1100ms 留出 ~420ms 容错：动画哪怕晚起跑半帧到一帧也追不上；
       同时仍短于结果框最短停留 1500ms，比分在结果框还在屏上时就跳完，
       读起来还是「徽章落定 → 记分牌确认」同一拍，不会拖到下一个镜头。

       1204.8c：评分也加入同一条延迟纪律（用户：「看一眼评分就知道
       成功还是失败」）。b.rating 含本拍成败加减，即时推=剧透；
       现在与比分同拍（1100ms）确认，分钟仍即时。 */
    setHud(b.minute,null,null);
    hudRatingAfter(b.rating,1100);
    if(isGoal) hudScoreAfter(b.score,1100);
    await wait(resultMs);
  } else if(b.type==='incident'){
    /* 1205.17 C3 · 比赛意外（红牌/乌龙/绝杀叙事，drama/brutal 专属）。
       单段式：意外是「已经发生的事实」，没有成败判定，不需要
       铺垫→等待→揭晓的两段结构（那是给「你的处理」用的）。
       配色按立场：我方受害（红牌/乌龙/被绝杀）→ 红；
       对手受害（对方红牌/对方乌龙/我方绝杀）→ 青。
       乌龙改比分：与 bg 进球同一条纪律 —— hudScoreAfter(1100)
       等徽章落定再推记分牌；红牌/绝杀不改比分，不推。 */
    const bad=b.kind==='red'?b.side===0
      :b.kind==='ownGoal'?b.ogSide===0
      :b.side===1;   /* lateWin：side=胜方，对手赢=被绝杀=坏事 */
    const badge=b.kind==='red'?'红牌':b.kind==='ownGoal'?'乌龙球':(b.side===0?'绝杀':'被绝杀');
    const ms=Math.min(2400,1200+textLen(b.text||'')*34);
    stage(`<div class="stage key-stage">
      <div class="key-moment" id="km">
        <div class="km-minute">${b.minute}'</div>
        <div class="km-narr">${b.text}</div>
        <div class="km-outcome-slot"></div>
      </div>
    </div>`);
    const slot=$('#km') && $('#km').querySelector('.km-outcome-slot');
    if(slot){
      slot.innerHTML=`<div class="km-outcome ${bad?'bg-conceded':'bg-scored'}">`
        +`<span class="km-chip"><span class="chip-k">${badge}</span></span>`
        +`</div>`;
    }
    setHud(b.minute,null,null);
    if(b.kind==='ownGoal') hudScoreAfter(b.score,1100);
    await wait(ms);
  } else if(b.type==='key'){
    setHud(b.minute,null,null);
    /* 关键镜头：铺垫 780ms；结果停留按字数给（见 tGoal）。
       v1201.26 把整场节奏加快约 15% —— 玩家原话「镜头之间的延时降低一点」。
       v1136：这几个数是固定值，不随档位缩放。
       旧版 key 档把铺垫砍到 420ms、结果砍到 950ms —— 那不是在「省镜头」，
       是在加速播放，读文字的人根本跟不上。档位要省时间就少播几拍，
       不该让留下的每一拍都变得仓促。 */
    const tOpen=780;
    /* v1201.13：结果停留时长也跟文案字数走（和 bg 分支同一套口径）。
       旧值是 1900 / 1500 的固定数，是按「一行、12~14 字」配的；
       v1201.26 的系数收紧到 1280+34n / 980+34n，比上一版快 15%；
       文案放宽到两行之后最长的一句有 23 字，固定值读不完。
       goal/assist 多留一点（进球与助攻是本场的高光）。 */
    const kcLen=textLen(b.outcome||'');
    const tGoal=(b.highlight==='goal'||b.highlight==='assist')
      ?Math.min(2300,1280+kcLen*34)
      :Math.min(1850,980+kcLen*34);
    stage(`<div class="stage key-stage">
      <div class="key-moment" id="km">
        <div class="km-minute">${b.minute}'</div>
        <div class="km-narr">${b.narrative}</div>
        <div class="km-waiting"><span class="waiting"><i></i><i></i><i></i></span><span>等待结果…</span></div>
        <div class="km-outcome-slot"></div>
      </div>
    </div>`);
    await wait(tOpen);           /* 铺垫不用太长，够读完一句就够 */
    if(token!==matchToken) return;

    const km=$('#km');
    const waitRow=km && km.querySelector('.km-waiting');
    if(waitRow) waitRow.remove();
    /* v1201.19：补上 conceded（自己的失误导致失球）。
       引擎里「防守被过」这条会真的丢球（后卫/边后卫/中场的 defend），
       但以前没有设 highlight，UI 落进 'good' 默认分支 ——
       绿框 + 没有徽标 + 比分即时跳，而文案写着「对手攻入一球」。
       这是「表述和画面对不上」最严重的一处，现在给了独立语义。 */
    const cls=b.highlight==='goal'?'goal':b.highlight==='assist'?'assist'
      :b.highlight==='block'?'block'
      :b.highlight==='conceded'?'bg-conceded'
      :b.highlight==='bad'?'bad':'good';
    /* v1201.6：bad 补上徽标「失误」。
       它原来是空字符串 —— 因为旧版 bad 是实心红，红本身就在喊「出事了」，
       不需要额外标签。现在 bad 变成橙色，橙是「警示」而不是「灾祸」，
       同一屏里还有真正的红色（对手进球），不就着标签说明，
       玩家会以为橙框也是某种失球。 */
    const badge=b.highlight==='goal'?'进球':b.highlight==='assist'?'助攻'
      :b.highlight==='block'?'关键防守'
      :b.highlight==='conceded'?'失球'
      :b.highlight==='bad'?'失误':'';
    const slot=km && km.querySelector('.km-outcome-slot');
    /* scoreUp 的来龙去脉（v1201.10 引入，v1201.25 收窄职责）
       ------------------------------------------------------------
       最初它是「这一拍要不要弹比分徽章」的开关：自己进球/助攻也弹，
       因为旧实现只有背景进攻会弹，最该有存在感的一拍反而是空的。
       胶囊去掉比分之后（v1201.25），它只剩一个用途：
       **告诉 HUD「这一拍比分变了，要等结果动画落定再推记分牌」**。
       关键防守、失误不改比分，所以不在此列。 */
    const scoreUp=(b.highlight==='goal'||b.highlight==='assist'||b.highlight==='conceded');
    if(slot){
      /* v1201.25：胶囊里只留事件名，比分交给上面的记分牌。 */
      const hasChip=!!badge;
      slot.innerHTML=`<div class="km-outcome ${cls}${hasChip?'':' no-chip'}">`
        +((hasChip)
          ? `<span class="km-chip"><span class="chip-k">${badge}</span></span>`
          : '')
        +`<span>${b.outcome}</span>`
        +`</div>`;
    }
    /* v1201.6：自己进球的 .flash-goal / 助攻 .flash-assist / 扑救（已随门将移除）
       也一并取消。四个事件现在各有专属底色（金 / 绿 / 浅青），
       底色本身就是最强的辨识信号，不需要再来一次发光强调。
       —— 而且旧版这边闪金、队友进球那边也闪金（同级），
       恰好是玩家最初抱怨「都发金光，分不清」的来源之一。 */
    /* v1201.10：同上一条 —— 有比分徽章的分支，HUD 比分等徽章弹完再改。
       没有徽章的分支（射失/扑救/失误）不存在"谁先谁后"，即时更新即可。
       v1201.17：700 → 1100，理由同 bg 分支 —— 700 只比徽章标称 680ms
       多 20ms，动画起跑晚几十毫秒就会被回调反超，玩家实测仍能撞见
       「记分牌先跳」。1100 留足容错，且仍 < tGoal 最短 1500ms。
       1204.8c：评分一律延迟到结果落定（hudRatingAfter）——
       b.rating 含本拍成败加减，即时推等于用评分剧透结果。
       射失/失误分支比分没变，即时推比分无害，评分仍走延迟。 */
    if(scoreUp){
      setHud(b.minute,null,null);
      hudScoreAfter(b.score,1100);
    }else{
      setHud(b.minute,b.score,null);
    }
    hudRatingAfter(b.rating,1100);
    /* 结果停留时间已由 tGoal 统一给出（进球/助攻 1900ms，其余 1500ms），
       与档位无关。 */
    await wait(tGoal);
  }
}

function renderNotPlayed(m){
  const fx=matchState.fx;
  const home=fx.home?myClubName(G):fx.opp;
  const away=fx.home?fx.opp:myClubName(G);
  $('#match-hud').classList.add('hud-hidden');
  setHud(m.minutes||90,m.score,6.0);
  /* 杯赛轮休：球队照样踢，胜负决定晋级与否 —— 必须说清楚 */
  const cup=m.cupId?cupOutcomeText(m):null;
  /* 1205.0c：伤缺与轮休/未登场区分 —— 玩家要知道「为什么没上、还缺几周」 */
  const kicker=m.injured
    ?`你因伤缺阵（还剩 ${m.injuryWeeks||0} 周）—— 球队没有你也照常踢`
    :(m.rested?'本场你轮休，没有登场':'本场比赛你并未上场');
  stage(`<div class="stage center">
    ${cup?`<div class="cup-kicker">${m.cupName} · ${m.cupRound}</div>`:''}
    <div class="result-kicker">${kicker}</div>
    <div class="final-score">${m.score[0]} : ${m.score[1]}</div>
    <div class="final-teams">${home} <span>vs</span> ${away}</div>
    ${cup?`<div class="cup-outcome ${cup.cls}">${cup.txt}</div>`:''}
    <div class="result-sub">${m.win?'球队取胜':m.draw?'双方战平':'球队失利'}${m.rested?' · 体能已完整恢复':''}</div>
    <div class="final-note">${m.injured?'伤缺不计入场均评分 · 训练照常':'未登场不计入场均评分'}</div>
  </div>`);
}
/* 杯赛终场的一句话结论：晋级 / 出局 / 夺冠，含加时点球说明 */
function cupOutcomeText(m){
  const win=m.penalties?!!m.penWin:(m.score[0]>m.score[1]);
  const how=m.penalties?`点球 ${m.penalties.score[0]}-${m.penalties.score[1]}`
    :(m.extraTime?'加时决胜':'');
  const st=cupState(m.cupId,G);
  if(st&&st.won) return {txt:`${m.cupName}冠军！`,cls:'won'};
  return win
    ? {txt:`晋级下一轮${how?' · '+how:''}`,cls:'win'}
    : {txt:`${m.cupRound}出局${how?' · '+how:''}`,cls:'lose'};
}

/* ============================================================
   1205.15 B1 · 赛后「状态与机会」对账卡（纯 UI，零引擎改动）
   ------------------------------------------------------------
   病因（v14 B1，L3 取证）：m.form / m.xg 引擎一直在算（engine.js
   simMatch 返回对象），UI 零消费 —— 玩家看到 0 球 5.4 分，不知道
   是「没机会」还是「有机会没抓住」，随机性没有被翻译成足球语言。
   ------------------------------------------------------------
   【口径裁定（取证探针 tools/_probe-b1-120515.js，912 场 stable 实测）】
   · m.xg 是**球队级**期望进球，不是个人 xG：
     球队进球/球队xG 均值 1.050；个人进球/球队xG 均值仅 0.204。
     v14 原文「本场机会 1.8:0.7，你打进 0 球」若按个人口径对账，
     几乎每场都会触发「机会没兑现」—— 文案沦为噪音（纪律 15：
     旧报告是线索不是工单）。对账行改为**球队机会 vs 全队进球**，
     个人发挥由 form 档位解释。个人预期 persXG 不在返回对象里，
     取它要动引擎，与 B1「0 个引擎变量」冲突，本批不做。
   · form 是**当场状态**不是能力：只报档位不报小数（避免刷数值），
     文案禁止「实力下降」类措辞（v14 fail 条款）。
   · 加时赛：cupExtraTime 改写 m.score/m.goals 但**不改 m.xg**
     （xg 仍是 90 分钟口径）—— 对账必须扣回加时进球，否则口径错配。
   · 伤缺观战（spectateResult）的 form:1 是占位值 —— 对账卡只进
     renderFinal（played 场次），伤缺/轮休路径不加，不编造状态。
   ------------------------------------------------------------
   实测分布（探针，stable 3身份×2seed×4季）：
     火热 5.8% / 不错 23.5% / 正常 37.9% / 低迷 26.8% / 消失 6.0%
     （brutal 两端 14.0% / 12.1% —— varMul 1.5 只放大偏离，均值仍锚 1）
   ============================================================ */
/* form 五档：边界与 v14 报告逐字一致 —— 火热 >1.5 / 不错 [1.15,1.5] /
   正常 [0.85,1.15) / 低迷 [0.5,0.85) / 消失 <0.5。
   纯函数、零 RNG。非法输入返回 null（调用方整块隐藏，不编造）。 */
function formBandOf(f){
  if(typeof f!=='number'||!isFinite(f)||f<=0) return null;
  if(f>1.5)  return {id:'hot', name:'状态火热', note:'这一场你的每一次触球都在点上'};
  if(f>=1.15)return {id:'good',name:'状态不错', note:'你的发挥在正常水平之上'};
  if(f>=0.85)return {id:'norm',name:'状态正常', note:'你的发挥就在正常水平'};
  if(f>=0.5) return {id:'cold',name:'状态低迷', note:'这一场你的发挥打了折扣 —— 是当场状态，不是能力'};
  return {id:'gone',name:'近乎消失',note:'这一场你几乎没踢出自己的水平 —— 是当场状态，不是能力'};
}
/* matchLog 写入用：form/xg 字段兜底（旧对象/异常值一律 null，不编造）。
   xg 存**原始浮点**（渲染时才 toFixed），与 legacy.parts 同一铁律。 */
function logFormOf(m){ return (m&&typeof m.form==='number'&&isFinite(m.form)&&m.form>0)?m.form:null; }
function logXgOf(m){
  if(!m||!m.xg) return null;
  const a=m.xg.my, b=m.xg.opp;
  if(typeof a!=='number'||typeof b!=='number'||!isFinite(a)||!isFinite(b)||a<=0||b<=0) return null;
  return {my:a,opp:b};
}
/* matchLog 上限：12 → 38（一季联赛轮次）。生涯页逐季表已覆盖长线，
   这里只服务「本赛季逐场」与连续状态窗（>=3 场判定需要足够窗口）。 */
const MATCH_LOG_CAP=38;
/* 终场对账卡 HTML（纯读 m，零 RNG，同一 m 重复渲染逐字一致）。
   缺 form/xg（老档/异常）→ 返回空串，整块隐藏。 */
function reconcileCardHtml(m){
  if(!m||!m.played) return '';
  const fb=formBandOf(m.form);
  const xg=logXgOf(m);
  if(!fb&&!xg) return '';
  let html='<div class="recon-card">';
  if(fb){
    html+=`<div class="recon-form ${fb.id}"><b>${fb.name}</b><span>${fb.note}</span></div>`;
  }
  if(xg){
    /* 加时扣回：xg 是 90 分钟口径，score 可能含加时球（cupExtraTime） */
    const et=m.extraTime&&Array.isArray(m.extraTime.goals)?m.extraTime.goals:[0,0];
    const my90=m.score[0]-(et[0]||0), opp90=m.score[1]-(et[1]||0);
    const dMy=my90-xg.my, dOpp=opp90-xg.opp;
    /* 浮点护栏：1−1.4 = −0.4000000000000001（比 −0.4 更负），
       裸比较会在 ±1 边界把「差 0.4」误判成「差 ≥1」。
       阈值绝对值放宽 1e-9：under = ≤−1−eps / over = ≥1+eps。
       xg 展示只保留 1 位小数，但存的是原始浮点，减法必须带容差。 */
    const over=v=>v>=1+1e-9, under=v=>v<=-1-1e-9;
    let verdict='';
    if(under(dMy)) verdict='机会没兑现 —— 不是没机会，是没抓住';
    else if(over(dMy)) verdict='超水平兑现 —— 机会不多，但你们抓住了';
    else if(over(dOpp)) verdict='对手把有限的机会全抓住了 —— 输在效率，不在机会';
    else if(under(dOpp)) verdict='对手也没抓住机会 —— 这场双方都在浪费';
    else verdict='比分与机会基本相称';
    const etNote=(et[0]||et[1])?'（90 分钟口径，不含加时）':'';
    html+=`<div class="recon-xg"><b>本场机会 ${xg.my.toFixed(1)} : ${xg.opp.toFixed(1)}</b>`
      +`<span>全队打进 ${my90} : ${opp90} 球${etNote} —— ${verdict}</span></div>`;
    /* 个人产量一行：只报事实（球/助/分钟），不伪造个人 xG */
    html+=`<div class="recon-pers">你个人 ${m.goals} 球 ${m.assists} 助 · ${m.minutes} 分钟`
      +(m.minutes<60?'（出场时间有限，产量按分钟折算看）':'')+'</div>';
  }
  html+='</div>';
  return html;
}
/* 连续状态窗（现状面板）：从 matchLog 尾部往前数**连续**低迷场次。
   只数 played 且带 form 的场次；遇到非低迷/缺字段即停（不编造）。
   纯读、零 RNG。返回 {n,band} —— n>=3 才值得提示（v14 门槛）。 */
function formStreakOf(g){
  const gg=g||G;
  const log=(gg&&Array.isArray(gg.matchLog))?gg.matchLog:[];
  let n=0;
  for(let i=log.length-1;i>=0;i--){
    const h=log[i];
    if(!h||h.played===false) break;
    const f=logFormOf(h);
    if(f==null) break;
    if(f>=0.85) break;          /* 正常及以上 → 连续低迷中断 */
    n++;
  }
  return n;
}

/* ============================================================
   1205.16 B2 · 关键战后果展示（终场卡 / 过场行 / 现状面板）
   ------------------------------------------------------------
   文案单一来源在引擎（settleKeyMatch → eventsLog）。UI 这里**只读回**，
   不另写一份措辞 —— 与 1205.4 F1「coachNewsText 单一来源」同一条纪律。
   全部纯读、零 RNG：不掷骰、不改状态，同一份账本重复渲染逐字一致。
   ============================================================ */
/* 从大事记账本读回「这一轮的关键战后果」（新闻 + 管理层反应）。
   roundNo 缺省 = 不匹配（返回 null），不猜轮次。
   只认 type='keyMatch' 且 season/round 对得上的条目；管理层反应是
   同季同轮的 type='board' 条目（引擎在新闻之后紧接着写）。 */
function keyConsequenceOf(g,roundNo){
  const gg=g||G;
  if(!gg||typeof roundNo!=='number') return null;
  const log=Array.isArray(gg.eventsLog)?gg.eventsLog:[];
  let news=null;
  for(let i=log.length-1;i>=0;i--){
    const e=log[i];
    if(e&&e.type==='keyMatch'&&e.season===gg.season&&e.round===roundNo){ news=e; break; }
  }
  if(!news) return null;
  let board='';
  for(let i=log.length-1;i>=0;i--){
    const e=log[i];
    if(e&&e.type==='board'&&e.season===gg.season&&e.round===roundNo){ board=e.text; break; }
  }
  return {text:news.text,board,round:roundNo};
}
/* 终场卡内的关键战后果块（纯函数，零 RNG）。
   无后果 → 空串（普通比赛/老档不占版面，不编造）。
   配色：新闻行按关键战分量用酒红标签（与赛程格 key 打标同语言），
   管理层行用琥珀（与既有 .sim-row.board 同色）。 */
function keyConsequenceHtml(kn){
  if(!kn||!kn.text) return '';
  let html='<div class="keyc-card">'
    +`<div class="keyc-news"><b>关键战后果</b><span>${kn.text}</span></div>`;
  if(kn.board) html+=`<div class="keyc-board"><b>管理层</b><span>${kn.board}</span></div>`;
  html+='</div>';
  return html;
}
/* 现状面板：最近一场关键战后果（纯读账本尾部，零 RNG）。
   只显示**本赛季**最后一条 keyMatch —— 跨季不追溯（那是历史，
   生涯大事记里永久可回看）。无记录 → 整块隐藏。 */
function renderKeyConsequence(){
  const box=$('#st-keyc');
  if(!box||!G) return;
  const log=Array.isArray(G.eventsLog)?G.eventsLog:[];
  /* 只读 keyMatch（新闻），不读 board —— 管理层反应在终场卡与过场行
     已经播过，现状面板再挂一条会把「最近一场」挤成两行读不完。 */
  let last=null;
  for(let i=log.length-1;i>=0;i--){
    const e=log[i];
    if(e&&e.type==='keyMatch'&&e.season===G.season){ last=e; break; }
  }
  if(!last){ box.style.display='none'; return; }
  box.style.display='';
  /* 只写两个子节点的 textContent，**不清空 box.innerHTML** ——
     子节点是 index.html 里的静态容器（与 #st-form 同范式），
     清掉会让后续渲染拿到失效引用。textContent 也天然免注入。 */
  const hd=$('#st-keyc-head'), nt=$('#st-keyc-note');
  if(hd) hd.textContent=`第 ${last.round} 轮 · 关键战后果`;
  if(nt) nt.textContent=last.text;
}

function renderFinal(m){
  const fx=matchState.fx;
  const home=fx.home?myClubName(G):fx.opp;
  const away=fx.home?fx.opp:myClubName(G);
  /* 杯赛：胜负以「最终晋级方」为准（点球赢了但比分是平局，不能显示"平"）
     1203.11：决赛赢了写「夺冠」—— 后面没有下一轮了，说晋级是错的。 */
  const cupWin=m.penalties?!!m.penWin:null;
  const win=cupWin!==null?cupWin:m.win;
  const cupSt=m.cupId?cupState(m.cupId,G):null;
  const champion=!!(cupSt&&cupSt.won);
  const res=m.cupId?(champion?'夺冠':(win?'晋级':'出局')):(m.win?'胜':m.draw?'平':'负');
  const defensive=`<div class="fg-item"><b>${m.tackles}</b><span>关键防守</span></div>`;
  const extra=[
    ...(matchState.unl||[]).filter(u=>u&&u.name).map(u=>`成就解锁：${u.name}`)
  ];
  const cup=m.cupId?cupOutcomeText(m):null;
  /* 1205.16 B2：关键战后果展示（新闻 + 管理层反应）。
     文案由引擎 settleKeyMatch 在结算时生成并写入 eventsLog，
     这里从账本尾部**读回**同一条（不另写一份措辞，零 RNG）。
     伤缺观战/未登场路径不挂 —— 那些走 renderSpectateFinal /
     renderNotPlayed，你没有出场，后果不该摆成你的个人镜头。 */
  const kn=keyConsequenceOf(G,matchState.roundNo);
  /* 全场结束：顶部 HUD（时间/比分/评分）向上收起，只展示下方数据汇总 */
  $('#match-hud').classList.add('hud-hidden');
  setHud(m.minutes>90?120:90,m.score,m.rating);
  stage(`<div class="stage center">
    <div class="final-card ${win?'win':(m.cupId?'loss':(m.draw?'draw':'loss'))}">
      ${m.cupId?`<div class="cup-kicker">${m.cupName} · ${m.cupRound}</div>`:''}
      <div class="result-kicker">${m.cupId?'杯赛结束':'全场结束'} · ${res}${m.motm?' · 全场最佳':''}</div>
      <div class="final-score">${m.score[0]} : ${m.score[1]}</div>
      ${m.penalties?`<div class="final-pens">点球 ${m.penalties.score[0]} - ${m.penalties.score[1]}</div>`
        :(m.extraTime?`<div class="final-pens">加时决胜</div>`:'')}
      <div class="final-teams">${home} <span>vs</span> ${away}</div>
      ${cup?`<div class="cup-outcome ${cup.cls}">${cup.txt}</div>`:''}
      <div class="final-grid">
        <div class="fg-item hot"><b>${m.rating.toFixed(1)}</b><span>评分</span></div>
        <div class="fg-item"><b>${m.minutes}</b><span>分钟</span></div>
        <div class="fg-item"><b>${m.goals}</b><span>进球</span></div>
        <div class="fg-item"><b>${m.assists}</b><span>助攻</span></div>
        <div class="fg-item"><b>${m.keyPasses}</b><span>关键传球</span></div>
        ${defensive}
      </div>
      ${m.subbed?`<div class="final-note">第 ${m.subMinute} 分钟被换下</div>`
        :m.starter?'':`<div class="final-note">第 ${m.onMinute} 分钟替补登场</div>`}
      ${reconcileCardHtml(m)}
      ${keyConsequenceHtml(kn)}
      ${extra.length?`<div class="final-extra">${extra.join('<br>')}</div>`:''}
    </div>
  </div>`);
}

function finishPlayback(){
  if(matchState){ matchState.playing=false; matchState.halfConfirm=null; }
  $('#btn-match-close').textContent='继续';
}

function skipMatchPlayback(){
  if(!matchState) return;
  matchToken++;
  matchState.halfConfirm=null;   /* 半场未确认就跳过：别让确认按钮留下悬挂回调 */
  const m=matchState.m;
  /* 跳过时未做半场选择 → 默认「围绕战术」 */
  if(!matchState.tactic) matchState.tactic='normal';
  if(m.spectate) renderSpectateFinal(m);
  else if(m.played) renderFinal(m); else renderNotPlayed(m);
  finishPlayback();
}

function closeMatchLayer(){
  matchToken++;
  /* 结算：matchState.m 此刻指向玩家实际选择的版本（半场可能切过自由发挥） */
  let leagueDone=null;
  if(pendingSettle && matchState){
    settleMatchWith(matchState.m, pendingSettle.daysTrained, pendingSettle.fx, pendingSettle.roundNo, pendingSettle.km);
    /* 1203.10：记下这是联赛转播刚播完 —— 关层后要回日历点亮周日休息日。
       赛季结算/退役那类纯文字层没有 pendingSettle，leagueDone 保持 null。 */
    leagueDone={roundNo:pendingSettle.roundNo,
      double:pendingSettle.double!==false,
      weekNo:pendingSettle.weekNo!=null?pendingSettle.weekNo:pendingSettle.roundNo};
    pendingSettle=null;
  }
  /* 1203 Phase C：杯赛转播播完 → 接着踢本周的联赛。
     杯赛数据已在 cupPlayWeek 里入账，这里只做提示 + 续接。 */
  const cupDone=pendingCupSettle;
  pendingCupSettle=null;
  /* 1203.10：续播要用的「本周快照」。杯赛结算会推进 roundIdx、
     联赛结算会推进 viewRound，事后再问 isDoubleWeekNow 拿到的是下一周。
     杯赛这一路：pendingCupSettle 里带着开播时锁定的 double/weekNo；
     联赛这一路：playMatch 里锁进 pendingSettle（见该处）。 */
  const weekSnap=cupDone
    ?{double:cupDone.double!==false,weekNo:cupDone.weekNo!=null?cupDone.weekNo:viewRound+1,
      shield:!!cupDone.shield}
    :(leagueDone||{double:false,weekNo:viewRound});
  matchState=null;
  $('#match-layer').classList.remove('show');
  $('#match-hud').style.display='none';
  $('#btn-match-close').textContent='继续';
  /* 比赛真正结束（玩家点掉结果画面）才刷新主界面数据 */
  renderAll();
  if(cupDone){
    afterCupSettled(cupDone.r);
    /* 1203.9：杯赛结束后不再停住 —— 从杯赛日后一天（周四）续播
       训练日历到联赛日，恢复已在 cupPlayWeek 入账。
       玩家原话：「杯赛结束后，继续从杯赛日后一天开始动画，到比赛日」。 */
    if(viewRound<fixtures.length && !G.retired){
      const rec=cupDone.r.recovered||0;
      /* 1203.11：揭幕周（社区盾）踢完本周没有联赛了 —— 周六那场就是揭幕战，
         续播只点亮周日休息日收尾（autoMatch:false，本周已踢完）。
         恢复只补周日一天，文案跟着改；联赛第 1 轮属于下一周，
         玩家再点「继续」时才开练。 */
      if(weekSnap.shield){
        if(rec>0) setTimeout(()=>toast(`揭幕战踢完，休一天 · 体能 +${rec}`),700);
        const days=(G.trainPlan&&G.planRound===viewRound)?G.trainPlan.days:(G.trainDays||0);
        playTrainingCinematic(days,{autoMatch:false,
          resumeFrom:SHIELD_MATCH_DAY+1,shield:true,double:false,
          weekNo:weekSnap.weekNo,title:'揭幕周',onDone:()=>{ maybeShowReport(); }});
        return;
      }
      if(rec>0) setTimeout(()=>toast(`休整两天，腿上的酸劲褪了 · 体能 +${rec}`),700);
      const days=(G.trainPlan&&G.planRound===viewRound)?G.trainPlan.days:(G.trainDays||3);
      playTrainingCinematic(days,{autoMatch:true,
        resumeFrom:cupDone.resumeFrom!=null?cupDone.resumeFrom:CUP_MATCH_DAY+1,
        double:weekSnap.double,weekNo:weekSnap.weekNo});
    }
    return;
  }
  /* 1203.10：联赛（周六）播完 → 回日历点亮周日休息日收尾。
     玩家原话：「这套动画也应该应用于比赛日……应该停在周六比赛，
     比完赛还有一个休息日」。autoMatch:false —— 本周已踢完，不能再开打。 */
  if(leagueDone && G && !G.retired){
    /* trainPlan 本身不带轮次，轮次记在 G.planRound；
       联赛结算已把 viewRound 推进，所以用 leagueDone.roundNo-1 反查。 */
    const days=(G.trainPlan&&G.planRound===leagueDone.roundNo-1)
      ?G.trainPlan.days:(G.trainDays||0);
    playTrainingCinematic(days,{autoMatch:false,resumeFrom:LEAGUE_MATCH_DAY+1,
      double:weekSnap.double,weekNo:weekSnap.weekNo,onDone:()=>{ maybeShowReport(); }});
    return;
  }
  /* 月末结算：关掉比赛层后弹成长报告 */
  setTimeout(()=>{ maybeShowReport(); },160);
}

/* 赛季结算 / 退役等普通文字层 */
function showMatchLayer(lines,title){
  matchToken++;
  matchState=null;
  $('#match-title').textContent=title||'';
  $('#match-hud').style.display='none';
  const body=$('#match-lines');
  body.innerHTML=lines.map((l,i)=>`<div class="mline" style="animation-delay:${i*0.08}s">${l}</div>`).join('');
  body.scrollTop=0;
  $('#match-layer').classList.add('show');
  $('#btn-match-close').textContent='继续';
}

/* ---------- Toast ---------- */
function toast(msg){
  const t=$('#toast'); t.textContent=msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>t.classList.remove('show'),3200);
}

/* ============================================================
   训练过场动画
   v1131：改为「日历滚动」——一周 7 格，训练/休息只用一个图标区分，
   不再逐条播「今天练了什么」的文案，整周 1.4 秒翻完 + 一次成长摘要。
   旧版 6 秒/周，一季 38 周共 4 分钟纯等待，玩家必跳。
   ============================================================ */
/* 1203.10：旧的「训练/休息交替穿插」排布函数已删除 ——
   周日历现在由 cups.js 的 weekCalendar 统一生成（含周三杯赛日、
   周六联赛日、周日休息日，双赛周还要避开杯赛后一天），
   这里再留一份只排 train/rest 的旧逻辑只会误导后来人。 */

function trainCineToken(){ return trainCineToken.n=(trainCineToken.n||0)+1; }

/* 训练过场：一周日历（v1201.21 回到网格版）
   ------------------------------------------------------------
   玩家原话：
     「因为比赛日不能大过容器，因此不可能直接放大到比赛日的大小，
      那么你还是恢复成改为传送带之前的逻辑吧，然后把训练日的颜色
      改为对应训练科目的颜色，休息日的颜色改为背景的米白色。
      垂直居中，布局好看一点，别留大面积的空白」。

   传送带的收尾是死路：比赛日那一格再大也大不过它的容器，
   放大到面板宽度就已经被裁掉，做不出"无缝过渡"。
   所以回到「一排 7 格、逐格点亮」——它本来就够读，也没有过渡问题。

   这一版的三个改动：
     ① 训练日按当周科目上色（技术青 / 精神橙 / 身体绿），
        休息日是页面米白，比赛日是红 —— 三种日子三种色相；
     ② 面板只剩标题 + 一排格子，高度自适应（旧版写死 72vh 留一片空白）；
     ③ 节奏 330ms/天、比赛日 520ms，最后停一拍再进比赛。
   成长/体能的摘要仍然不回来（玩家在 v1201.19 明确说不需要）。 */
async function playTrainingCinematic(days,opts){
  opts=opts||{};
  const token=trainCineToken();
  const layer=$('#train-cine');
  const cal=$('#tc-cal');
  if(!layer||!cal) return;
  layer.classList.add('show');
  $('#ov-train').classList.remove('show');   /* 关闭训练面板，突出过场 */
  cal.innerHTML='';

  const cat=currentModule();
  /* 1203.10：续播时 viewRound 已推进，标题要沿用开播那一轮的轮次号 */
  const weekNo=(typeof opts.weekNo==='number')?opts.weekNo:(viewRound+1);
  /* 1203.11：揭幕周不写「第 1 轮」——社区盾在联赛第一轮之前。
     opts.title 可显式覆盖（续播时 shieldDone 已置 true，问不出来了）。 */
  const shieldTitle=(typeof opts.shield==='boolean')?opts.shield:shieldPending(G);
  const headTxt=opts.title||(shieldTitle?'揭幕周':`第 ${weekNo} 轮`);
  $('#tc-title').textContent=`${headTxt} · ${days>0?cat.name:'全周休整'}`;

  /* 1203.10：普通周与双赛周统一用真实 7 天周日历 ——
     周六固定联赛日、周日固定休息（赛后恢复）。
     双赛周：周一二五练 → 周三杯 → 周四恢复（杯赛后一天不练）→ 周六联赛 → 周日休。
     普通周：周一~周五训练/恢复穿插 → 周六联赛 → 周日休。
     动画停在比赛日开打，比完赛回来把周日休息日点亮收尾。 */
  const dbl=(typeof opts.double==='boolean')?opts.double:isDoubleWeekNow(G);
  /* 1203.11：揭幕周（社区盾）—— 周六是揭幕战而不是联赛日，
     本周只有一场比赛。续播时沿用开播锁定的 shield。 */
  const shield=(typeof opts.shield==='boolean')?opts.shield:shieldPending(G);
  const cells=[];
  /* 注意：不能叫 cal —— 外层 const cal 是日历容器 $('#tc-cal')，
     同名遮蔽会让 cal.appendChild 调到数组上，点「继续」直接抛错。 */
  const wcal=weekCalendar(G,days,dbl,shield);
  wcal.forEach(d=>{
    const c=document.createElement('div');
    let cls='resting';
    if(d.kind==='train'){ cls='training'; }
    else if(d.kind==='cup'){ cls='matchday cupday'; }
    else if(d.kind==='league'){ cls='matchday'; }
    c.className='tc-day-cell '+cls;
    if(d.kind==='train') c.dataset.line=cat.line;
    c.innerHTML=`<span class="tc-dc-label">${d.label}</span><span class="tc-dc-kind">${d.note}</span>`;
    cal.appendChild(c);
    cells.push({el:c,kind:d.kind==='cup'||d.kind==='league'?'match':d.kind,day:d.day,raw:d.kind});
  });

  /* 1203.9 分段续播：resumeFrom = 从哪一天（0-based）开始点亮。
     杯赛转播关闭后从杯赛日后一天（周四）续播；联赛转播关闭后
     从赛后一天（周日）续播 —— 之前的格子直接标记已亮，不重播；
     训练已在 doWeek 结算过，续播只走日历动画。 */
  const resumeFrom=(typeof opts.resumeFrom==='number')?opts.resumeFrom:0;
  if(resumeFrom>0){
    for(let i=0;i<cells.length&&cells[i].day<resumeFrom;i++) cells[i].el.classList.add('on');
  }

  /* 逐格点亮。330ms/天：260 读起来像加载条，330 才够看清
     「这天是练还是歇」；比赛日多停一拍（520ms）。
     双赛周播到杯赛日 → 收层开打杯赛，杯赛结束后 closeMatchLayer
     带 resumeFrom 回来续播到联赛日；
     普通周/双赛周播到联赛日 → 收层开打联赛，联赛结束后
     closeMatchLayer 带 resumeFrom 回来点亮周日休息日收尾。 */
  for(let i=0;i<cells.length;i++){
    if(token!==trainCineToken.n) return;
    if(cells[i].day<resumeFrom) continue;
    cells[i].el.classList.add('on');
    await wait(cells[i].kind==='match'?520:330);
    if(token!==trainCineToken.n) return;
    /* 1203.11：揭幕周的 dbl 是 false（只有一场比赛、不算双赛周），
       但周六那格是「揭幕战」——开打条件必须带上 shield，
       否则动画把揭幕战点亮了却不进场，整周直接播完。 */
    const canMatch=opts.autoMatch!==false && viewRound<fixtures.length
      && G && !G.retired && weekTrained(G);
    if((dbl||shield) && cells[i].raw==='cup' && canMatch){
      layer.classList.remove('show');
      /* 1205.2：playCupMatch 返回 false = 没走转播层、已直接结算完
         （伤缺/轮休/轮空/数据异常兜底）。旧版在这里无条件 return，
         把「转播关闭后 closeMatchLayer 续播到联赛日」当成了唯一续接路径 ——
         伤缺双赛周的杯赛没有转播，关层续播永远不会发生，
         周六联赛被整周跳过（玩家实测「周中比赛结束后停住」）。
         现在 false 时继续点亮后面的日子，走到联赛日照常开打；
         true 时仍交给 closeMatchLayer 带 resumeFrom 回来续播。 */
      if(playCupMatch(false)) return;
      continue;
    }
    if(cells[i].raw==='league' && canMatch){
      layer.classList.remove('show');
      playMatch(false);
      return;
    }
  }
  if(token!==trainCineToken.n) return;
  await wait(220);                            /* 停在整周亮起的画面上 */
  renderAll();
  layer.classList.remove('show');
  /* 1203.10：日历播完的回调（联赛播完回来点亮周日休息日后弹月报） */
  if(typeof opts.onDone==='function') opts.onDone();
}
