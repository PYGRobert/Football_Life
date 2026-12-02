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
let trainNature='basic';  /* 练习性质：basic / focus / intense */
let trainDays=3;          /* 本周训练天数选择 0~6 */
let trainPicks=[];        /* 专项 / 专精 手动选中的子项 */
let slotMode='load';      /* 存档槽面板模式：load=读取 / replace=替换或放弃 */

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
      settleMatchWith(matchState.m, ps.daysTrained, ps.fx, ps.roundNo);
    }
    if(G && G.saveSlot!=null) saveGame(G.saveSlot);
  });
});

/* ---------- 面板开关 ---------- */
function bindPanels(){
  $$('.tile[data-panel]').forEach(t=>{ t.onclick=()=>openPanel(t.dataset.panel); });
  $$('.panel-close').forEach(b=>{ b.onclick=()=>closePanel(b.dataset.close); });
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
  const ibBtn=$('#btn-impact-open'); if(ibBtn) ibBtn.onclick=()=>openPanel('ov-impact');
  $$('.overlay').forEach(ov=>{
    ov.addEventListener('click',e=>{
      if(e.target!==ov) return;
      if(ov.id==='match-layer'){ closeMatchLayer(); return; }
      ov.classList.remove('show');
    });
  });
  /* ESC 关闭最上层弹层（此前键盘完全无法关面板）。
     比赛层走 closeMatchLayer（含结算）；其余弹层直接收起。
     confirm-layer 的 ESC 视为「否」，保留 onNo 回调语义。 */
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape') return;
    const shown=[...$$('.overlay.show')];
    if(!shown.length) return;
    const top=shown[shown.length-1];
    if(top.id==='match-layer'){ closeMatchLayer(); return; }
    if(top.id==='confirm-layer'){ const no=$('#confirm-no'); if(no) no.click(); return; }
    top.classList.remove('show');
  });
}
function openPanel(id){
  const el=$('#'+id); if(!el||!G) return;
  el.classList.add('show');
  if(id==='ov-attr') renderData();
  else if(id==='ov-train') renderTrainUI();
  else if(id==='ov-data') renderDataPanel();
  else if(id==='ov-career') renderCareer();
  else if(id==='ov-league') renderLeaguePanel();
  else if(id==='ov-fixture') renderFixturePanel();
  else if(id==='ov-impact') renderImpactPanel();
  else if(id==='ov-achv') renderAchv();
  else if(id==='ov-status') renderStatusPanel();
}
function closePanel(id){ const el=$('#'+id); if(el) el.classList.remove('show'); }

/* ============================================================
   角色创建向导：封面（姓名）→ 位置 → 场上角色 → 出身 → 特点+定位球任务 → 确认生成
   ============================================================ */
const wiz={step:0,pos:null,fieldRole:null,origin:null,trait:null,spTask:'taker',preview:null};
const WIZ_PAGES=['wp-pos','wp-role','wp-origin','wp-trait','wp-confirm'];
const STEP_LABELS=['选择位置','选择角色','选择出身','选择特点','确认生成'];

/* 三条线的教学文案：说清「这条线在场上管什么」 */
const LINE_GUIDE=[
  {id:'tech', name:'技术', lead:'拿球之后能做什么',
   desc:'传球到不到位、机会能不能把握、任意球有没有威胁——都取决于这一行。'},
  {id:'body', name:'身体', lead:'撑不撑得住整场',
   desc:'跑得动多久、对抗吃不吃亏、争顶抢不抢得到——都取决于这一行。'},
  {id:'mind', name:'精神', lead:'关键时刻怎么选',
   desc:'能不能出现在对的位置、机会来了敢不敢要、罚球时手抖不抖——都取决于这一行。'}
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
    wiz.step=0; wiz.pos=null; wiz.fieldRole=null; wiz.origin=null; wiz.trait=null; wiz.spTask='taker'; wiz.preview=null;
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
        newGame(name,wiz.pos,wiz.origin,wiz.trait,wiz.fieldRole,wiz.spTask);
      }
      trainDays=G.trainDays||3;
      if(G.trainLine) trainLine=G.trainLine;
      if(G.trainNature) trainNature=G.trainNature;
      startSeason();
      switchScreen('main');
      renderAll();
      setTimeout(()=>showSeasonIntro(),220);
      const slot=emptySlot();
      if(slot!=null){
        G.saveSlot=slot; saveGame(slot);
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
  if(wiz.step===0) return !!wiz.pos;
  if(wiz.step===1) return !!wiz.fieldRole;
  if(wiz.step===2) return !!wiz.origin;
  if(wiz.step===3) return !!wiz.trait;
  return true;   /* 确认页 */
}

function renderWizard(){
  $('#wiz-step').textContent=`第 ${wiz.step+1} 步 / 共 ${WIZ_PAGES.length} 步 · ${STEP_LABELS[wiz.step]}`;
  WIZ_PAGES.forEach((id,i)=>{ $('#'+id).classList.toggle('active',i===wiz.step); });
  $('#wiz-next').disabled=!wizNextEnabled();
  $('#wiz-next').textContent=wiz.step===WIZ_PAGES.length-1?'进入游戏':'下一步';
  $('#wiz-back').textContent=wiz.step===0?'返回封面':'上一步';

  if(wiz.step===1) renderRoleList();
  if(wiz.step===2) renderOriginList();
  if(wiz.step===3){
    renderTraitList();
    renderSpList();
    if(!wiz.linesSeen){ wiz.linesSeen=true; setTimeout(()=>showLineGuide(),160); }
  }
  if(wiz.step===4) renderConfirm();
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
  $('#origin-desc').innerHTML=sel
    ?`<b class="od-name">${sel.name}${sel.tag?`<em class="od-tag">${sel.tag}</em>`:''}</b><p>${sel.desc}</p>`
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
  const preview=newGame(name,wiz.pos,wiz.origin,wiz.trait,wiz.fieldRole,wiz.spTask);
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
function bindSlots(){
  $('#slot-discard').onclick=()=>{
    if(G) G.saveSlot=null;
    $('#slot-layer').classList.remove('show');
    toast('已放弃本次存档，本局进度不会被保存。');
  };
}
function refreshMenuButtons(){
  const b=$('#btn-load'); if(b) b.style.display=hasSave()?'block':'none';
}
function openSlotLayer(mode){
  slotMode=mode||'load';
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
    /* 存档里若留有未处理的赛季命运/合同报价，读档后补显 */
    if(Array.isArray(G.offers)&&G.offers.length) setTimeout(()=>showOffseason(),300);
    toast(`已读取栏位 ${idx}：${G.name}，第 ${G.season} 赛季。`);
  }else{
    /* 替换：把当前进度写入该栏位 */
    if(!G){ toast('当前没有进行中的存档。'); return; }
    saveGame(idx);
    $('#slot-layer').classList.remove('show');
    toast(`已保存到栏位 ${idx}。`);
  }
  refreshMenuButtons();
}

