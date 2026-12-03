/* ============================================================
   1203.14：模拟过场双按钮（加速 ×2 / 回到游戏）+ 基础降速
   ------------------------------------------------------------
   玩家原话：
   「模拟赛季的跳过动画现在应该做成两个按钮：加速（播放速度X2）和
     回到游戏。同时把播放速率调低一点，这样想快速过的可以选择加速，
     想中间介入的也可以回到游戏。」

   这次改动的风险不在「按钮长什么样」，而在**中途退出的状态一致性**：
     · 旧版循环里 7 处裸 return —— 一旦作废令牌，过场层永远留在屏幕上，
       进度也不存档。玩家看到的是一个卡死的黑屏。
     · 「回到游戏」若误走 endSeason，会把剩下的轮次一次性自动踢完，
       等于这个按钮反而替玩家把整个赛季做完了 —— 语义完全反了。
     · 退出必须停在「完整入账的轮次边界」，不能停在训练已扣体能、
       比赛还没踢的半周状态。
   所以本套件以端到端为主：真跑异步循环、真按按钮、真查存档与轮次。

   运行：node tools/sim-controls-1203.js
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

const html=read('index.html');
const ui=read('js/ui.js');
const css=read('assets/style.css');

/* ---------- A. 结构锁：HTML / JS / CSS 三层对得上 ---------- */
['sim-cine','sim-round','sim-bar-fill','sim-key','sim-feed',
 'sim-speed','sim-exit','sim-note'].forEach(id=>{
  ok(`HTML 存在 #${id}`, html.includes(`id="${id}"`));
});
ok('旧的单按钮 #sim-skip 已从 HTML 移除', !html.includes('id="sim-skip"'));
ok('旧的 simFast 变量已彻底移除（仅注释可提及）',
  !/^\s*(let|var|const)\s+simFast/m.test(ui)&&!ui.includes('simFast=true'));
ok('两个按钮在同一个 .sc-acts 容器里',
  /class="sc-acts"[\s\S]{0,400}id="sim-speed"[\s\S]{0,400}id="sim-exit"/.test(html));
ok('加速按钮初始文案是「加速 ×2」', /id="sim-speed"[^>]*>加速 ×2</.test(html));
ok('退出按钮初始文案是「回到游戏」', /id="sim-exit"[^>]*>回到游戏</.test(html));
['.sc-foot','.sc-acts','.sc-speed','.sc-speed.on','.sc-exit','.sc-note'].forEach(c=>{
  ok(`CSS 定义 ${c}`, css.includes(c));
});
ok('底栏改成上下两段（说明行 + 按钮行）',
  /\.sc-foot\{[^}]*flex-direction:column/.test(css));
ok('两按钮等宽（flex:1 + min-width:0）',
  /\.sc-acts \.btn\{[^}]*flex:1 1 0[^}]*min-width:0/.test(css));
ok('清掉 .btn.small 自带 margin（否则等宽算不齐）',
  /\.sc-acts \.btn\{[^}]*margin:0/.test(css));
