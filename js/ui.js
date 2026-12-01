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
  bindCoachUI();
  bindDemoteUI();
  $('#btn-match-close').onclick=()=>{
    if(matchState && matchState.playing) skipMatchPlayback();
    else closeMatchLayer();
  };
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
  const reroll=$('#btn-reroll');
  if(reroll) reroll.onclick=()=>{ renderConfirm(); toast('已重新生成属性'); };
  const lgBtn=$('#btn-league-full'); if(lgBtn) lgBtn.onclick=()=>openPanel('ov-league');
  $$('.overlay').forEach(ov=>{
    ov.addEventListener('click',e=>{
      if(e.target!==ov) return;
      if(ov.id==='match-layer'){ closeMatchLayer(); return; }
      ov.classList.remove('show');
    });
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
  else if(id==='ov-impact') renderImpactPanel();
  else if(id==='ov-achv') renderAchv();
  else if(id==='ov-status') renderStatusPanel();
}
function closePanel(id){ const el=$('#'+id); if(el) el.classList.remove('show'); }

/* ============================================================
   角色创建向导：封面（姓名）→ 位置 → 场上角色 → 出身 → 特点+定位球任务 → 确认生成
   ============================================================ */
const wiz={step:0,pos:null,fieldRole:null,origin:null,trait:null,spTask:'none',preview:null};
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
    wiz.step=0; wiz.pos=null; wiz.fieldRole=null; wiz.origin=null; wiz.trait=null; wiz.spTask='none'; wiz.preview=null;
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
  G.cycleRatings=[];      /* 新赛季周期评分清零 */
  G.lowStreakLog=[];      /* 核心球员降级监督清零 */
  refreshRole(G);   /* 赛季开始按当前能力/球队档位刷新角色 */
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
  if(coachNeeded()){ openCoachTalk(); renderCoachUI(); return; }

  /* 本赛季还没确认过安排：先让玩家确认一次 */
  if(!G.trainPlan){ openPanel('ov-train'); toast('先确认本周的训练安排'); return; }

  const p=G.trainPlan;
  const module=findTrainModule(p.line,p.nature)||currentModule();
  /* 先算好「训练前 → 训练后」的体能预览，过场动画要用 */
  const peek=weekFitnessPreview(module,p.days);
  const res=doTraining(p.line,p.nature,p.days,p.picks||[]);
  if(!res.ok){ toast(res.msg); return; }
  /* 同步 UI 选择，保证过场里显示的模块名与玩家确认的一致 */
  trainLine=p.line; trainNature=p.nature;
  /* 逐日推进的训练过场，结束后自动进入比赛 */
  playTrainingCinematic(p.days,[],{peek,autoMatch:true});
}

/* ---------- 比赛流程 ---------- */
/* 待结算的比赛上下文：播放模式在比赛层关闭时才入账（半场可能切换版本） */
let pendingSettle=null;
/* ---------- 主教练训话（核心球员连续 5 场 <6.5 被降级时） ---------- */
const DEMOTE_TALKS=[
  {say:'五场比赛，一场像样的发挥都没有。我给过你核心的位置，是你自己把它弄丢的。',
   note:'定位调整：核心球员 → 常规先发。想拿回来，就用场上表现说话。'},
  {say:'我把你当核心，你连续五场都在梦游。球衣不是按名气发的，是按状态发的。',
   note:'定位调整：核心球员 → 常规先发。恢复状态之前，先做好本职工作。'},
  {say:'看看你最近五场的评分——这不是我认识的那个人。位置我可以再给，但得你自己赢回来。',
   note:'定位调整：核心球员 → 常规先发。重新证明自己之后再来谈核心。'}
];
function showDemoteTalk(){
  const t=DEMOTE_TALKS[ri(0,DEMOTE_TALKS.length-1)];
  $('#demote-say').textContent=t.say;
  $('#demote-note').textContent=t.note;
  $('#demote-layer').classList.add('show');
}
function bindDemoteUI(){
  const ok=$('#demote-ok');
  if(ok) ok.onclick=()=>{ $('#demote-layer').classList.remove('show'); saveGame(); };
}