/* 退回开始菜单（自动保存） */
function returnToMenu(){
  /* 播放中途退出：先用当前版本结算，避免丢一整周 */
  if(pendingSettle && matchState){
    const r=settleMatchWith(matchState.m, pendingSettle.daysTrained, pendingSettle.fx, pendingSettle.roundNo);
    pendingSettle=null;
    if(r.unl && r.unl.length){
      setTimeout(()=>{ toast('成就解锁：'+r.unl.map(u=>u.name).join('、')); },400);
    }
  }
  if(G && G.saveSlot!=null){
    saveGame(G.saveSlot);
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
    trainDays=parseInt(b.dataset.days,10)||0;
    renderTrainUI();
  });

  $('#btn-train').onclick=()=>{
    if(!G||G.retired) return;
    if(viewRound>=fixtures.length){ toast('本赛季已经结束。'); return; }
    /* 只保存安排，不执行训练：真正开练是底部「继续」的时候 */
    G.trainPlan={line:trainLine,nature:trainNature,days:trainDays,picks:normalizePicks().slice()};
    G.trainLine=trainLine; G.trainNature=trainNature; G.trainDays=trainDays;
    G.planRound=viewRound;
    saveGame(); renderAll();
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
let ssPick={line:'avg',fit:'balance',half:'normal'};
function openSimSeason(){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ toast('本赛季已经结束，直接点「继续」看成绩单。'); return; }
  ssPick=normalizeSimPlan(G.simPlan||ssPick);
  $('#ss-range').textContent=`将从第 ${viewRound+1} 轮模拟到第 ${fixtures.length} 轮（共 ${fixtures.length-viewRound} 轮），期间无需操作。`;
  $$('#sim-season-layer .ss-opts').forEach(box=>{
    const key=box.dataset.ss;
    box.querySelectorAll('.ss-btn').forEach(b=>{
      b.classList.toggle('active',b.dataset.v===ssPick[key]);
      b.onclick=()=>{
        ssPick[key]=b.dataset.v;
        box.querySelectorAll('.ss-btn').forEach(x=>x.classList.toggle('active',x===b));
      };
    });
  });
  $('#sim-season-layer').classList.add('show');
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
   只是训练/定位/战术由策略决定，且月报不弹。 */
function runSimSeason(plan){
  if(!G||G.retired) return;
  G.simPlan=plan;
  const roleChanges=[];
  while(viewRound<fixtures.length){
    /* 1202.7：定位纯表现驱动，与手动同规则自动升降（applyWeekResult 内） */
    /* 训练：方向 × 体能预留反解天数 */
    if(G.roundTrained!==viewRound){
      const line=simTrainLine(plan,viewRound);
      const days=simTrainDays(plan,line);
      if(days>0) doTraining(line,'basic',days,[]);
      G.trainPlan={line,nature:'basic',days,picks:[]};
      G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
      G.planRound=viewRound;
    }
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const roundNo=viewRound+1;
    const days=(G.roundTrained===viewRound)?(G.trainDays||0):0;
    const m=simMatchWithPlan(plan,fx.opp,fx.home);
    viewRound++;
    /* 月报：模拟期间不弹（赛季汇总除外，仍要弹） */
    applyWeekResult(m,days);
    G.matchLog.push({round:roundNo,opp:fx.opp,home:fx.home,
      score:[m.score[0],m.score[1]],rating:m.rating,goals:m.goals,assists:m.assists,
      minutes:m.minutes,subbed:m.subbed,motm:m.motm,played:m.played,impact:m.impact});
    if(G.matchLog.length>12) G.matchLog.shift();
    updateValue(G);
    checkAchievements({match:m,season:true});
    if(G.pendingReport && !G.pendingReport.seasonTail){
      /* 1202.5：生涯归档已移除，模拟期间的月报直接丢弃（赛季汇总仍要弹） */
      G.pendingReport=null;
    }
    /* 定位变动：模拟期间不弹窗，收集起来结束时汇总提示 */
    const talk=takeRoleTalk(G);
    if(talk) roleChanges.push({round:roundNo,from:talk.from,to:talk.to,dir:talk.dir});
  }
  saveGame();
  renderAll();
  const s=G.seasonStats;
  const avg=s.ratings.length?(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length).toFixed(1):'—';
  toast(`模拟完成：${s.apps} 场 · ${s.goals} 球 ${s.assists} 助 · 场均 ${avg}`);
  if(roleChanges.length){
    const txt=roleChanges.map(c=>`第 ${c.round} 轮${c.dir==='up'?'升':'降'}为${ROLE_PLAN[c.to].name}`).join('；');
    setTimeout(()=>toast(`定位变动：${txt}`),3400);
  }
  /* 走到赛季收官：汇总 → 成绩单（endSeason 的 while 已空转） */
  endSeason();
}

/* ---------- 通用确认弹层 ---------- */
function openConfirm(text,onYes,opts){
  opts=opts||{};
  $('#confirm-text').textContent=text;
  $('#confirm-sub').textContent=opts.sub||'';
  const yes=$('#confirm-yes'), no=$('#confirm-no');
  if(opts.yes!=null) yes.textContent=opts.yes;
  if(opts.no!=null) no.textContent=opts.no;
  const warn=$('#confirm-warn');
  if(opts.warn){
    warn.style.display='flex';
    $('#confirm-warn-text').textContent=opts.warn;
  }else{
    warn.style.display='none';
  }
  /* 确认框叠在存档层上方：z-index 抬高避免被遮挡 */
  $('#confirm-layer').classList.add('show');
  yes.onclick=()=>{
    $('#confirm-layer').classList.remove('show');
    onYes();
  };
  no.onclick=()=>{
    $('#confirm-layer').classList.remove('show');
    if(opts.onNo) opts.onNo();
  };
}

/* ---------- 通用确认弹层结束 ---------- */

/* ---------- 「继续」：按训练安排练完这一周，然后进入比赛 ---------- */
function doWeek(){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ endSeason(); return; }
  /* 1202.7：周期教练谈判已移除，定位纯表现驱动（checkRoleChange） */

  /* 本赛季还没确认过安排：先让玩家确认一次 */
  if(!G.trainPlan){ openPanel('ov-train'); toast('先确认本周的训练安排'); return; }

  const p=G.trainPlan;
  const res=doTraining(p.line,p.nature,p.days,p.picks||[]);
  if(!res.ok){ toast(res.msg); return; }
  /* 同步 UI 选择，保证过场里显示的模块名与玩家确认的一致 */
  trainLine=p.line; trainNature=p.nature;
  /* 逐日推进的训练过场，结束后自动进入比赛 */
  playTrainingCinematic(p.days,{autoMatch:true});
}

/* ---------- 比赛流程 ---------- */
/* 待结算的比赛上下文：播放模式在比赛层关闭时才入账（半场可能切换版本） */
let pendingSettle=null;
/* ---------- 主教练谈话（1202.7：定位纯表现驱动，变动时弹出） ----------
   升级 = 表彰（连续 3 场 ≥7.0）；降级 = 训话（连续 5 场 <6.0）。
   文案按「从哪档到哪档」选池，note 统一写实际变动。 */