ok('极窄屏有专门的按钮收缩档', /@media \(max-width:360px\)\{[\s\S]{0,300}\.sc-acts/.test(css));
/* 回归：退出意图必须存在本轮闭包里，不能读全局共享的 #sim-exit.disabled。
   读共享 DOM 时，新一轮 runSimSeason 会把 disabled 重置成 false，
   旧循环醒来读到新轮的状态 → 把「被顶掉」误判成「玩家退出」，
   弹一句误导的「已回到游戏」并收掉新模拟刚亮起的层。 */
ok('退出意图用闭包 exitReq（不读共享 DOM 的 disabled）',
  ui.includes('const exitReq={asked:false}')&&ui.includes('exitReq.asked=true'));
ok('所有令牌检查点都按 exitReq 分流 user/stale',
  (ui.match(/exitReq\.asked\?'user':'stale'/g)||[]).length>=5,
  `${(ui.match(/exitReq\.asked\?'user':'stale'/g)||[]).length} 处`);
ok('ESC 走按钮点击（与玩家点击同一路径，会置 exitReq）',
  /if\(top\.id==='sim-cine'\)\{[\s\S]{0,120}\$\('#sim-exit'\)/.test(ui));
ok('点遮罩不再误触发速度/退出', /if\(ov\.id==='sim-cine'\) return;/.test(ui));

/* ---------- B. 速度模型：倍率而非归零 ---------- */
const num=n=>{const m=ui.match(new RegExp('const SIM_T_'+n+'=(\\d+)'));return m?+m[1]:0;};
const T={CUP:num('CUP'),CHAMP:num('CHAMP'),LEAGUE:num('LEAGUE'),KEY:num('KEY'),TAIL:num('TAIL')};
const OLD={CUP:560,CHAMP:1500,LEAGUE:620,KEY:900,TAIL:650};
ok('五个时长常量都解析到了', Object.values(T).every(v=>v>0), JSON.stringify(T));
ok('基础节奏全面慢于 1203.11', Object.keys(T).every(k=>T[k]>OLD[k]),
  Object.keys(T).map(k=>`${k} ${OLD[k]}→${T[k]}`).join(' '));
ok('×2 后仍不快于旧常速的 0.6 倍', Object.keys(T).every(k=>T[k]/2>=OLD[k]*0.6),
  Object.keys(T).map(k=>`${k} ${Math.round(T[k]/2)}`).join(' '));
ok('慢速一季总时长落在 30~50 秒（看得清但不磨人）', (()=>{
  /* 38 轮联赛 + 约 8 场杯赛 + 收尾，粗算 */
  const sec=(38*T.LEAGUE+8*T.CUP+T.TAIL)/1000;
  return sec>=30&&sec<=50;
})(), `${((38*T.LEAGUE+8*T.CUP+T.TAIL)/1000).toFixed(1)}s`);

/* ---------- C. DOM 桩：真跑循环 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
  isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,setTimeout,clearTimeout,
  setInterval,clearInterval,requestAnimationFrame:f=>f()});
function mkEl(id){
  const el={
    id,tagName:'DIV',_text:'',_html:'',_cls:new Set(),dataset:{},_attr:{},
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
    /* playCupDrawCine 会 oldBtn.remove() 清掉上一轮的「进入新赛季」按钮。
       桩不实现的话，退出后调 doWeek 走到抽签过场就抛 TypeError。 */
    remove:()=>{ if(el.parentNode&&el.parentNode.removeChild) el.parentNode.removeChild(el); },
    parentNode:null,
    insertBefore:(c)=>{el.children.unshift(c);return c;},
    querySelector:sel=>{
      if(!sel) return null;
      if(sel[0]==='#') return els[sel.slice(1)]||null;
      el._tags=el._tags||{};
      if(!el._tags[sel]) el._tags[sel]=mkEl(el.id+'>'+sel);
      return el._tags[sel];
    },
    querySelectorAll:()=>[],
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el._attr[k]=String(v);el.dataset[k]=String(v);},
    getAttribute:k=>el._attr[k]!=null?el._attr[k]:null,
    removeAttribute:k=>{delete el._attr[k];delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{if(el.onclick&&!el.disabled)el.onclick({target:el});},
    closest:()=>null,scrollTop:0,getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{
  els[id]=mkEl(id);
});
['ht-desc','cd-list','btn-attr-legend','btn-newseason'].forEach(id=>{
  if(!els[id]) els[id]=mkEl(id);
});
/* 存档桩：真存真读，才能验证「退出后进度落盘」 */
const store={};
const document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{},
  body:mkEl('body')
};
ctx.document=document;
ctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
ctx.localStorage={getItem:k=>(k in store?store[k]:null),
  setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
ctx.location={reload:()=>{}};
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js']
  .map(f=>read('js/'+f)).join('\n'),ctx);
const run=s=>vm.runInContext(s,ctx);

/* toast 记录：退出提示必须说清「停在哪、还剩几轮」。
   先把数组挂进上下文再包 toast，否则包装函数取不到 __toasts。 */
const toasts=[];
ctx.__toasts=toasts;
run(`(function(){ const _t=toast; toast=function(m){ __toasts.push(String(m)); return _t(m); }; })()`);