/* 用指定的比赛对象结算本周：数据/成长/身价/成就/存档 */
function settleMatchWith(m,daysTrained,fx,roundNo){
  const wasKey=G.roleId==='key';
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
  /* 核心球员被降级：结算入账后弹主教练训话（比赛层关闭时序里处理） */
  if(wasKey && G.roleId==='starter' && G.roleDemoted){
    G.roleDemoted=false;
    setTimeout(showDemoteTalk,350);
  }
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
  const mT=simMatch(G,fx.opp,fx.home,'normal');
  /* 防御：simMatch 异常返回时兜底重试一次（缓存混载等极端情况），保证 beats 一定是数组 */
  if(!mT || !Array.isArray(mT.beats)){
    toast('比赛数据异常，已自动重试');
    mT=simMatch(G,fx.opp,fx.home,'normal');
  }
  /* 提取上半场种子：关键点分钟 + 上半场背景进球（分钟+side）+ 半场结束比分 */
  const h1KeyTimes=[...new Set(mT.beats.filter(b=>b.type==='key'&&b.minute<=45).map(b=>b.minute))];
  const h1BgTimes=mT.beats.filter(b=>b.type==='bg'&&b.minute<=45).map(b=>({minute:b.minute,side:b.side}));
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
      keyPasses:lastStatBeat.keyPasses,saves:lastStatBeat.saves,tackles:lastStatBeat.tackles,
      concededPersonal:lastStatBeat.concededPersonal||0}:null,
    h1Fit:halfFit,
    h1Subbed:!!(mT.beats.find(b=>b.type==='sub'&&b.minute<=45)),
    h1SubMinute:(mT.beats.filter(b=>b.type==='sub'&&b.minute<=45).pop()||{}).minute||0};
  /* 两种战术版本的下半场：都从战术版半场状态续踢 */
  /* 上半场 beats 模板（含 kickoff/半场拍）：必须先于 mF/mC 合并声明 */
  const h1BeatsTemplate=mT.beats.filter(b=>b.minute<=45 || b.type==='halftime' || b.type==='kickoff');
  const mF=simMatch(G,fx.opp,fx.home,'tempo',h1Seed);
  const mC=simMatch(G,fx.opp,fx.home,'cautious',h1Seed);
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
      `（攻 ${(s.impactAtk||0).toFixed(1)} / 策 ${(s.impactOrg||0).toFixed(1)} / 守 ${(s.impactDef||0).toFixed(1)}）`}),  s=>({k:'球队动向', v:s.loanExpired?'租借期满，待你决定去向（归队 / 续租 / 转会）':
        s.promoted?'升级成功！':s.relegated?'不幸降级…':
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
       满额目标 = 该位置顶级球员一个赛季的合理产出 */
  const GRADE_TARGET={
    前锋: {impact:26, tip:'球+助+射正',        detail:{goals:15, assists:6}},
    边锋: {impact:24, tip:'球+助+关键传球',    detail:{goals:10, assists:10}},
    中场: {impact:22, tip:'助+关键传球+对抗',  detail:{goals:6,  assists:10}},
    边后卫:{impact:18, tip:'关键防守+传中助攻', detail:{goals:3,  assists:6}},
    后卫: {impact:16, tip:'关键防守+定位球',   detail:{goals:4,  assists:2}}
  };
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
  $('#rp-title').textContent=s.season+' 赛季 · '+s.club;
  $('#rp-sub').textContent=tierName(s.tier)+' · '+s.age+' 岁 · 第 '+G.season+' 赛季生涯';
  const rows=$('#rp-rows'); rows.innerHTML='';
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
  const gEl=$('#rp-grade');
  gEl.textContent='—';
  gEl.className='rp-grade '+grade.cls;
  $('#rp-grade-note').textContent='';
  $('#rp-confirm').style.visibility='hidden';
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
    $('#rp-grade-note').textContent=grade.note;
    await wait(500);
    if(token!==trainCineToken.n) return;
    $('#rp-confirm').style.visibility='visible';
  })();

  $('#rp-confirm').onclick=()=>{
    if(token!==trainCineToken.n) return;
    $('#report-layer').classList.remove('show');
    /* 进入休赛期界面：合同 / 报价 / 租借 / 退役 都在这儿处理 */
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
  const bandName={title:'争冠',upper:'中上游',safe:'中游',releg:'保级'}[bandId]||'中游';
  const bandNote={
    title:'俱乐部目标是冠军，容错率很低——踢不好就会被换掉。',
    upper:'球队想往上冲，你的表现会被拿来和竞争对手比。',
    safe:'中游球队，稳定发挥就能保住位置。',
    releg:'保级压力大，教练更需要能立刻上场的人。'
  }[bandId]||'稳定发挥就有机会。';
  $('#it-kicker').textContent=`第 ${G.season} 赛季 · ${G.age} 岁`;
  $('#it-club').textContent=G.clubName||clubName(G.clubTier,G.clubIdx);
  $('#it-tier').textContent=tierName(G.clubTier);
  $('#it-band').textContent=bandName;
  $('#it-role').textContent=ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—';
  $('#it-note').textContent=bandNote;
  $('#ov-intro').classList.add('show');
  const ok=$('#btn-intro-ok');
  if(ok) ok.onclick=()=>{ $('#ov-intro').classList.remove('show'); saveGame(); };
}

/* ============================================================
   休赛期：当前合同 / 购买报价 / 租借意愿 / 退役
   ============================================================ */
function offerKind(o){ return o.kind||'contract'; }
function buyOffers(){ return (G&&G.offers||[]).filter(o=>['contract','upgrade','sell','renew','return'].includes(offerKind(o))); }
function loanOffers(){ return (G&&G.offers||[]).filter(o=>offerKind(o)==='loan'); }

function showOffseason(){
  switchScreen('offseason');
  renderOffseason();
  saveGame();
}

function renderOffseason(){
  if(!G) return;
  const os=G.offseasonInfo||{};
  $('#os-title').textContent=`第 ${G.season} 赛季 · 休赛期`;
  const club=G.clubName||clubName(G.clubTier,G.clubIdx);
  $('#os-sub').textContent=`${club} · ${tierName(G.clubTier)}`;

  /* 合同 */
  $('#os-contract-main').textContent=`${G.contractYears>0?G.contractYears+' 年':'即将到期'}`;
  $('#os-contract-sub').textContent=`周薪 ${moneyWk(G.salary)} · 定位 ${ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'}`;

  /* 报价 */
  const buys=buyOffers(), loans=loanOffers();
  $('#os-offers-count').textContent=buys.length;
  $('#os-offers-sub').textContent=buys.length?`来自 ${[...new Set(buys.map(o=>tierName(o.tier)))].join(' / ')}`:'暂时没人问价';
  $('#os-loans-count').textContent=loans.length;
  $('#os-loans-sub').textContent=loans.length?'球队想把你租出去练级':'没有租借动向';

  /* 退役 */
  const canRetire=G.age>=30;
  $('#os-retire-main').textContent=canRetire?'可以退役':'还不能退役';
  $('#os-retire-sub').textContent=canRetire?`${G.age} 岁 · 已踢 ${G.careerStats.apps} 场`:`${G.age} 岁，30 岁后才考虑挂靴`;
}

function filterOffers(kinds){
  return (G.offers||[]).filter(o=>kinds.includes(offerKind(o)));
}