const ROLE_TALKS={
  up:{
    toStarter:[
      '连续三场高评分，我看在眼里。主力位置从今天起是你的，别让我失望。',
      '你用表现说服了我。首发名单上，你的名字不会再被划掉。',
      '这就是我要的状态。去热身吧，今天你首发。'
    ],
    toKey:[
      '连续三场统治级发挥——这支球队现在围绕你运转。核心位置，你当之无愧。',
      '我把进攻核心交给你了。球衣不是按名气发的，是按状态发的，你配得上。',
      '从今天起，关键时刻球会到你脚下。承担起这支球队，这是你赢来的。'
    ]
  },
  down:{
    toStarter:[
      '五场比赛，一场像样的发挥都没有。核心的位置是你自己弄丢的，先做好本职工作。',
      '我把你当核心，你连续五场都在梦游。恢复状态之前，常规先发就是你的位置。',
      '看看你最近五场的评分——这不是我认识的那个人。位置我可以再给，但得你自己赢回来。'
    ],
    toSquad:[
      '连续五场低迷，我不能让你继续占着首发。从替补打起，把状态找回来。',
      '足球不会说谎，评分也不会。先去替补席冷静冷静，机会留给准备好的人。',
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
  if(head) head.textContent=talk.dir==='up'?'主教练谈话 · 定位提升':'主教练谈话 · 定位调整';
  $('#demote-say').textContent=say;
  $('#demote-note').textContent=`定位调整：${fromName} → ${toName}。${talk.dir==='up'?'保持状态，位置就是你的。':'想拿回来，就用场上表现说话。'}`;
  const ok=$('#demote-ok');
  if(ok) ok.textContent=talk.dir==='up'?'我会保持状态':'我会证明自己';
  $('#demote-layer').classList.add('show');
}
function bindDemoteUI(){
  const ok=$('#demote-ok');
  if(ok) ok.onclick=()=>{ $('#demote-layer').classList.remove('show'); saveGame(); };
}

/* 用指定的比赛对象结算本周：数据/成长/身价/成就/存档 */
function settleMatchWith(m,daysTrained,fx,roundNo){
  const ups=applyWeekResult(m,daysTrained);
  G.matchLog.push({
    round:roundNo, opp:fx.opp, home:fx.home,
    score:[m.score[0],m.score[1]], rating:m.rating,
    goals:m.goals, assists:m.assists, minutes:m.minutes,
    subbed:m.subbed, motm:m.motm, played:m.played, impact:m.impact
  });
  if(G.matchLog.length>12) G.matchLog.shift();
  updateValue(G);
  const unl=checkAchievements({match:m, season:true});
  saveGame();
  /* 定位变动：结算入账后弹主教练谈话（升级表彰 / 降级训话） */
  const talk=takeRoleTalk(G);
  if(talk) setTimeout(()=>showRoleTalk(talk),350);
  return {ups,unl};
}
function playMatch(auto,note){
  if(!G||G.retired) return;
  if(viewRound>=fixtures.length){ toast('本赛季联赛已全部结束，点击"赛季收官"。'); return; }
  const fx=fixtures[viewRound];
  const roundNo=viewRound+1;
  const daysTrained=(G.roundTrained===viewRound)?(G.trainDays||0):0;

  prepareMatchFitness();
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
    settleMatchWith(m,daysTrained,fx,roundNo);
    renderAll();
    const res=m.win?'胜':m.draw?'平':'负';
    toast(`模拟完成：${m.score[0]}-${m.score[1]} ${res} ${fx.opp} · ${m.played?`评分 ${m.rating.toFixed(1)}`:'未登场'}${note?' · '+note:''}`);
    return;
  }

  /* 播放模式：结算推迟到比赛层关闭 —— 半场可能切换到自由版，
     必须用玩家实际选择的版本入账（否则数据 5.2 结果 6.2 两张皮） */
  pendingSettle={daysTrained,fx,roundNo};
  startMatchPlayback(m,fx,roundNo,[],[]);
}

/* ---------- 结束赛季 ---------- */
function endSeason(){
  if(!G||G.retired) return;
  while(viewRound<fixtures.length){
    const p=G.trainPlan||{line:trainLine,nature:trainNature,days:3,picks:[]};
    if(G.roundTrained!==viewRound) doTraining(p.line,p.nature,p.days,p.picks||[]);
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    const days=(G.roundTrained===viewRound)?(G.trainDays||0):0;
    /* 先自增再结算：applyWeekResult 用 viewRound-1 作为联赛轮次，
       与 playMatch 的时序保持一致（否则比分记到上一轮）。 */
    viewRound++;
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
  /* 供休赛期过场文案读取（升级/降级赛季有不同开场白） */
  G.promotedThisSeason=!!res.summary.promoted;
  G.relegatedThisSeason=!!res.summary.relegated;
  const unl=checkAchievements({season:true, seasonGoals:seasonGoalsSnapshot,
    seasonAssists:seasonAssistsSnapshot,
    trophy:res.summary.standing===1, promoted:res.summary.promoted});
  const s=res.summary;
  if(res.retired){
    const lines=[
      `${s.club} · ${tierName(s.tier)} 赛季结算`,
      `出场 ${s.apps} · 进球 ${s.goals} · 助攻 ${s.assists} · 场均评分 ${s.avgRating||'—'}`,
      `新赛季你的年龄：${s.age} 岁`,
      ...unl.map(u=>`成就解锁：${u.name}`)
    ];
    showRetire(lines);
    saveGame(); renderAll();
    return;
  }
  /* startSeason 会清空 offers —— 先暂存，成绩单确认后再放回展示转会 */
  const pendingOffers=G.offers||[];
  startSeason();
  G.offers=pendingOffers;
  saveGame();
  offseasonPending=true;
  showSeasonReport(s,unl,pendingOffers);
  renderAll();
}

/* ---------- 赛季成绩单（逐项落下 + D~S 分级，确认后再看转会） ---------- */
const REPORT_ROWS=[
  s=>({k:'出场次数', v:s.apps>0?s.apps+' 场':'0 场（枯坐板凳的一季）'}),
  s=>({k:'进球',     v:s.goals+' 球'}),
  s=>({k:'助攻',     v:s.assists+' 次'}),
  s=>({k:'场均评分', v:s.avgRating?s.avgRating.toFixed(1):'—'}),
  s=>({k:'联赛排名', v:s.standing===1?'冠军！':(s.standing+' 名')}),
  s=>({k:'个人影响', v:(s.impact>0?'+':'')+(s.impact||0).toFixed(1)+
      `（攻 ${(s.impactAtk||0).toFixed(1)} / 策 ${(s.impactOrg||0).toFixed(1)} / 守 ${(s.impactDef||0).toFixed(1)}）`}),
  s=>({k:'球队动向', v:s.promoted?'升级成功！':s.relegated?'不幸降级…':
        /* 顶级联赛无升级、最低级别无降级：边界赛季用真实表述 */
        s.standing===1?'卫冕联赛冠军！':
        (s.tier===1&&s.standing<=3)?'英超前三，锁定欧战区':
        (s.tier===1&&s.standing<=5)?'欧战区边缘，下赛季再进一步':
        (s.tier===5&&s.standing>=18)?'保级成功，留在这个级别':
        '原地踏步'})
];
function seasonGrade(s){
  /* 加权：赛季贡献 40% + 场均评分 60%。
     · 出场数不参与打分——没有伤病系统，出场多少由定位决定（循环论证）
     · 荣誉不参与打分——赛果已计入评分（胜负修正），再算等于双重计权
     · 贡献按位置分化：前锋看球/助，中场看助/关键传球，后卫看关键防守
       满额目标 = 该位置顶级球员一个赛季的合理产出
     满额表 GRADE_TARGET 在 data.js（与 engine.isSGradeSeason 共用单一来源） */
  const tgt=GRADE_TARGET[s.position]||GRADE_TARGET['中场'];
  /* 贡献分：impact 为主指标（三维合计，含个人失误丢球的负分），球/助作辅助上限 */
  const imp=Math.max(0,s.impact||0);
  const impScore=clamp(imp/tgt.impact,0,1);
  /* 评分分：6.0 = 联赛中位 → 0 分；7.6 = 联赛顶级 → 满分 */
  const noApps=s.apps===0;
  const rating=noApps?0:clamp(((s.avgRating||5.5)-6.0)/1.6,0,1);
  const score=impScore*0.4+rating*0.6;
  if(noApps) return {g:'D',note:'枯坐板凳的一季，数据栏一片空白。',cls:'gr-d'};
  if(score>=0.82) return {g:'S',note:'传奇一季！你就是这支球队的心脏。',cls:'gr-s'};
  if(score>=0.64) return {g:'A',note:'出色的表现，球迷为你起立鼓掌。',cls:'gr-a'};
  if(score>=0.45) return {g:'B',note:'稳健的赛季，教练组对你表示认可。',cls:'gr-b'};
  if(score>=0.26) return {g:'C',note:'表现平平，下赛季需要拿出更多东西。',cls:'gr-c'};
  return {g:'D',note:'艰难的一季……外界开始质疑你的能力。',cls:'gr-d'};
}
function showSeasonReport(s,unl,pendingOffers){
  const token=trainCineToken();   /* 复用动画令牌防重入 */
  /* 赛季成绩单用独立的 sr-* id：月报面板（ov-report）也有一套 rp-*，
     此前两个面板共用 rp-title，querySelector 永远命中 DOM 在前的月报 span，
     成绩单标题从未被更新过。 */
  $('#sr-title').textContent=s.season+' 赛季 · '+s.club;
  $('#sr-sub').textContent=tierName(s.tier)+' · '+s.age+' 岁 · 第 '+G.season+' 赛季生涯';
  const rows=$('#sr-rows'); rows.innerHTML='';
  REPORT_ROWS.forEach(f=>{
    const d=f(s);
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
  const grade=seasonGrade(s);
  const gEl=$('#sr-grade');
  gEl.textContent='—';
  gEl.className='rp-grade '+grade.cls;
  $('#sr-grade-note').textContent='';
  $('#sr-confirm').style.visibility='hidden';
  $('#report-layer').classList.add('show');

  /* 逐项落下 → 最后砸出评级 */
  (async()=>{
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

function showRetire(baseLines){
  const avg=G.careerStats.ratings.length?
    (G.careerStats.ratings.reduce((a,b)=>a+b,0)/G.careerStats.ratings.length).toFixed(2):'—';
  const lines=[...baseLines,
    '',
    '═══════ 生涯总结 ═══════',
    `出场 ${G.careerStats.apps} · 进球 ${G.careerStats.goals} · 助攻 ${G.careerStats.assists}`,
    `冠军 ${G.trophies.length} 个 · 生涯场均评分 ${avg}`,
    `最终评价：${G.legacy.grade}（${G.legacy.score} 分）`,
    '',
    '你的球衣被挂在俱乐部荣誉墙上。'
  ];
  showMatchLayer(lines,'退役');
  $('#btn-again').style.display='block';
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
    title:'俱乐部目标是冠军，容错率很低——踢不好就会被换掉。',
    upper:'球队想往上冲，你的表现会被拿来和竞争对手比。',
    safe:'中游球队，稳定发挥就能保住位置。',
    releg:'保级压力大，教练更需要能立刻上场的人。'
  }[bandId]||'稳定发挥就有机会。';
  $('#it-kicker').textContent=`第 ${G.season} 赛季 · ${G.age} 岁`;
  $('#it-club').textContent=myClubName(G);
  $('#it-tier').textContent=tierName(G.clubTier);
  $('#it-band').textContent=bandName;
  $('#it-role').textContent=ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—';
  $('#it-note').textContent=bandNote;
  $('#ov-intro').classList.add('show');
  const ok=$('#btn-intro-ok');
  if(ok) ok.onclick=()=>{ $('#ov-intro').classList.remove('show'); saveGame(); };
}

/* ============================================================
   休赛期：当前合同 / 购买报价 / 退役（1202.6：租借已移除）
   ============================================================ */
function offerKind(o){ return o.kind||'contract'; }
function buyOffers(){ return (G&&G.offers||[]).filter(o=>['contract','upgrade','sell','renew'].includes(offerKind(o))); }

function showOffseason(){
  switchScreen('offseason');
  renderOffseason();
  refitTiles();          /* v1202.1：休赛期 2×2 网格要独立量一次 */
  saveGame();
}

function renderOffseason(){
  if(!G) return;
  const os=G.offseasonInfo||{};
  $('#os-title').textContent=`第 ${G.season} 赛季 · 休赛期`;
  const club=myClubName(G);
  $('#os-sub').textContent=`${club} · ${tierName(G.clubTier)}`;

  /* 合同 */
  $('#os-contract-main').textContent=`${G.contractYears>0?G.contractYears+' 年':'即将到期'}`;
  $('#os-contract-sub').textContent=`周薪 ${moneyWk(G.salary)} · 定位 ${ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'}`;

  /* 报价 */
  const buys=buyOffers();
  $('#os-offers-count').textContent=buys.length;
  $('#os-offers-sub').textContent=buys.length?`来自 ${[...new Set(buys.map(o=>tierName(o.tier)))].join(' / ')}`:'暂时没人问价';

  /* 退役（v1202.9：取消 30 岁下限 —— 想什么时候挂靴都行，
     强制退役由引擎在 36 岁后按概率接管，见 engine.js 赛季推进） */
  $('#os-retire-main').textContent='可以退役';
  $('#os-retire-sub').textContent=`${G.age} 岁 · 已踢 ${G.careerStats.apps} 场`;
}

function filterOffers(kinds){
  return (G.offers||[]).filter(o=>kinds.includes(offerKind(o)));
}

function bindOffseason(){
  const c=$('#os-contract'); if(c) c.onclick=()=>{ renderContract(); openPanel('ov-contract'); };
  const o=$('#os-offers');
  if(o) o.onclick=()=>{
    const list=filterOffers(['contract','upgrade','sell','renew']);
    if(!list.length){ toast('本赛季没有球队报价'); return; }
    showOffers({kinds:['contract','upgrade','sell','renew']});
  };
  const r=$('#os-retire');
  if(r) r.onclick=()=>{
    openConfirm('确定要结束职业生涯吗？',()=>{ closePanel('ov-contract'); retireFlow(); },{
      sub:`${G.name} · ${G.age} 岁 · 出场 ${G.careerStats.apps} 场`,
      warn:'退役后本存档的生涯将结束，只能回看荣誉墙。'
    });
  };
  const go=$('#btn-os-continue');
  if(go) go.onclick=()=>{ ensureContract(); playOffseasonCine(); };
}

function retireFlow(){
  const res=retire(G);
  const avg=G.careerStats.ratings.length?
    (G.careerStats.ratings.reduce((a,b)=>a+b,0)/G.careerStats.ratings.length).toFixed(2):'—';
  switchScreen('main');
  showMatchLayer([
    `${G.name} 宣布退役`,
    '',
    `出场 ${G.careerStats.apps} · 进球 ${G.careerStats.goals} · 助攻 ${G.careerStats.assists}`,
    `冠军 ${G.trophies.length} 个 · 生涯场均 ${avg}`,
    `最终评价：${G.legacy?G.legacy.grade:'—'}`
  ],'退役');
  const again=$('#btn-again'); if(again) again.style.display='block';
  saveGame();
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
  const rows=[
    ['俱乐部', `${myClubName(G)}（${tierName(G.clubTier)}）`],
    ['球队目标', band],
    ['承诺定位', ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'],
    ['周薪', moneyWk(G.salary)+' / 周'],
    ['合同剩余', `${Math.max(0,G.contractYears)} 年`],
    ['身价', moneyW(G.marketValue)]
  ];
  body.innerHTML=rows.map(([k,v])=>`<div class="ct-row"><span>${k}</span><b>${v}</b></div>`).join('');
}

/* 休赛期推进：几行字幕 + 一条转会新闻（有变动才出），然后回到比赛界面 */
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
  /* 新闻卡（1202.5 重设计）：报纸号外风 —— 红横幅 + 大标题 + 信息胶囊 +
     四段引语（官方/主教练/球迷/本人各配一条色条）。无变动则整块不出现。 */
  if(moved){
    const chips=(moved.sub||'').split('·').map(s=>s.trim()).filter(Boolean);
    const whoCls=w=>{
      if(w==='俱乐部官方') return 'official';
      if(w==='主教练') return 'coach';
      if(w==='球迷') return 'fans';
      return 'self';
    };
    news.innerHTML=`
      <div class="nc-banner"><span class="nc-flash">号外</span><span class="nc-kicker">${moved.kicker||'转会快讯'}</span></div>
      <div class="nc-title">${moved.title||''}</div>
      ${chips.length?`<div class="nc-meta">${chips.map(c=>`<span class="nc-chip">${c}</span>`).join('')}</div>`:''}
      <div class="nc-quotes">${moved.lines.map(l=>
        `<div class="nc-quote ${whoCls(l.who)}"><span class="nc-who">${l.who}</span><p>${l.text}</p></div>`).join('')}</div>`;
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
    saveGame();
  };
  (moved?news:lines).scrollIntoView && (moved?news:lines).scrollIntoView({block:'nearest'});
}

/* ---------- 转会 / 求购 / 出售 报价（1202.6：租借已移除） ---------- */
const OFFER_INFO={
  contract:{kicker:'转会邀请',             accept:'接受报价', stay:'留队'},
  upgrade :{kicker:'高一级俱乐部求购',     accept:'转会加盟', stay:'拒绝 · 留队'},
  sell    :{kicker:'球队挂牌出售',         accept:'同意转会', stay:'拒绝 · 留队'},
  renew   :{kicker:'合同到期 · 续约',      accept:'续约',     stay:'不续约'}
};
function showOffers(opts){
  opts=opts||{};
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
    d.innerHTML=`<div class="offer-kicker">${info.kicker}</div>
      <div class="offer-club">${o.club} <span class="tag t${o.tier}">${tierName(o.tier)}</span></div>
      <div class="offer-row">定位 ${o.role}${bandTxt?` · 球队目标 ${bandTxt}`:''}</div>
      ${row}`;
    const b=document.createElement('button');
    b.className='btn small'; b.style.cssText='background:var(--grass);color:#fff';
    b.textContent=info.accept;
    b.onclick=()=>{
      acceptOffer(i);
      $('#offer-layer').classList.remove('show');
      G.lastTransferNews = buildTransferNews(o);
      if($('#offseason') && $('#offseason').classList.contains('active')) renderOffseason();
      toast(`你转会至 ${o.club}！`);
      syncSeason();               /* 更换俱乐部 → 按新联赛重排赛程 */
      renderAll(); saveGame();
    };
    const stay=document.createElement('button');
    stay.className='btn small'; stay.style.cssText='background:var(--bg);color:var(--ink)';
    stay.textContent=info.stay;
    stay.onclick=()=>{
      G.offers=[]; G.contractYears=Math.max(G.contractYears,1);
      G.lastTransferNews=null;   /* 1202.5：拒绝报价=没有变动，不产生新闻 */
      $('#offer-layer').classList.remove('show');
      toast('你选择留守球队。');
      renderAll(); saveGame();
    };
    d.appendChild(b); d.appendChild(stay);
    box.appendChild(d);
  });
}

/* ---------- 渲染 ---------- */
function renderAll(){
  if(!G) return;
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
  $('#v-season').textContent=`第 ${G.season} 赛季 · 第 ${Math.min(viewRound+1,fixtures.length||1)} / ${fixtures.length||34} 轮`;
  const badge=$('#achv-badge');
  if(badge) badge.textContent=ACHIEVEMENTS.filter(a=>G.achievements&&G.achievements[a.id]).length;
  const seasonOver = viewRound>=fixtures.length;
  const btn=$('#btn-continue');
  if(btn){
    btn.disabled = !!G.retired;
    btn.textContent = G.retired?'已退役':seasonOver?'赛季收官':'继续';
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
    $('#tile-role').textContent=appr.role;
    $('#tile-minutes').textContent=`预期上场 ${appr.expectMinutes} 分钟`;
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

  const fx=nextFixture();

  if(!fx){
    /* 赛季结束 / 退役：四个位置都写兜底文案。
       不整格清空 —— 那样格高会塌，和旁边五格对不齐。

       v1201.19：难度胶囊现在是实心底色块，兜底态不能再写
       `--dot:transparent`（会变成一颗透明胶囊 + 白字，等于消失）。
       所以整颗藏掉，底栏改写成一句灰色说明。 */
    oppEl.textContent=G.retired?'已退役':'赛季结束';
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

  /* 主/客：底栏的**小色点 + 小字**（v1201.19 降级）。
     玩家原话：「主客场应该放在下面，颜色用小点显示，难度放在球队名下面」。
     v1201.17 曾是队名下面的胶囊 —— 那样主/客的分量压过了难度，反了。
     现在它退回底栏：7px 色点（主场红 / 客场蓝）+ 10.5px 墨字，
     JS 只管文字与 .away 类（颜色只写在 CSS）。 */
  if(haEl){
    haEl.textContent=fx.home?'主场':'客场';
    haEl.classList.toggle('away', !fx.home);
  }
  oppEl.textContent=fx.opp;

  if(rdEl) rdEl.textContent=`第 ${fx.round} 轮`;
  const d=fixtureDifficulty(fx);
  /* 难度胶囊（v1201.19 提级）：队名正下方的实心胶囊。
     三档色来自 fixtureDifficulty，写到 --dot 上，CSS 用它当底色；
     白字 + 墨描边 + 硬投影，是这一格唯一的彩色块。 */
  if(diffEl){
    diffEl.style.setProperty('--dot',d.color);
    diffEl.innerHTML=`<span>${d.label}</span>`;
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

   ⚠️ 集团必须按"当前积分榜名次"分档，不能复用引擎的 bandOf()。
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

/* 对手难度：三档人话 + 红黄绿。

   ⚠️ 踩过的坑（别再用 atk/def 相除）：
   第一版写的是 `(op.atk/op.def) / (me.atk/me.def)`，看着很讲道理 ——
   引擎里进球就是用 atk/def 算的。但实测全跑一遍，**9.5% 的场次落在
   「旗鼓相当」，其他全是「强敌」**。原因在 leagueStrength：
   玩家那一队的 atk 会被 pres（玩家存在感）压下去，
   而它是全联赛里唯一被这样处理的一队，于是「我方比值」天然偏低，
   拿它当分母等于把每个对手都放大。这个比值**跨队不可比**。

   改用「联赛内强度分位」：把所有 20 队的 strength 排一遍，
   看我方排第几、对手排第几，用名次差说话。
   这是同一把尺子量所有队，不受 pres 那套单人修正影响，
   也正好对上玩家的直觉 —— 「联赛第 3 打第 18，是弱旅」。

   阈值用 8 位，不是 6 位。原因：实测 475 个「我 vs 对手」配对，
   名次差的四分位是 -13 / -7 / -2 —— 中位数就是 -7，说明联赛里
   多数对手排在我方前面（玩家球队的 strength 被 pres 压着，
   本来就常年处在中下游）。如果用 ±6，画出来是
   强敌 273 / 旗鼓相当 157 / 弱旅 45，一半以上都是红标 ——
   红标一多就不再有信息量，「这场要小心」会退化成背景噪音。
   放到 ±8 之后是 强敌 / 旗鼓相当 / 弱旅 大约 5:4:3，
   三档都能真的出现，红标也重新变成「值得提醒的那几场」。

   颜色沿用体能三色（红 #cf2330 / 橙 #b35200 / 绿 #0e7a3e），都是
   已经验过对比度的深色，不再引入新色值。方向上也对：
   难度高是「麻烦」不是「损失」，所以给深橙而不是正红 ——
   正红在本作里留给失球、伤病这类真正的坏事。 */
function fixtureDifficulty(fx){
  const near={label:'旗鼓相当',color:'#b35200',gap:0};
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
  /* gap > 0 表示对手名次比我靠后（比我弱） */
  const gap=opRank-myRank;
  if(gap<=-8) return {label:'强敌',color:'#cf2330',gap};
  if(gap>=8) return {label:'弱旅',color:'#0e7a3e',gap};
  return {label:'旗鼓相当',color:'#b35200',gap};
}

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
  const box=$('#fx-next');
  const fx=nextFixture();
  if(box){
    if(!fx){
      box.innerHTML=`<div class="fxn-done">${G.retired?'你已经退役了。':'本赛季联赛已全部结束。'}</div>`;
    }else{
      const d=fixtureDifficulty(fx);
      /* v1201.19：难度提级成「实心胶囊 + 三段刻度」，主客降成右上角小字。
         玩家原话：「赛程里的重要性反了，玩家应该更关注对手的难度，
                   而非主客场……包括点进去也是，这个赛程的页面设计现在有些粗糙」。
         旧版队名前面挂一个实心主客胶囊，难度只有一个色点 ——
         点进来第一眼看到的是"在哪踢"，而不是"这场难不难"。
         现在顶部只有轮次 + 小号主客，队名独占一行，
         下面是这一屏唯一的实心色块（难度胶囊）和一条三段刻度。 */
      const lv=d.label==='强敌'?3:d.label==='弱旅'?1:2;
      const meter=[1,2,3].map(i=>`<i class="${i<=lv?'on':''}"></i>`).join('');
      box.innerHTML=`
        <div class="fxn-top">
          <span class="fxn-kicker">下一场 · 第 ${fx.round} 轮</span>
          <span class="fxn-ha${fx.home?'':' away'}"><i></i>${fx.home?'主场':'客场'}</span>
        </div>
        <div class="fxn-opp">${fx.opp}</div>
        <div class="fxn-diff" style="--dot:${d.color}">
          <span class="fxn-pill">${d.label}</span>
          <span class="fxn-meter">${meter}</span>
        </div>`;
    }
  }
  renderFixtureDuel(fx);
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
      <div class="fx-side-name">${team.name}</div>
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
/* 数据面板 */
function renderDataPanel(){
  if(!G) return;
  const s=G.seasonStats;
  $('#v-seasonapps').textContent=s.apps;
  $('#v-seasongoals').textContent=s.goals;
  $('#v-seasonassists').textContent=s.assists;
  $('#v-seasonmotm').textContent=s.motm||0;
  const avg=s.ratings.length?Math.round(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length*10)/10:0;
  $('#v-seasonrating').textContent=avg?avg.toFixed(1):'—';

  /* 联赛摘要不在这里画。数据面板专心讲「我这个人的产出」。
     v1201.9 时它搬到「赛程」面板；v1201.12 又把赛程面板里的积分榜摘掉，
     联赛相关的一切现在只在「积分榜」面板（renderLeaguePanel）里。 */

  const log=$('#season-log');
  if(!log) return;
  const arr=(G.matchLog||[]).slice().reverse().slice(0,5);
  if(!arr.length){ log.innerHTML='<p class="muted">本赛季还没有比赛记录。</p>'; return; }
  const tbl=document.createElement('table');
  tbl.className='season-table';
  tbl.innerHTML='<tr><th>轮</th><th>对手</th><th>比分</th><th>分钟</th><th>球/助</th><th>评分</th></tr>';
  arr.forEach(h=>{
    const tr=document.createElement('tr');
    const rating=h.played===false?`${Number(h.rating).toFixed(1)}<small> 未登场</small>`:`${Number(h.rating).toFixed(1)}`;
    tr.innerHTML=`<td>${h.round}</td><td>${h.home?'主':'客'} ${h.opp}</td>
      <td>${h.score[0]}-${h.score[1]}</td><td>${h.minutes||0}</td>
      <td>${h.goals}/${h.assists}</td><td>${rating}</td>`;
    tbl.appendChild(tr);
  });
  log.innerHTML='';
  log.appendChild(tbl);
}

/* ---------- 训练面板：方向 × 性质 × 子项 × 天数 ---------- */
function renderTrainUI(){
  if(!G) return;
  const lineBox=$('#train-lines'); if(!lineBox) return;
  const avail=TRAIN_LINES.filter(l=>lineAttrs(l.id).length>0);
  if(!avail.some(l=>l.id===trainLine)) trainLine=avail[0].id;

  lineBox.innerHTML=avail.map(l=>`
    <button class="cat-btn${l.id===trainLine?' active':''}" data-line="${l.id}">
      <span class="cat-name">${l.name}</span>
      <span class="cat-sub">${lineAttrs(l.id).map(k=>ATTR_LABEL[k]).join('·')}</span>
    </button>`).join('');

  const natBox=$('#train-natures');
  natBox.innerHTML=TRAIN_NATURES.map(n=>`
    <button class="cat-btn${n.id===trainNature?' active':''}" data-nature="${n.id}">
      <span class="cat-name">${n.name}</span>
      <span class="cat-sub">${n.plus===1?'全线':n.picks+' 项'}</span>
    </button>`).join('');

  const module=currentModule();
  const need=Math.min(module.picks,lineAttrs(module.line).length);
  normalizePicks();

  /* 专项 / 专精：手动选子项；均衡则整条线全练，不需要选 */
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

  /* 天数：只显示 0~6 */
  const dayRow=$('#day-row');
  dayRow.innerHTML=Array.from({length:WEEK_DAYS+1},(_,d)=>`
    <button class="int-btn${d===trainDays?' active':''}" data-days="${d}">${d}</button>`).join('');

  const peek=weekFitnessPreview(module,trainDays);
  const targets=moduleAttrs(module,G,trainPicks);
  const plusStr='+'.repeat(module.plus);
  const attrTxt=targets.map(k=>ATTR_LABEL[k]+plusStr).join('  ');
  /* v1138：回退成百分比数值，配色沿用「<50 红 / <70 橙 / 其余绿」 */
  $('#train-preview').innerHTML=
    `<div class="tp-focus" data-line="${module.line}">${attrTxt}</div>
     <div class="tp-fit"><span class="tp-label">预计体能</span><b style="color:${fitNumColor(peek.afterPct)}">${peek.afterPct}%</b></div>`;

  const over=viewRound>=fixtures.length;
  const confirmed=!!G.trainPlan && G.planRound===viewRound;
  const btn=$('#btn-train');
  btn.disabled=over||G.retired;
  btn.textContent=G.retired?'已退役':over?'本赛季已结束':(confirmed?'更新训练安排':'确认训练安排');
  $('#train-week').textContent=`第 ${Math.min(viewRound+1,fixtures.length||1)} 轮赛前 · ${confirmed?'已确认，可修改':'确认后点底部「继续」开练'}`;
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
  const note = v>8?`综合贡献出色，是球队拿分的重要一环——特点：${shape}。`
    : v>3?`稳定输出，${shape}的特点已经显现。`
    : v>1?'有贡献，但还称不上决定性。'
    : v>-2?'贡献和失误大致相抵，表现中规中矩。'
    : '失误吃掉了贡献，尤其是防守端的丢球责任。';
  $('#impact-note').textContent=note;

  const arr=(G.matchLog||[]).slice().reverse().slice(0,5);
  $('#impact-log').innerHTML=arr.length?arr.map(h=>{
    const imp=typeof h.impact==='number'?h.impact:(h.played===false?null:0);
    if(imp===null) return `<div class="il-row"><span>第 ${h.round} 轮 · ${h.opp}</span><b class="muted">未登场 · 无法评估</b></div>`;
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
        <td class="lg-pos">${r.pos}</td><td class="lg-club">${t.name}</td>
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
    return `<div class="lg-result${me?' me':''}"><span>${h.name}</span><b>${m.gh!=null?m.gh:'-'} : ${m.ga!=null?m.ga:'-'}</b><span>${a.name}</span></div>`;
  });
  $('#lg-results').innerHTML=out.length?out.join(''):'<div class="muted">还没有比赛</div>';
}

/* ---------- 月度成长报告 ---------- */
let reportTimer=null;
function showMonthReport(rep){
  if(!rep) return;
  $('#rp-title').textContent=rep.seasonTail
    ? `第 ${rep.season||G.season} 赛季 · 成长报告`
    : `第 ${rep.idx} 个月 · 成长报告`;
  $('#rp-days').textContent='0';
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
  /* 按角色的比赛戏份归类：偏进攻 → 红，偏组织/衔接 → 黄，偏防守 → 蓝 */
  const atkRoles=['poacher','target','false9','insidef','winger','wingback','AM'];
  const orgRoles=['wideAM','box2box'];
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
  $('#st-expect').textContent=plan.expectMinutes+' 分钟';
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
  $('#st-coach').innerHTML=coach;
  /* 球队预期：只报名次，档位名在「球队目标」和球迷态度里已经有了 */
  const bandDef=TEAM_BANDS.find(b=>b.id===bandOf(G.clubTier,G.clubIdx))||TEAM_BANDS[2];
  const exEl=$('#st-team-expect');
  if(exEl) exEl.textContent=`第 ${bandDef.basePos} 名`;
  /* 球迷态度：一句话精简版（观察期内不下结论） */
  const perf=bandDef.basePos-currentStanding(G);   /* 正 = 比预期好 */
  let fans;
  if(observing) fans='还在观望';
  else if(perf>=2) fans='远超预期，气氛火热';
  else if(perf>=0.5) fans='成绩令人满意';
  else if(perf>-0.5) fans='成绩符合预期';
  else if(perf>-2) fans='低于预期，出现嘘声';
  else fans='深陷泥潭，球迷不满';
  $('#st-fans').innerHTML=fans;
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
  tp.innerHTML=G.trophies.length?
    G.trophies.map(t=>`<span class="trophy-chip">${t.year} ${t.name}</span>`).join(''):
    '<span class="muted">暂无冠军奖杯。</span>';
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
  $('#match-title').textContent=`第 ${roundNo} 轮 · ${fx.home?'主场':'客场'} vs ${fx.opp}`;
  $('#match-hud').style.display='flex';
  $('#match-hud').classList.remove('hud-hidden');
  $('#mh-teams').textContent=`${fx.home?myClubName(G):fx.opp} vs ${fx.home?fx.opp:myClubName(G)}`;
  setHud(0,[0,0],m.startRating||6.0);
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
  full:     ['kickoff','scene','bgGoal','bgNear','sub','benchOn','key','halftime','fulltime'],
  extended: ['bgGoal','bgNear','sub','benchOn','key','halftime','fulltime','kickoff'],
  key:      ['bgGoal','key','halftime','fulltime','kickoff']
};
/* 把一个 beat 归一化成「档位分类键」：bg 要按是否进球再分一次，
   其余类型直接用 type。所有档位过滤都要走这里，不能直接看 b.type。 */
function beatKind(b){
  if(b.type==='bg') return b.near?'bgNear':'bgGoal';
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
  saveGame();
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

   ⚠️ 必须带 token 校验。这一拍是 async 的，玩家完全可能在这 1.1s 内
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

async function runMatchBeats(token){
  const m=matchState.m;
  if(!m.played){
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

  let beats=m.beats;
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
      setHud(b.minute,null,(typeof b.rating==='number')?b.rating:lastRating);
    }
    try{
      const jumped=await renderBeat(b,token,i,beats);
      /* 半场选择了战术：renderBeat 已把 matchState.m 切到对应版本（其 beats
         上半场与战术版逐字一致），这里跳到第一个 46' 后的节拍继续播。
         注意 continue 会跳过循环末尾的 i++，所以 i 直接指向目标节拍本身，
         不能 -1（否则会重放半场拍，弹第二次战术选择） */
      if(jumped==='switch-tempo'||jumped==='switch-cautious'){
        beats=matchState.m.beats;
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
  renderFinal(matchState.m);
  finishPlayback();
}

async function renderBeat(b,token,idx,beats){
  if(b.type==='fulltime'){
    /* v1201.3：赛后评分小记不再显示。
       原来是「实时评分 +4.20 +2.82 … → 最终评分」的逐项明细，
       相当于把引擎的加减法摊开给玩家看 —— 读起来像对账单，
       而且每项 450ms 的停留把终场拖得很长。
       现在只把评分与比分落到 HUD 上，直接进结果页。 */
    setHud(90,b.score,b.rating);
    return;
  }
  if(b.type==='kickoff'){
    stage(`<div class="stage center">
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    setHud(0,[0,0],matchState.m.startRating||6.0);
    await wait(640);
  } else if(b.type==='benchOn'){
    setHud(b.minute,[0,0],matchState.m.startRating||6.4);
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    /* 进球要有「回神」的时间：比分变化先落地，再继续下一分钟 */
    await wait(600);
    if(token!==matchToken) return;
    setHud(b.minute,b.score,(typeof b.rating==='number')?b.rating:null);
    await wait(780);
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
    const TACTICS={
      tempo:{name:'加快节奏',lead:'压上去打对攻',
        body:'阵线整体前压，进攻镜头更多，但成功率下降、体能掉得最快。',
        marks:[['镜头','+','up'],['成功率','−','down'],['体能','−−','down2']]},
      normal:{name:'保持现状',lead:'照上半场继续',
        body:'不改站位与节奏，镜头、成功率、体能都维持上半场的水平。',
        marks:[['镜头','=','flat'],['成功率','=','flat'],['体能','=','flat']]},
      cautious:{name:'保持耐心',lead:'收着踢，等对手露出破绽',
        body:'回收阵线、减少冒险传球。镜头会变少，但成功率和体能更稳。',
        marks:[['镜头','−','down'],['成功率','+','up'],['体能','+','up']]}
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
      tempo:   {nodes:10,succ:'-7%', cost:'+12%',name:'加快节奏'},
      normal:  {nodes:8, succ:'±0', cost:'±0',   name:'保持现状'},
      cautious:{nodes:6, succ:'+10%',cost:'-14%',name:'保持耐心'}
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
    setHud(b.minute,null,(typeof b.rating==='number')?b.rating:null);
    stage(`<div class="stage key-stage">
      <div class="key-moment" id="km">
        <div class="km-minute">${b.minute}'</div>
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
       读起来还是「徽章落定 → 记分牌确认」同一拍，不会拖到下一个镜头。 */
    setHud(b.minute,null,(typeof b.rating==='number')?b.rating:null);
    if(isGoal) hudScoreAfter(b.score,1100);
    await wait(resultMs);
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
       「记分牌先跳」。1100 留足容错，且仍 < tGoal 最短 1500ms。 */
    if(scoreUp){
      setHud(b.minute,null,b.rating);
      hudScoreAfter(b.score,1100);
    }else{
      setHud(b.minute,b.score,b.rating);
    }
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
  setHud(90,m.score,6.0);
  stage(`<div class="stage center">
    <div class="result-kicker">本场比赛你并未上场</div>
    <div class="final-score">${m.score[0]} : ${m.score[1]}</div>
    <div class="final-teams">${home} <span>vs</span> ${away}</div>
    <div class="result-sub">${m.win?'球队取胜':m.draw?'双方战平':'球队失利'} · 你的评分 <b>6.0</b></div>
    <div class="final-note">未登场不计入场均评分</div>
  </div>`);
}

function renderFinal(m){
  const fx=matchState.fx;
  const home=fx.home?myClubName(G):fx.opp;
  const away=fx.home?fx.opp:myClubName(G);
  const res=m.win?'胜':m.draw?'平':'负';
  const defensive=`<div class="fg-item"><b>${m.tackles}</b><span>关键防守</span></div>`;
  const extra=[
    ...(matchState.unl||[]).filter(u=>u&&u.name).map(u=>`成就解锁：${u.name}`)
  ];
  /* 全场结束：顶部 HUD（时间/比分/评分）向上收起，只展示下方数据汇总 */
  $('#match-hud').classList.add('hud-hidden');
  setHud(90,m.score,m.rating);
  stage(`<div class="stage center">
    <div class="final-card ${m.win?'win':m.draw?'draw':'loss'}">
      <div class="result-kicker">全场结束 · ${res}${m.motm?' · 全场最佳':''}</div>
      <div class="final-score">${m.score[0]} : ${m.score[1]}</div>
      <div class="final-teams">${home} <span>vs</span> ${away}</div>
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
  if(m.played) renderFinal(m); else renderNotPlayed(m);
  finishPlayback();
}

function closeMatchLayer(){
  matchToken++;
  /* 结算：matchState.m 此刻指向玩家实际选择的版本（半场可能切过自由发挥） */
  if(pendingSettle && matchState){
    settleMatchWith(matchState.m, pendingSettle.daysTrained, pendingSettle.fx, pendingSettle.roundNo);
    pendingSettle=null;
  }
  matchState=null;
  $('#match-layer').classList.remove('show');
  $('#match-hud').style.display='none';
  $('#btn-match-close').textContent='继续';
  /* 比赛真正结束（玩家点掉结果画面）才刷新主界面数据 */
  renderAll();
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
/* 训练/休息穿插排布：全练或全休只有一种；其余交替穿插 */
function buildWeekSchedule(days){
  const arr=[];
  for(let t=days,r=WEEK_DAYS-days;t>0||r>0;){
    if(t>0){ arr.push('train'); t--; }
    if(r>0){ arr.push('rest'); r--; }
  }
  return arr;
}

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

  const sched=buildWeekSchedule(days);
  const dayNames=['周一','周二','周三','周四','周五','周六'];
  const cat=currentModule();
  $('#tc-title').textContent=`第 ${viewRound+1} 轮 · ${days>0?cat.name:'全周休整'}`;

  /* 建格子。训练日带上 data-line（tech / mind / body），
     颜色由 CSS 按线色取 —— 技术青、精神橙、身体绿。
     JS 只负责"这是哪条线的哪一天"，不写死色值。 */
  const cells=[];
  sched.forEach((kind,i)=>{
    const c=document.createElement('div');
    c.className='tc-day-cell '+(kind==='train'?'training':'resting');
    if(kind==='train') c.dataset.line=cat.line;
    c.innerHTML=`<span class="tc-dc-label">${dayNames[i]}</span>`;
    cal.appendChild(c);
    cells.push({el:c,kind});
  });
  const mc=document.createElement('div');
  mc.className='tc-day-cell matchday';
  mc.innerHTML='<span class="tc-dc-label">比赛</span>';
  cal.appendChild(mc);
  cells.push({el:mc,kind:'match'});

  /* 逐格点亮。330ms/天：260 读起来像加载条，330 才够看清
     「这天是练还是歇」；比赛日多停一拍（520ms）。 */
  for(let i=0;i<cells.length;i++){
    if(token!==trainCineToken.n) return;
    cells[i].el.classList.add('on');
    await wait(cells[i].kind==='match'?520:330);
  }
  if(token!==trainCineToken.n) return;
  await wait(220);                            /* 停在整周亮起的画面上 */

  /* 先算好比赛，再把过场层撤掉（见下方注释），避免中间露出主界面 */
  renderAll();
  const nextMatch=opts.autoMatch!==false && viewRound<fixtures.length && G && !G.retired && G.roundTrained===viewRound;
  if(nextMatch) playMatch(false);
  layer.classList.remove('show');
}