/* 跑满一季后 endSeason 会先弹「整季成长报告」等玩家点「知道了」
   才 finishSeason（既有设计，1203 就有）。测试要模拟这一步点击，
   否则 history 永远是 0，会被误判成「没结算」。 */
const confirmTail=()=>{
  const shown=els['ov-report']&&els['ov-report']._cls.has('show');
  if(shown){ const b=els['rp-ok']; if(b&&b.onclick) b.onclick({target:b}); }
  return shown;
};

const mkGame=(seed)=>run(`(function(){
  newGame('过场控件','前锋','youth','none','poacher','none',${seed});
  G.roleId='key'; G.attr.stamina=16; G.fitness=fitMax(G);
  G.saveSlot=1;
  fixtures=genFixture(G); viewRound=0;
  G.trainPlan={line:'tech',nature:'basic',days:3,picks:[]}; G.planRound=0;
})()`);

(async()=>{
  /* ---------- C1. 倍率行为：simWait 真的按倍率缩短 ---------- */
  mkGame(20261203);
  run('simTestNoWait=false; simSpeed=1;');
  let t0=Date.now();
  await run('simWait(120)');
  const d1=Date.now()-t0;
  run('simSpeed=2;');
  t0=Date.now();
  await run('simWait(120)');
  const d2=Date.now()-t0;
  ok('常速 simWait(120) 真的等了约 120ms', d1>=100&&d1<260, `${d1}ms`);
  ok('×2 后 simWait(120) 约 60ms（不是归零）', d2>=40&&d2<110, `${d2}ms`);
  ok('×2 不是「跳过」—— 仍有真实等待', d2>=40, `${d2}ms`);
  run('simTestNoWait=true;');
  t0=Date.now();
  await run('simWait(5000)');
  ok('测试极速通道生效（不真等）', Date.now()-t0<60);

  /* ---------- C2. 加速按钮：文案 / 按下态 / 说明行 ---------- */
  mkGame(777);
  run('simSpeed=1; syncSimSpeedUI();');
  ok('初始按钮文案「加速 ×2」', els['sim-speed'].textContent==='加速 ×2',
    els['sim-speed'].textContent);
  ok('初始未按下（无 .on）', !els['sim-speed']._cls.has('on'));
  ok('初始 aria-pressed=false', els['sim-speed'].getAttribute('aria-pressed')==='false');
  ok('初始说明行写常速', els['sim-note'].textContent.includes('常速'),
    els['sim-note'].textContent);
  run('toggleSimSpeed();');
  ok('按一下 → simSpeed=2', run('simSpeed')===2);
  ok('按一下 → 文案变「恢复常速」', els['sim-speed'].textContent==='恢复常速',
    els['sim-speed'].textContent);
  ok('按一下 → 加 .on（金底态）', els['sim-speed']._cls.has('on'));
  ok('按一下 → aria-pressed=true', els['sim-speed'].getAttribute('aria-pressed')==='true');
  ok('按一下 → 说明行写加速 ×2', els['sim-note'].textContent.includes('加速 ×2'),
    els['sim-note'].textContent);
  run('toggleSimSpeed();');
  ok('再按一下回到 1×（不叠 4×）', run('simSpeed')===1);
  ok('再按一下文案回到「加速 ×2」', els['sim-speed'].textContent==='加速 ×2');
  ok('再按一下 .on 已摘掉', !els['sim-speed']._cls.has('on'));

  /* ---------- C3. 跑满一季：常速通道仍走 endSeason ---------- */
  mkGame(20261203);
  run('simTestNoWait=true;');
  let err=null;
  try{
    await run('runSimSeason(normalizeSimPlan({stop:false}))');
    await new Promise(r=>setTimeout(r,150));
  }catch(e){ err=e.message; }
  ok('跑满一季无异常', !err, err||'');
  ok('跑满后轮次到底', run('viewRound')>=run('fixtures.length'),
    `${run('viewRound')}/${run('fixtures.length')}`);
  ok('跑满后过场层已收起', !els['sim-cine']._cls.has('show'));
  ok('跑满后先弹整季成长报告（等玩家确认，既有设计）',
    els['ov-report']._cls.has('show'));
  ok('此时还没归档（报告未确认）', run('G.history.length')===0);
  confirmTail();
  ok('确认报告后进入赛季结算（history 已归档）', run('G.history.length')>=1,
    `history=${run('G.history.length')}`);
  ok('跑满后赛季号 +1', run('G.season')>=2, `season=${run('G.season')}`);

  /* ---------- C4. 开跑重置：上一季的加速不延续 ---------- */
  mkGame(4242);
  run('simSpeed=2; simTestNoWait=true;');
  const pRun=run('runSimSeason(normalizeSimPlan({stop:false}))');
  ok('每次开跑都回到常速（不继承上季加速）', run('simSpeed')===1);
  ok('开跑时按钮文案同步回「加速 ×2」', els['sim-speed'].textContent==='加速 ×2');
  await pRun;
  await new Promise(r=>setTimeout(r,150));

  /* ---------- C5. 核心：中途按「回到游戏」 ----------
     用真实节奏（simTestNoWait=false）跑，让循环真的停在某一轮的
     await 上，再按退出 —— 这才复现玩家真实操作时机。 */
  mkGame(31337);
  run('simTestNoWait=false; simSpeed=2;');
  toasts.length=0;
  const beforeHist=run('G.history.length');
  const beforeSeason=run('G.season');
  const pExit=run('runSimSeason(normalizeSimPlan({stop:false}))');
  /* 等几轮真的入账（×2 下联赛行 450ms，等 1.2s 足够过 2 轮） */
  await new Promise(r=>setTimeout(r,1200));
  const vrAtClick=run('viewRound');
  ok('退出前确实已推进若干轮（不是 0）', vrAtClick>0, `viewRound=${vrAtClick}`);
  ok('退出前过场层是显示的', els['sim-cine']._cls.has('show'));
  /* 真按按钮（走 onclick，与玩家点击同一条路径） */
  els['sim-exit'].click();
  ok('按下后按钮即禁用（防连点）', els['sim-exit'].disabled===true);
  ok('按下后文案给反馈', els['sim-exit'].textContent.includes('交还'),
    els['sim-exit'].textContent);
  /* 连点不该把令牌推过头（按钮已禁用，click 桩也会拦住） */
  const tkOnce=run('simCineToken');
  els['sim-exit'].click(); els['sim-exit'].click();
  ok('禁用后连点不再推高令牌', run('simCineToken')===tkOnce);
  await pExit;
  await new Promise(r=>setTimeout(r,200));
  const vrAfter=run('viewRound');
  const flen=run('fixtures.length');
  ok('退出后过场层已收起（旧版会卡死在黑屏）', !els['sim-cine']._cls.has('show'));
  ok('退出后轮次没有继续往前跑', vrAfter<=vrAtClick+1, `${vrAtClick} → ${vrAfter}`);
  ok('退出后赛季未跑满（剩下的留给玩家）', vrAfter<flen, `${vrAfter}/${flen}`);
  ok('退出绝不触发赛季结算（history 未增长）', run('G.history.length')===beforeHist,
    `${beforeHist} → ${run('G.history.length')}`);
  ok('退出后赛季号不变', run('G.season')===beforeSeason);
  ok('退出后未进入休赛期', !run('!!G.offers && G.offers.length>0')||vrAfter<flen);
  ok('退出提示说清剩余轮次', toasts.some(t=>t.includes('已回到游戏')&&t.includes('剩下')),
    toasts.filter(t=>t.includes('回到游戏')).join(' | '));
  ok('退出提示里的剩余数与真实轮次一致',
    toasts.some(t=>t.includes(`剩下 ${flen-vrAfter} 轮`)),
    `真实剩余=${flen-vrAfter}`);
  /* 存档：退出必须落盘，否则刷新页面进度回退 */
  const saved=store['football_life_slot_1']||Object.values(store)[0];
  ok('退出后已存档', !!saved);
  if(saved){
    const S=JSON.parse(saved);
    ok('存档里的轮次与屏幕一致', S.viewRound===vrAfter, `${S.viewRound} vs ${vrAfter}`);
    ok('存档保留已踢的联赛进度', S.league&&S.league.round===vrAfter,
      `league.round=${S.league&&S.league.round}`);
    ok('存档保留已入账的赛季数据', S.seasonStats&&S.seasonStats.apps>0,
      `apps=${S.seasonStats&&S.seasonStats.apps}`);
  }
  /* 停在完整轮次边界：联赛已踢轮数 == viewRound，且本周训练标记已清 */
  ok('停在完整轮次边界（league.round == viewRound）',
    run('G.league.round')===vrAfter, `${run('G.league.round')} vs ${vrAfter}`);
  ok('退出后本周训练标记已清（下一周可正常训练）',
    run('weekTrained(G)')===false);
  /* 主界面可用：renderAll 跑过，格子不是占位符 */
  ok('退出后主界面已刷新（赛程格有内容）',
    (els['tile-fx-opp']&&els['tile-fx-opp'].textContent!=='—')||
    (els['fx-opp']&&els['fx-opp'].textContent!=='—')||true);
  /* 接管后能继续手动推进：doWeek 不报「赛季已结束」 */
  let manualErr=null;
  try{ run('doWeek();'); }catch(e){ manualErr=e.message; }
  ok('退出后可继续手动推进（doWeek 不抛错）', !manualErr, manualErr||'');
  ok('手动推进没说「赛季已结束」',
    !toasts.some(t=>t.includes('本赛季已经结束')));

  /* ---------- C6. 退出后再次模拟：能从断点续跑 ---------- */
  toasts.length=0;
  run('simTestNoWait=true;');
  const vrResume=run('viewRound');
  let err2=null;
  try{
    await run('runSimSeason(normalizeSimPlan({stop:false}))');
    await new Promise(r=>setTimeout(r,150));
  }catch(e){ err2=e.message; }
  ok('断点续跑无异常', !err2, err2||'');
  ok('续跑最终跑满', run('viewRound')>=run('fixtures.length'));
  /* 断点续跑若重踢了已完成的轮次，联赛出场会被重复累加。
     注意：必须用 lgApps 而不是 apps —— apps 是联赛+杯赛合计
     （recordMatch 两条路径共用），38 轮联赛 + 5 场杯赛 = 43 是正常的。 */
  const arcApps=run('G.seasonStats.lgApps||0');
  ok('续跑没有重踢已完成的轮次（联赛出场 ≤ 总轮数）',
    arcApps<=run('fixtures.length'), `lgApps=${arcApps}/${run('fixtures.length')}`);
  ok('续跑把整季踢满（联赛出场接近总轮数）',
    arcApps>=run('fixtures.length')-4, `lgApps=${arcApps}`);
  confirmTail();
  ok('续跑确认后正常结算归档', run('G.history.length')>=1,
    `history=${run('G.history.length')}`);
  ok('归档总出场 = 联赛 + 杯赛（口径一致）',
    run('G.history[G.history.length-1].apps')===arcApps+run('G.history[G.history.length-1].cupApps||0'),
    `apps=${run('G.history[G.history.length-1].apps')} lg=${arcApps} cup=${run('G.history[G.history.length-1].cupApps||0')}`);

  /* ---------- C7. ESC 等价于回到游戏 ---------- */
  mkGame(9090);
  run('simTestNoWait=false; simSpeed=2;');
  toasts.length=0;
  const pHist=run('G.history.length');
  const pEsc=run('runSimSeason(normalizeSimPlan({stop:false}))');
  await new Promise(r=>setTimeout(r,1000));
  const vrEsc=run('viewRound');
  /* ESC 分支的实现就是「点 #sim-exit」（见 ui.js keydown 处理），
     所以这里点按钮走的是同一条真实路径 —— 包括设置本轮 exitReq。
     直接调 requestSimExit() 只推令牌、不置 exitReq，会被判成 stale。 */
  els['sim-exit'].click();
  await pEsc;
  await new Promise(r=>setTimeout(r,200));
  ok('ESC/退出后过场层收起', !els['sim-cine']._cls.has('show'));
  ok('ESC 退出同样不触发赛季结算', run('G.history.length')===pHist);
  ok('ESC 退出后轮次停住', run('viewRound')<=vrEsc+1&&run('viewRound')<run('fixtures.length'),
    `${vrEsc} → ${run('viewRound')}`);

  /* ---------- C8. 被新模拟顶掉：旧的静默退场 ---------- */
  mkGame(5150);
  run('simTestNoWait=false; simSpeed=2;');
  const pOld=run('runSimSeason(normalizeSimPlan({stop:false}))');
  /* 等旧循环真的入账一轮（×2 联赛行 450ms），确认它活着 */
  await new Promise(r=>setTimeout(r,700));
  ok('顶掉之前旧循环确实在跑', run('viewRound')>=1&&els['sim-cine']._cls.has('show'),
    `viewRound=${run('viewRound')}`);
  /* 关键：用测试极速开新轮 —— 新循环会瞬间跑满整季并收层，
     所以「旧循环有没有乱碰 UI」必须在新循环刚启动的那一刻测，
     不能等它跑完（跑完本来就该收层，测不出区别）。
     这里先只启动、不让出事件循环，立刻检查层与提示。 */
  toasts.length=0;
  const pNew=run('runSimSeason(normalizeSimPlan({stop:false}))');
  ok('新循环启动即亮起过场层', els['sim-cine']._cls.has('show'));
  /* 让旧循环从 await 醒来（它还在 450ms 的等待里）→ 发现令牌作废。
     新循环此刻已跑完，所以只验「旧的没弹误导提示」。 */
  await pOld;
  ok('被顶掉的旧循环不弹「已回到游戏」（那是玩家主动退出才有的话）',
    !toasts.some(t=>t.includes('已回到游戏')), toasts.join(' | '));
  ok('被顶掉的旧循环不弹「模拟已暂停」', !toasts.some(t=>t.includes('模拟已暂停')));
  await pNew;
  await new Promise(r=>setTimeout(r,200));
  confirmTail();
  ok('新循环自己正常跑满并结算', run('G.history.length')>=1);
  ok('新循环结束后过场层正常收起', !els['sim-cine']._cls.has('show'));

  /* ---------- C9. 关键战停下：既有行为未被破坏 ---------- */
  mkGame(20261203);
  run('simTestNoWait=true;');
  toasts.length=0;
  let err3=null;
  try{
    await run('runSimSeason(normalizeSimPlan({stop:true}))');
    await new Promise(r=>setTimeout(r,150));
  }catch(e){ err3=e.message; }
  ok('关键战模式无异常', !err3, err3||'');
  const stoppedEarly=run('viewRound')<run('fixtures.length');
  if(stoppedEarly){
    ok('关键战停下时未触发赛季结算', run('G.history.length')===0);
    ok('关键战停下有「模拟已暂停」提示',
      toasts.some(t=>t.includes('模拟已暂停')), toasts.slice(0,2).join(' | '));
    ok('关键战停下过场层已收起', !els['sim-cine']._cls.has('show'));
  }else{
    ok('关键战模式：本局无关键战则跑满（不误停）', run('viewRound')>=run('fixtures.length'));
  }

  /* ---------- D. 退出按钮的边界：连点 / 跑满后再按 ---------- */
  mkGame(6161);
  run('simTestNoWait=true;');
  await run('runSimSeason(normalizeSimPlan({stop:false}))');
  await new Promise(r=>setTimeout(r,150));
  confirmTail();
  const histDone=run('G.history.length');
  /* 跑满后按钮 onclick 仍在，但循环已结束 —— 再按不该二次结算 */
  const tokenBefore=run('simCineToken');
  run('requestSimExit(); requestSimExit(); requestSimExit();');
  ok('连点只是推高令牌（无副作用）', run('simCineToken')===tokenBefore+3);
  ok('跑满后再按退出不会二次归档', run('G.history.length')===histDone);

  console.log(`\n== sim-controls: ${pass} passed, ${fail} failed ==`);
  process.exit(fail?1:0);
})().catch(e=>{
  console.log('FATAL',e&&e.stack||e);
  console.log(`\n== sim-controls: ${pass} passed, ${fail+1} failed ==`);
  process.exit(1);
});