function bindOffseason(){
  const c=$('#os-contract'); if(c) c.onclick=()=>{ renderContract(); openPanel('ov-contract'); };
  const o=$('#os-offers');
  if(o) o.onclick=()=>{
    const list=filterOffers(['contract','upgrade','sell','renew','return']);
    if(!list.length){ toast('本赛季没有球队报价'); return; }
    showOffers({kinds:['contract','upgrade','sell','renew','return']});
  };
  const l=$('#os-loans');
  if(l) l.onclick=()=>{
    const list=filterOffers(['loan']);
    if(!list.length){ toast('没有租借请求'); return; }
    showOffers({kinds:['loan']});
  };
  const r=$('#os-retire');
  if(r) r.onclick=()=>{
    if(G.age<30){ toast('30 岁之后才考虑退役'); return; }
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

/* 合同到期又没做选择 → 默认续约（不会出现「无合同球员」） */
function ensureContract(){
  if(!G || G.contractYears>0) return;
  const idx=(G.offers||[]).findIndex(o=>offerKind(o)==='renew');
  if(idx>=0){ acceptOffer(idx); return; }
  /* 极端情况：连续约报价都没有，直接按当前条件续一年 */
  G.contractYears=1;
  G.lastTransferNews={
    kicker:'续约快讯',
    title:`${G.name}与${G.clubName||clubName(G.clubTier,G.clubIdx)}完成续约`,
    sub:`${tierName(G.clubTier)} · 周薪 ${moneyWk(G.salary)}`,
    lines:[{who:'俱乐部官方',text:'双方就一年短约达成一致。'}]
  };
}

function renderContract(){
  const body=$('#contract-body'); if(!body) return;
  const band={title:'争冠',upper:'中上游',safe:'中游',releg:'保级'}[bandOf(G.clubTier,G.clubIdx)]||'中游';
  const rows=[
    ['俱乐部', `${clubName(G.clubTier,G.clubIdx)}（${tierName(G.clubTier)}）`],
    ['球队目标', band],
    ['承诺定位', ROLE_PLAN[G.roleId]?ROLE_PLAN[G.roleId].name:'—'],
    ['周薪', moneyWk(G.salary)+' / 周'],
    ['合同剩余', `${Math.max(0,G.contractYears)} 年`],
    ['身价', moneyW(G.marketValue)]
  ];
  body.innerHTML=rows.map(([k,v])=>`<div class="ct-row"><span>${k}</span><b>${v}</b></div>`).join('');
}

/* 休赛期推进：几行字幕 + 一条转会新闻，然后回到比赛界面 */
async function playOffseasonCine(){
  const layer=$('#os-cine'), lines=$('#osc-lines'), news=$('#osc-news');
  const token=trainCineToken();
  layer.classList.add('show');
  $('#osc-title').textContent=`休赛期 · 第 ${G.season} 赛季`;
  lines.innerHTML=''; news.style.display='none'; news.textContent='';
  const beats=[
    `赛季结束，${clubName(G.clubTier,G.clubIdx)}进入休整`,
    G.relegatedThisSeason?'降级的苦涩还在，球队需要重新证明自己':
    G.promotedThisSeason?'升级的喜悦还没散去':'球队开始规划下赛季',
    '转会窗口开启……',
    '体检、谈判、签字，一切尘埃落定'
  ];
  for(const b of beats){
    if(token!==trainCineToken.n) return;
    const d=document.createElement('div');
    d.className='osc-line'; d.textContent=b;
    lines.appendChild(d);
    await wait(520);
  }
  if(token!==trainCineToken.n) return;
  /* 生成新闻：有转会就写转会，否则写留队 */
  const moved=G.lastTransferNews||null;
  news.style.display='block';
  const goBtn=document.createElement('button');
  goBtn.className='btn primary';
  goBtn.id='btn-newseason';
  goBtn.style.cssText='margin-top:12px;width:100%';
  goBtn.textContent='进入新赛季';
  if(moved && typeof moved==='object'){
    news.innerHTML=`
      <div class="on-kicker">${moved.kicker}</div>
      <div class="on-title">${moved.title}</div>
      <div class="on-sub">${moved.sub}</div>
      <div class="on-body">${moved.lines.map(l=>
        `<div class="on-line"><b>${l.who}</b><span>${l.text}</span></div>`).join('')}</div>`;
  }else{
    news.textContent=moved||`${G.name} 与 ${clubName(G.clubTier,G.clubIdx)} 完成续约，继续留在${tierName(G.clubTier)}。`;
  }
  /* 不再自动跳转：把「进入新赛季」交给玩家点，节奏由他控制 */
  news.appendChild(goBtn);
  goBtn.onclick=()=>{
    if(token!==trainCineToken.n) return;
    layer.classList.remove('show');
    offseasonPending=false;
    switchScreen('main');
    renderAll();
    /* 先介绍处境，再谈定位 */
    setTimeout(()=>{ showSeasonIntro(); },220);
    setTimeout(()=>{ ensureCoach(); },520);
    saveGame();
  };
  news.scrollIntoView && news.scrollIntoView({block:'nearest'});
}

/* ---------- 转会 / 求购 / 出售·租借 报价 ---------- */
const OFFER_INFO={
  contract:{kicker:'合同到期 · 转会邀请', accept:'接受报价', stay:'留队'},
  upgrade :{kicker:'高一级俱乐部求购',     accept:'转会加盟', stay:'拒绝 · 留队'},
  sell    :{kicker:'球队挂牌出售',         accept:'同意转会', stay:'拒绝 · 留队'},
  loan    :{kicker:'球队安排租借',         accept:'同意租借', stay:'拒绝 · 留队'},
  return  :{kicker:'母队召回',             accept:'归队',     stay:'暂不归队'},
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
    const row=o.kind==='loan'
      ? `<div class="offer-row">租借 ${o.years} 年 · 周薪 ${moneyWk(o.salary)}</div>`
      : `<div class="offer-row">周薪 ${moneyWk(o.salary)} · ${o.years} 年合同</div>`;
    const bandTxt={title:'争冠',upper:'中上游',safe:'中游',releg:'保级'}[o.band]||'';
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
      toast(o.kind==='loan'?`你租借加盟 ${o.club}！`:`你转会至 ${o.club}！`);
      syncSeason();               /* 更换俱乐部 → 按新联赛重排赛程 */
      renderAll(); saveGame();
    };
    const stay=document.createElement('button');
    stay.className='btn small'; stay.style.cssText='background:var(--bg);color:var(--ink)';
    stay.textContent=info.stay;
    stay.onclick=()=>{
      G.offers=[]; G.contractYears=Math.max(G.contractYears,1);
      $('#offer-layer').classList.remove('show');
      toast('你选择留守球队。');
      renderAll(); saveGame();
    };
    d.appendChild(b); d.appendChild(stay);
    box.appendChild(d);
  });
  $('#offer-layer').classList.add('show');
}

/* ---------- 渲染 ---------- */
function renderAll(){
  if(G&&!G.retired&&typeof ensureCoach==='function'&&ensureCoach()) { /* 教练沟通优先 */ }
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

/* 主界面四宫格按可视高度收缩，保证整屏不出现纵向滚动 */
function fitTiles(){
  const tiles=$('.tiles'); if(!tiles) return;
  const top=tiles.getBoundingClientRect().top;
  if(top<=0) return;
  const reserve=88;
  const avail=window.innerHeight-top-reserve;
  const max=Math.max(72,Math.floor((avail-10)/2));
  tiles.style.setProperty('--tile-max',max+'px');
}
window.addEventListener('resize',()=>{ if(G) fitTiles(); });

function renderTop(){
  if(!G) return;
  $('#v-name').textContent=G.name;
  $('#v-pos').textContent=G.position;
  $('#v-age').textContent=G.age+' 岁';
  $('#v-club').textContent=`${clubName(G.clubTier,G.clubIdx)} · ${tierName(G.clubTier)}`;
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
  const ca=calcCA(G);
  $('#tile-ca').textContent=starsText(caStars(ca));
  $('#tile-attr-sub').textContent=`潜力 ${starsText(caStars(G.potential))} · ${pctText(ca,G.clubTier)}`;

  const over=viewRound>=fixtures.length;
  const plan=G.trainPlan;
  const module=plan?findTrainModule(plan.line,plan.nature):currentModule();
  const planDays=plan?plan.days:trainDays;
  const confirmed=!!plan && G.planRound===viewRound;
  $('#tile-train-main').textContent=G.retired?'已退役':over?'赛季结束':(module?module.name:'未安排');
  $('#tile-train-sub').textContent=G.retired||over?'—':`每周 ${planDays} 天${confirmed?' · 已确认':' · 待确认'}`;
  /* 预期体能：按当前安排推算下周开场体能。
     v1138：按玩家要求回退成百分比数值（五档那套「完美/充足/…」界面不再显示，
     五档计算本身保留，换人线仍按 40% 判定）。
     数值为主、颜色为辅：<50% 红 / <70% 橙 / 其余绿，一眼看出危险，不用读数字。 */
  const peek=weekFitnessPreview(module||currentModule(),planDays);
  const peekColor=fitNumColor(peek.afterPct);
  $('#tile-train-foot').innerHTML=G.retired||over?'—':
    `预期体能 <span style="color:${peekColor}">${peek.afterPct}%</span>`;
  $('#tile-train-foot').className='t-foot';

  /* 出场提示：下一场预期定位 + 预期上场时间 + 球队档位/排名 */
  const appr=appearancePlan(G);
  if(G.retired || over){
    $('#tile-role').textContent='赛季结束';
    $('#tile-minutes').textContent='等待赛季结算';
    $('#tile-play-foot').textContent='—';
  }else{
    $('#tile-role').textContent=appr.role;
    $('#tile-minutes').textContent=`预期上场 ${appr.expectMinutes} 分钟`;
    $('#tile-play-foot').textContent=`球队排名：第 ${currentStanding(G)} 名`;
  }

  /* 数据方格：本赛季核心数据 */
  const s=G.seasonStats;
  const avg=s.ratings.length?Math.round(s.ratings.reduce((a,b)=>a+b,0)/s.ratings.length*10)/10:0;
  $('#m-data-main').textContent=`${s.apps} 场`;
  $('#m-data-sub').textContent=`${s.goals} 球 · ${s.assists} 助攻`;
  /* 数据格底部只显示联赛名次——分差/分区信息在联赛面板看，这里保持简洁 */
  if(G.league){
    const pos=leaguePos(G.league,G.clubIdx);
    $('#m-data-foot').textContent=`联赛第 ${pos} 名`;
  }else{
    $('#m-data-foot').textContent=`场均评分 ${avg?avg.toFixed(1):'—'}`;
  }

  /* 个人影响方格 */
  const S=G.seasonStats||{};
  const iv=impactTotal(), atk=S.impactAtk||0, org=S.impactOrg||0, def=S.impactDef||0;
  const im=$('#tile-impact-main'), isb=$('#tile-impact-sub'), iff=$('#tile-impact-foot');
  if(im){
    im.textContent=(iv>0?'+':'')+iv.toFixed(1);
    im.className='t-main '+(iv>0.5?'up-txt':iv<-0.5?'down-txt':'');
    if(isb) isb.textContent=`攻 ${atk.toFixed(1)} · 策 ${org.toFixed(1)} · 守 ${def.toFixed(1)}`;
    if(iff) iff.textContent=iv>6?'关键贡献 ›':iv>1?'稳定加分 ›':iv>-1.5?'影响有限 ›':'拖了后腿 ›';
  }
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

  /* 联赛摘要 */
  if(G.league){
    const nm=$('#lv-name'), rd=$('#lv-round');
    if(nm) nm.textContent=tierName(G.clubTier);
    if(rd) rd.textContent=`第 ${Math.min(G.league.round+1,fixtures.length||38)} / ${fixtures.length||38} 轮`;
    renderLeagueInto($('#lv-summary'),6);
  }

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
    `<div class="tp-focus">${attrTxt}</div>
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
function renderLeagueInto(el,limit){ if(el) el.innerHTML=leagueTableHtml(limit||6); }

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
  $('#rp-title').textContent=`第 ${rep.idx} 个月 · 成长报告`;
  $('#rp-days').textContent='0';
  $('#rp-match').innerHTML= rep.apps
    ? `${rep.apps} 场比赛 · ${rep.goals} 球 ${rep.assists} 助攻 · 场均 ${rep.avg.toFixed(1)}`
    : '本月没有出场';
  const grid=$('#rp-growth');
  /* 成长来源：本月涨的等级里，训练和比赛各占多少。
     用一条分段条表现比例 —— 比「训练 8 级、比赛 3 级」两个数字更快读懂，
     数字放在每段的标签里，两者都有。 */
  const srcBox=$('#rp-src');
  if(srcBox){
    if(rep.lvTotal>0){
      srcBox.style.display='';
      $('#rp-src-total').textContent=`本月 +${rep.lvTotal} 级`;
      const tSeg=$('#rp-src-train'), mSeg=$('#rp-src-match');
      tSeg.style.flex=`${Math.max(rep.trainPct,0)} 1 0`;
      mSeg.style.flex=`${Math.max(rep.matchPct,0)} 1 0`;
      tSeg.querySelector('b').textContent=rep.trainPct+'%';
      mSeg.querySelector('b').textContent=rep.matchPct+'%';
      /* 占比过小时把文字藏掉，否则会挤成竖排 */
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

/* ---------- 教练沟通面板 ---------- */
let coachPick=null;
function renderCoachUI(){
  if(!G||!G.coach) return;
  const c=G.coach;
  coachPick=c.recommend;
  $('#coach-title').textContent=`教练沟通 · ${c.name}`;
  $('#coach-say').innerHTML=
    `当前实力：<b>${c.caStars}★</b>，推荐定位：<b>${c.recommendName}</b>`;
  $('#coach-roles').innerHTML=c.options.map(o=>`
    <button class="coach-role${o.id===c.recommend?' recommended':''}${o.locked?' locked':''}" data-role="${o.id}">
      <span class="cr-name">${o.name}<em class="cr-tag">${o.tag}</em></span>
      <span class="cr-note">${o.brief}</span>
    </button>`).join('');
  $('#coach-note').textContent=c.cycleAvg>0
    ?`本周期 ${c.rounds} 轮 · 上一周期场均 ${c.cycleAvg.toFixed(1)}${c.cycleAvg>=6.5?' · 表现达标，可申请核心球员':' · 场均 6.5+ 才能申请核心球员'}`
    :`本周期 ${c.rounds} 轮 · 场均 6.5+ 才能申请核心球员`;
  $('#coach-layer').classList.add('show');
}
/* 进入主界面/每次渲染时检查是否需要教练沟通 */
let offseasonPending=false;   /* 赛季结算 → 休赛期 → 进入新赛季 期间为 true */
function ensureCoach(){
  if(!G||G.retired) return false;
  /* 结算与休赛期期间不弹教练：沟通要等新赛季真正开始 */
  if(offseasonPending) return false;
  const os=$('#offseason');
  if(os && os.classList.contains('active')) return false;
  if($('#coach-layer').classList.contains('show')) return true;
  if(coachNeeded()){ openCoachTalk(); renderCoachUI(); return true; }
  return false;
}
function bindCoachUI(){
  $('#coach-roles').addEventListener('click',e=>{
    const b=e.target.closest('.coach-role'); if(!b) return;
    const c=G&&G.coach; if(!c) return;
    const opt=c.options.find(o=>o.id===b.dataset.role);
    if(!opt||opt.locked){ toast('教练不接受这个定位。'); return; }
    coachPick=opt.id;
    $$('#coach-roles .coach-role').forEach(el=>el.classList.toggle('picked',el.dataset.role===coachPick));
  });
  $('#coach-confirm').onclick=()=>{
    const r=chooseRole(coachPick);
    $('#coach-layer').classList.remove('show');
    toast(r.msg);
    renderAll(); saveGame();
  };
}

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
    /* 主导线加粗标记：>90% 效率即「本角色的吃饭线」 */
    const dom=eff>=0.97?' dom-line':'';
    /* v1136：玩家要求去掉「吃重 N%」「效率 N%」两个标记。
       这两枚标签把「你该练哪条线」直接算成百分比摊在脸上，
       属性页变成了报表，反而盖过了属性数字本身。
       dom-line 保留 —— 它是配色（边框染色 + 标题加重），
       不显示任何数字，只是让吃饭线看起来更「亮」一点。 */
    return `
    <div class="attr-group line-${ln}${dom}">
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

/* ---------- 现状面板：定位/预期时间/教练态度/球队定位/球迷态度 ---------- */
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
  /* 教练态度：只留一句态度本身，不再复述定位 */
  let coach;
  if(recentAvg==null) coach='还在观察你';
  else if(recentAvg>=7.5) coach='位置稳固';
  else if(recentAvg>=6.8) coach='信任持续';
  else if(recentAvg>=6.2) coach='需要更稳定';
  else if(recentAvg>=5.6) coach='竞争加剧';
  else coach='可能失去位置';
  $('#st-coach').innerHTML=coach;
  /* 球迷态度：一句话精简版 */
  const bandDef=TEAM_BANDS.find(b=>b.id===TIER_BAND_MAP[G.clubTier][G.clubIdx]);
  const perf=bandDef.basePos-currentStanding(G);   /* 正 = 比预期好 */
  let fans;
  if(perf>=2) fans='远超预期，气氛火热';
  else if(perf>=0.5) fans='成绩令人满意';
  else if(perf>-0.5) fans='成绩符合预期';
  else if(perf>-2) fans='低于预期，出现嘘声';
  else fans='深陷泥潭，球迷不满';
  $('#st-fans').innerHTML=fans;
}

/* ---------- 生涯页（每场同步更新） ---------- */
function renderCareer(){
  const valEl=$('#career-value');
  if(valEl){
    valEl.textContent=G.marketValue>=10000
      ? moneyW(G.marketValue)
      : moneyW(G.marketValue);
  }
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
      let stand=h.loanReturn?'租借':
        h.standing===1?'1（冠军）':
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
  $('#mh-teams').textContent=`${fx.home?clubName(G.clubTier,G.clubIdx):fx.opp} vs ${fx.home?fx.opp:clubName(G.clubTier,G.clubIdx)}`;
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
   key      关键：只播关键镜头（进球/助攻/扑救/关键防守）+ 半场 + 终场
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
   - fulltime 也保留，用来展示终场评分结算。 */
const CAM_KEEP={
  full:     ['kickoff','scene','bg','sub','benchOn','key','halftime','fulltime'],
  extended: ['bg','sub','benchOn','key','halftime','fulltime','kickoff'],
  key:      ['key','halftime','fulltime','kickoff']
};
function camMode(){
  const m=(G&&G.camMode)||'full';
  return CAM_MODES.indexOf(m)>=0?m:'full';
}
function setCamMode(mode){
  if(CAM_MODES.indexOf(mode)<0) return;
  if(G) G.camMode=mode;
  renderCamSwitch();
  saveGame();
  /* 切到更简的档位时，当前这一拍可能正好是被裁掉类型的长镜头
     （比如「加快节奏」后的铺垫）。这里打断正在 await 的 renderBeat，
     然后从当前进度续播——已看过的镜头不会重播。 */
  if(matchState && matchState.playing){
    const resume=Math.max(0,matchState.beatIdx||0);
    matchToken++;                 /* 让旧的 await 立即失效 */
    const t=matchToken;
    resumeMatchBeats(t,resume);
  }
}
/* 从指定下标续播（镜头切换专用）：不重播已经看过的镜头 */
async function resumeMatchBeats(token,from){
  if(!matchState) return;
  matchState.playing=true;
  $('#btn-match-close').textContent='跳过';
  const m=matchState.m;
  const beats=m.beats;
  let i=clamp(from,0,beats.length);
  let lastScore=[0,0], lastRating=(m.startRating||6.4), lastMin=0;
  while(i<beats.length){
    const b=beats[i];
    if(token!==matchToken) return;
    matchState.beatIdx=i;
    const keep=CAM_KEEP[camMode()]||CAM_KEEP.full;
    if(keep.indexOf(b.type)<0){
      if(typeof b.minute==='number') lastMin=b.minute;
      if(b.score) lastScore=b.score;
      if(typeof b.rating==='number') lastRating=b.rating;
      i++;
      continue;
    }
    try{
      const jumped=await renderBeat(b,token,i,beats);
      if(jumped==='switch-tempo'||jumped==='switch-cautious'){
        const nb=matchState.m.beats;
        i=nb.findIndex(x=>typeof x.minute==='number' && x.minute>45);
        if(i<0) i=nb.length;
        continue;
      }
    }catch(err){
      console.warn('beat render failed',b,err);
    }
    if(token!==matchToken) return;
    i++;
  }
  renderFinal(matchState.m);
  finishPlayback();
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
    if(keep.indexOf(b.type)<0){
      if(typeof b.minute==='number') lastMin=b.minute;
      if(b.score) lastScore=b.score;
      if(typeof b.rating==='number') lastRating=b.rating;
      i++;
      continue;
    }
    /* 补上被跳过时段的 HUD 状态：只在本拍没有自带比分时补，避免覆盖 */
    if(b.type==='key' && lastMin && !b.__hudCaught){
      b.__hudCaught=true;
      setHud(b.minute,b.score||lastScore,(typeof b.rating==='number')?b.rating:lastRating);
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
    /* 终场评分结算：解释「实时评分 → 最终评分」的每一步 */
    setHud(90,b.score,b.rating);
    const pre=(typeof b.preRating==='number')?b.preRating:b.rating;
    const rows=(b.adjust||[]).map(a=>{
      const sign=a.v>=0?'+':'';
      return `<div class="ft-row"><span>${a.label}</span><b>${sign}${a.v.toFixed(2)}</b></div>`;
    }).join('');
    stage(`<div class="stage center">
      <div class="half-badge">终场评分</div>
      <div class="ft-calc">
        <div class="ft-base"><b>${pre.toFixed(1)}</b><span>实时评分</span></div>
        ${rows}
        <div class="ft-result"><b>${b.rating.toFixed(1)}</b><span>最终评分</span></div>
      </div>
    </div>`);
    await wait(Math.min(900+(b.adjust||[]).length*450, 2600));
    return;
  }
  if(b.type==='kickoff'){
    stage(`<div class="stage center">
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    setHud(0,[0,0],matchState.m.startRating||6.0);
    await wait(750);
  } else if(b.type==='benchOn'){
    setHud(b.minute,[0,0],matchState.m.startRating||6.4);
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="scene-text">${b.text}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    /* 进球要有「回神」的时间：比分变化先落地，再继续下一分钟 */
    await wait(700);
    if(token!==matchToken) return;
    setHud(b.minute,b.score,(typeof b.rating==='number')?b.rating:null);
    await wait(900);
  } else if(b.type==='scene'){
    /* 非关键时刻不报时间：文字逐字错峰波动，代替一块静止的文本。
       v1136：时长按字数给，不再按档位给。一屏 20 个字和 40 个字
       本来就该停不一样久，这才叫「够读完一句」；
       档位不再是这里的变量（见文件上方 CAM_MODES 的说明）。 */
    setHud(null,null,null);
    stage(`<div class="stage center scene-stage">
      <div class="scene-text">${b.text}</div>
    </div>`);
    await wait(900+clamp(textLen(b.text)*55,0,700));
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
      await wait(900);
      if(token!==matchToken) return;
      return;
    }
    stage(`<div class="stage center ht-stage">
      <div class="half-badge">半场 ${b.score[0]}-${b.score[1]}</div>
      <div class="ht-title">下半场怎么踢？<span class="ht-sub">你是核心球员，这一嗓子由你喊</span></div>
      <div class="ht-opts">
        <button class="ht-opt ht-hot" data-tac="tempo">
          <span class="ht-ico">▲</span>
          <span class="ht-main">
            <b>加快节奏</b>
            <em>压上去打对攻</em>
            <span class="ht-marks"><span>镜头 <b class="up">+</b></span><span>成功率 <b class="down">−</b></span><span>体能 <b class="down2">−−</b></span></span>
          </span>
        </button>
        <button class="ht-opt ht-mid" data-tac="normal">
          <span class="ht-ico">●</span>
          <span class="ht-main">
            <b>保持现状</b>
            <em>照上半场继续</em>
            <span class="ht-marks"><span>镜头 <b class="flat">=</b></span><span>成功率 <b class="flat">=</b></span><span>体能 <b class="flat">=</b></span></span>
          </span>
        </button>
        <button class="ht-opt ht-cool" data-tac="cautious">
          <span class="ht-ico">▼</span>
          <span class="ht-main">
            <b>保持耐心</b>
            <em>收着踢，等对手露出破绽</em>
            <span class="ht-marks"><span>镜头 <b class="down">−</b></span><span>成功率 <b class="up">+</b></span><span>体能 <b class="up">+</b></span></span>
          </span>
        </button>
      </div>
    </div>`);
    const chosen=await new Promise(res=>{
      $$('.ht-opt').forEach(btn=>{
        btn.onclick=()=>{
          $$('.ht-opt').forEach(x=>x.classList.remove('picked'));
          btn.classList.add('picked');
          setTimeout(()=>res(btn.dataset.tac),180);
        };
      });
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
    await wait(1500);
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
    await wait(1500);
  } else if(b.type==='bg'){
    /* 用实时评分（b.rating），不能取 m.rating（全场最终值含赛果加成，会先显示终点分） */
    setHud(b.minute,b.score,(typeof b.rating==='number')?b.rating:null);
    stage(`<div class="stage center">
      <div class="km-minute ev-minute">${b.minute}'</div>
      <div class="scene-text">${b.text}</div>
      <div class="score-chip ${b.side===1?'lost':'gain'}">${b.score[0]} - ${b.score[1]}</div>
      <div class="waiting"><i></i><i></i><i></i></div>
    </div>`);
    await wait(1000+clamp(textLen(b.text)*45,0,500));
  } else if(b.type==='key'){
    setHud(b.minute,null,null);
    /* 关键镜头：铺垫 900ms、结果进球 1900ms / 其余 1500ms。
       v1136：这三个数是固定值，不再随档位缩放。
       旧版 key 档把铺垫砍到 420ms、结果砍到 950ms —— 那不是在「省镜头」，
       是在加速播放，读文字的人根本跟不上。档位要省时间就少播几拍，
       不该让留下的每一拍都变得仓促。 */
    const tOpen=900;
    const tGoal=b.highlight==='goal'||b.highlight==='assist'?1900:1500;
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
    const cls=b.highlight==='goal'?'goal':b.highlight==='assist'?'assist':b.highlight==='save'?'save':b.highlight==='block'?'block':b.highlight==='bad'?'bad':'good';
    const badge=b.highlight==='goal'?'进球':b.highlight==='assist'?'助攻':b.highlight==='save'?'扑救':b.highlight==='block'?'关键防守':b.highlight==='bad'?'':'';
    const slot=km && km.querySelector('.km-outcome-slot');
    if(slot){
      slot.innerHTML=`<div class="km-outcome ${cls}">${badge?`<span class="event-badge">${badge}</span>`:''}<span>${b.outcome}</span></div>`;
    }
    if(km && (b.highlight==='goal'||b.highlight==='assist'||b.highlight==='save')){
      km.classList.add('flash-'+b.highlight);
    }
    setHud(b.minute,b.score,b.rating);
    /* 结果停留时间已由 tGoal 统一给出（进球/助攻 1900ms，其余 1500ms），
       与档位无关。 */
    await wait(tGoal);
  }
}

function renderNotPlayed(m){
  const fx=matchState.fx;
  const home=fx.home?clubName(G.clubTier,G.clubIdx):fx.opp;
  const away=fx.home?fx.opp:clubName(G.clubTier,G.clubIdx);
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
  const home=fx.home?clubName(G.clubTier,G.clubIdx):fx.opp;
  const away=fx.home?fx.opp:clubName(G.clubTier,G.clubIdx);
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
  if(matchState) matchState.playing=false;
  $('#btn-match-close').textContent='继续';
}

function skipMatchPlayback(){
  if(!matchState) return;
  matchToken++;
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

/* 训练过场（v1131 日历滚动版）
   ------------------------------------------------------------
   旧版逐日滚动「今天练了什么」的文案，6 天 × 620ms + 成长 1100ms
   ≈ 6 秒/周，一季 38 周就是 4 分钟纯等待，玩家必跳。
   新版：一周 7 格（6 天 + 比赛日），训练/休息只用一个图标区分，
   整周 1.4 秒翻完，然后一次性给出成长摘要。信息量不减，等待感大减。 */
async function playTrainingCinematic(days,ups,opts){
  opts=opts||{};
  const token=trainCineToken();
  const layer=$('#train-cine');
  const cal=$('#tc-cal');
  const summary=$('#tc-summary');
  layer.classList.add('show');
  $('#ov-train').classList.remove('show');   /* 关闭训练面板，突出过场 */
  if(cal) cal.innerHTML='';
  if(summary){ summary.innerHTML=''; summary.classList.remove('on'); }

  const sched=buildWeekSchedule(days);
  const dayNames=['周一','周二','周三','周四','周五','周六'];
  const cat=currentModule();
  const fitPeek=opts.peek||weekFitnessPreview(cat,days);
  $('#tc-title').textContent=`第 ${viewRound+1} 轮 · ${days>0?cat.name:'全周休整'}`;
  /* 顶栏体能：v1138 回退成数值，形如「体能 71% → 52%」。
     箭头表示这一周净变化的方向，比只报一个数更能说明「这周练亏了/养回来了」。
     结束值用三色提示，训练前那个数不染色（避免两个彩色数字互相抢眼）。 */
  $('#tc-fit').innerHTML=`体能 ${fitPeek.beforePct}% → `
    +`<b style="color:${fitNumColor(fitPeek.afterPct)}">${fitPeek.afterPct}%</b>`;

  /* 建格子：6 天 + 比赛日
     v1136 按玩家要求去掉图标：训练日/休息日/比赛日只靠颜色区分，不写字、不放符号。
     日历本来就是一排色块，读「哪几天是橙的」比读 ◆ ~ ★ 更快。 */
  const cells=[];
  if(cal){
    sched.forEach((kind,i)=>{
      const c=document.createElement('div');
      c.className='tc-day-cell '+(kind==='train'?'training':'resting');
      c.innerHTML=`<span class="tc-dc-label">${dayNames[i]}</span>`;
      cal.appendChild(c);
      cells.push({el:c,kind});
    });
    const mc=document.createElement('div');
    mc.className='tc-day-cell matchday';
    mc.innerHTML=`<span class="tc-dc-label">比赛</span>`;
    cal.appendChild(mc);
    cells.push({el:mc,kind:'match'});
  }

  /* 以「翻日历」的节奏点亮。v1135 放慢：
     旧版 180ms/天，整周 1.4 秒——快到看不清有几格是训练。
     现在 300ms/天、比赛日 460ms，整周约 2.4 秒，
     玩家能真的读出「这周练了 3 天、休了 3 天」。 */
  for(let i=0;i<cells.length;i++){
    if(token!==trainCineToken.n) return;
    cells[i].el.classList.add('on');
    await wait(cells[i].kind==='match'?460:300);
  }
  if(token!==trainCineToken.n) return;

  /* 成长摘要：一次性展示（不再是逐条弹窗）。
     v1138：体能一行回退成数值 + 趋势词。趋势用「回升 / 下滑 / 保持住了」
     代替正负号，玩家不用做减法就能知道这周练得亏不亏。 */
  if(summary){
    const rows=[];
    const trend=fitPeek.afterPct>fitPeek.beforePct?'状态回升'
      :fitPeek.afterPct<fitPeek.beforePct?'状态下滑':'保持住了';
    rows.push(`<div class="tc-sum-row fit"><span class="tc-sum-k">体能</span>
      <span class="tc-sum-v"><b style="color:${fitNumColor(fitPeek.afterPct)}">${fitPeek.afterPct}%</b>
      <span class="tc-fit-note">${trend}</span></span></div>`);
    if(ups&&ups.length){
      rows.push(`<div class="tc-sum-row"><span class="tc-sum-k">成长</span>
        <span class="tc-sum-v">${ups.map(u=>`${ATTR_LABEL[u.k]} → <b>${u.level}</b>`).join(' · ')}</span></div>`);
    }else if(days>0){
      rows.push(`<div class="tc-sum-row"><span class="tc-sum-k">成长</span>
        <span class="tc-sum-v">属性稳步积累</span></div>`);
    }
    summary.innerHTML=rows.join('');
    summary.classList.add('on');
  }
  await wait(ups&&ups.length?620:420);
  if(token!==trainCineToken.n) return;

  /* 教练评价：训练过场的收尾。
     v1135 新增。要求：
       · 内容随「本周练了几天」变化 —— 练得多就表扬，练得少就敦促
       · 不写体能具体数值（那是报表，不是教练说话）
       · 略作停顿再出场，像教练真的走过来讲了两句
     一周 6 天里：0 天=明显不满，1~2 天=敦促，3~4 天=认可，5~6 天=表扬 */
  const coachTalk=coachReviewLine(days,G.age);
  if(summary && coachTalk){
    const box=document.createElement('div');
    box.className='tc-coach '+coachTalk.tone;
    box.innerHTML=`<span class="tc-coach-avatar">${coachTalk.tone==='praise'?'☺':coachTalk.tone==='push'?'!':'…'}</span>
      <span class="tc-coach-body">
        <span class="tc-coach-name">主教练</span>
        <span class="tc-coach-say">${coachTalk.text}</span>
      </span>`;
    summary.appendChild(box);
    await wait(260);                       /* 停顿一拍，让评价「走进来」 */
    if(token!==trainCineToken.n) return;
    box.classList.add('on');
  }
  await wait(1150);
  if(token!==trainCineToken.n) return;
  layer.classList.remove('show');
  renderAll();
  /* 训练结束后直接出战（本周未比赛时） */
  if(opts.autoMatch!==false && viewRound<fixtures.length && G && !G.retired && G.roundTrained===viewRound){
    playMatch(false);
  }
}

/* 教练评价生成：按本周训练天数给一句话。
   tone: praise（表扬）/ neutral（认可）/ push（敦促）/ idle（全休的无奈）
   刻意不提数字（「练了 4 天」这种也不说），教练只表达态度。 */
function coachReviewLine(days,age){
  const young=age<=21;
  if(days>=5){
    return {tone:'praise', text: young
      ? '这股劲头我喜欢。年轻人就该这么练，别怕累。'
      : '这周你下了真功夫，我看到了。状态会说话。'};
  }
  if(days===4){
    return {tone:'praise', text:'训练量很扎实，保持这个节奏。'};
  }
  if(days===3){
    return {tone:'neutral', text:'节奏不错，该练的练到了，该歇的也歇了。'};
  }
  if(days===2){
    return {tone:'push', text:'这周练得有点少。你的对手不会等你。'};
  }
  if(days===1){
    return {tone:'push', text:'就练这么点？想进首发，这点量远远不够。'};
  }
  return {tone:'idle', text:'整周都在歇？体能是要养的，但腿是要练的。下周加把劲。'};
}
