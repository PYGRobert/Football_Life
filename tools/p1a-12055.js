/* ============================================================
   1205.5 · P1 批一守卫（T3 冬窗互斥代价披露 + T4 信息架构减负）
   ------------------------------------------------------------
   T3：doDemand 确认弹窗 / 冬窗「留」卡 / 被拒结果层三处补
       「无论成败，本窗口不能再接触其他球队」——规则不动，知情权补齐。
   T4：① 示好面板 tab 级「可签 N」角标 + 队内排序（可签置顶）
           + 兴趣不足默认折叠（可展开，信息不丢）
       ② 休赛期封面「本窗口你还能做什么」单一结论行
       ③ 话语权 4 卡按 可提 > 分量不足 > 已完成 稳定分组排序

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + interest/voice/drama 及其余全量套件全绿
     fail  = 任一守卫红（披露缺失 / 排序错 / 信息丢失）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = approachClub/makeDemand/canDemand 规则或 RNG 消耗变化 /
             面板渲染消耗 RNG / 折叠后信息不可恢复（真丢信息）
             → 回滚对应改动
   released_variables：纯 UI 信息层（文案 + 排序 + 折叠），引擎零改动
   held_constant：INTEREST_THRESHOLD=60 / 机会数 3/1 / 互斥规则 /
     WINTER_DEMAND_KINDS / 兴趣预览公式 / rnd 调用次数 / 卡片内容

   既有套件随版校准（先注册，非事后追认）：
     interest-1204「球队列表渲染 20 支」→ 排序+折叠改变 children 数，
       改为「展开后 20 支不丢 + 首行可签」；「中游队行按钮可示好」
       改按 key 找行（排序后 index 10 不再稳定）。
     voice-1204 卡序断言 cards[0..3] → 分组排序后按卡名找卡。
     两处均为 harness 与新信息架构失配，不是放宽标准。

   运行：node tools/p1a-12055.js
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),html=read('index.html'),css=read('assets/style.css');

/* ---------- 0. 结构锁 ---------- */
console.log('== 0. 结构锁 ==');
ok('T3: doDemand 确认 warn 披露窗口互斥（无论成败）',
  /无论成败，本窗口将不能再接触其他球队/.test(ui));
ok('T3: 冬窗「留」卡披露两条路互斥',
  /开口后本窗口不能再示好其他球队/.test(ui));
ok('T3: 被拒结果层也提醒转会路线已关（不只成功路径）',
  /本窗口的转会路线也随之关闭/.test(ui));
ok('T4: 示好面板折叠开关 + 展开态变量',
  /id="ap-fold"/.test(html)&&/let apShowAll=false;/.test(ui));
ok('T4: tab 角标可签计数（与 interestBase 同源，零 RNG）',
  /ap-tab-n/.test(ui)&&/apSignableCount/.test(ui));
ok('T4: 封面结论行容器 + 渲染函数',
  /id="os-window-note"/.test(html)&&/function windowStatusNote\(/.test(ui));
ok('T4: 话语权卡分组排序（可提 > 分量不足 > 已完成，稳定）',
  /voRank/.test(ui));
ok('held_constant: 引擎零改动（互斥/阈值/机会数/受理范围）',
  /const INTEREST_THRESHOLD=60;/.test(eng)
  &&/if\(demandMadeThisWindow\(gg\)\) return \{ok:false,reason:'demandMade'\};/.test(eng)
  &&/const WINTER_DEMAND_KINDS   = \['reinforce','payrise'\];/.test(eng));
ok('CSS: 折叠行/tab 角标/封面结论行样式齐备',
  css.includes('.ap-fold')&&css.includes('.ap-tab-n')&&css.includes('.os-window-note'));
/* 1205.6 随版 bump：202612055100 → 202612058100；1205.9 随版 → 202612059100；1205.10 随版 → 2026120510100；1205.11 随版 → 2026120511100 */
ok('版本号 7 处一致且已 bump 到 2026120519100',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('202612055100'));

/* ---------- 引擎上下文（规则 held_constant 行为锁） ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);

console.log('\n== R. 规则行为锁（held_constant）==');
{
  /* 夏窗：提要求（被拒）后 approachClub 仍 demandMade 拦截，且不耗机会不耗 RNG */
  const r1=JSON.parse(run(`(function(){
    newGame('R1','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0;
    G.demandLog=[{kind:'reinforce',season:G.season,win:'summer',granted:false,chance:45,name:'要求补强'}];
    const rng0=G.rngState, left0=approachesLeftOf(G);
    const res=approachClub(G,1,10);
    return JSON.stringify({reason:res.reason,rngSame:G.rngState===rng0,leftSame:approachesLeftOf(G)===left0});
  })()`));
  ok('夏窗互斥拦截不变（demandMade，零 RNG 零机会消耗）',
    r1.reason==='demandMade'&&r1.rngSame&&r1.leftSame, JSON.stringify(r1));
  /* 冬窗同理 */
  const r2=JSON.parse(run(`(function(){
    newGame('R2','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=20;
    G.demandLog=[{kind:'payrise',season:G.season,win:'winter',granted:false,chance:45,name:'要求续约加薪'}];
    const res=approachClub(G,1,10);
    return JSON.stringify({reason:res.reason,win:marketWindow(G)});
  })()`));
  ok('冬窗互斥拦截不变（demandMade）', r2.reason==='demandMade'&&r2.win==='winter', JSON.stringify(r2));
  /* 反向：先示好后仍可提要求（互斥是单向的，规则不动） */
  const r3=run(`(function(){
    newGame('R3','前锋','genius','tech','poacher','none',4242,'stable');
    fixtures=genFixture(G); viewRound=0;
    G.approachLog=[{key:'1:10',tier:1,clubIdx:10,club:'X',interest:30,season:G.season,win:'summer'}];
    return demandMadeThisWindow(G)===false;
  })()`);
  ok('示好不封提要求（单向互斥语义不变）', r3===true);
}

/* ---------- UI 上下文（DOM 桩） ---------- */
console.log('\n== U. UI 实调（DOM 桩）==');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map,Promise,
    setTimeout:(fn)=>{fn();return 0;},clearTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{},
    requestAnimationFrame:fn=>{fn();return 0;}});
  function mkEl(id){
    const el={id,tagName:'DIV',style:{setProperty(){},removeProperty(){}},dataset:{},children:[],value:'',disabled:false,
      _cls:new Set(),_text:'',_html:'',
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild(c){el.children.push(c);c.parentNode=el;return c;},
      removeChild(c){const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      remove(){const pn=el.parentNode;if(pn){const i=pn.children.indexOf(el);if(i>=0)pn.children.splice(i,1);el.parentNode=null;}},
      addEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],
      setAttribute(){},getAttribute:()=>null,click(){if(el.onclick)el.onclick();},
      insertAdjacentHTML(pos,h){el._html+=String(h);},scrollTop:0,scrollHeight:0,offsetHeight:0,parentNode:null};
    Object.defineProperty(el,'innerHTML',{get:()=>el._html,set:v=>{el._html=String(v);el._text=el._html.replace(/<[^>]*>/g,'');if(el._html==='')el.children.length=0;}});
    Object.defineProperty(el,'textContent',{get:()=>el._text,set:v=>{el._text=String(v);el._html=el._text;}});
    Object.defineProperty(el,'className',{get:()=>[...el._cls].join(' '),set:v=>{el._cls=new Set(String(v).split(/\s+/).filter(Boolean));}});
    return el;
  }
  const els={};
  [...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{els[id]=mkEl(id);});
  const link=(pid,cid)=>{const p=els[pid],c=els[cid];if(p&&c){p.children.push(c);c.parentNode=p;}};
  link('confirm-layer','confirm-text');link('confirm-layer','confirm-sub');
  link('confirm-layer','confirm-warn');link('confirm-layer','confirm-btns');
  uctx.document={getElementById:id=>els[id]||null,
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
    querySelectorAll:()=>[],createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
    addEventListener:()=>{},body:mkEl('body')};
  uctx.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
  uctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
  uctx.location={reload:()=>{}};
  vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js','ui.js'].map(f=>read('js/'+f)).join('\n'),uctx);
  const urun=s=>vm.runInContext(s,uctx);
  const btnOf=c=>c.children.find(x=>x.tagName==='BUTTON');
  const rowKey=r=>{const m=String(r.innerHTML).match(/data-key="([^"]+)"/);return m?m[1]:null;};

  /* 高话语权画像（与 voice-1204 UI 段同口径）：t5 5★ 满年资 */
  const PROFILE=`
    newGame('P1A','前锋','genius','tech','poacher','none',424242,'stable');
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
    G.tenureSeasons=5; G.salary=payCapOf(G);`;
  urun(PROFILE);

  /* ---- T4① 示好面板：角标 / 排序 / 折叠 ---- */
  console.log('\n-- T4① 示好面板 --');
  urun('renderApproach()');
  const rng0=urun('G.rngState');
  urun('renderApproachBody(); renderApproachBody();');
  ok('面板反复渲染零 RNG（stop 信号）', urun('G.rngState')===rng0);
  /* tab 角标：t5 应有可签计数 >0（5★ 统治级画像） */
  const tabs=els['ap-tabs'].children;
  ok('联赛 tab 仍 5 级', tabs.length===5);
  const t5badge=tabs[4].innerHTML;
  ok('t5 tab 带「可签 N」角标（N≥1）',
    /ap-tab-n/.test(t5badge)&&parseInt((t5badge.match(/可签 (\d+)/)||[])[1]||'0',10)>=1, t5badge);
  /* 排序：首行兴趣 ≥60 且可示好 */
  const rows=els['ap-list'].children.filter(r=>r.className.includes('ap-club'));
  const firstInterest=parseFloat((rows[0].innerHTML.match(/<b>([\d.]+)<\/b><span>兴趣/)||[])[1]||'0');
  ok('可签行置顶（首行兴趣 ≥60）', firstInterest>=60, String(firstInterest));
  /* 折叠：本画像 t5 全部 ≥60（无可折叠行）→ 开关必须隐藏（不制造噪音）。
     真正的折叠坏样本在下方「弱画像」段（19 家不足）。 */
  const fold=els['ap-fold'];
  ok('全可签时折叠开关隐藏（无噪音）', fold&&fold.style.display==='none', fold?fold.style.display:'no-el');
  const nVisible=rows.length;
  ok('可见行 = 20（全可签，信息不丢）', nVisible===20, `visible=${nVisible}`);
  /* 展开态切换不报错（全可签时 onclick 为 null，直接验弱画像段的展开） */

  /* 坏样本：首季天才对高级别全灭 → 折叠文案仍给出路（不空转） */
  urun(`newGame('P1A弱','前锋','genius','tech','poacher','none',11,'stable');
    fixtures=genFixture(G); viewRound=0; advanceSeason(); renderApproach();`);
  const weakFold=els['ap-fold']?els['ap-fold'].textContent:'';
  const weakRows=els['ap-list'].children.filter(r=>r.className.includes('ap-club'));
  ok('弱画像：无可签时折叠计数=19 且首行不再是假可签',
    /其余 19 家兴趣不足/.test(weakFold)&&weakRows.length===1, weakFold);
  /* 弱画像展开后 20 支全在（折叠不是删信息） */
  const weakFoldEl=els['ap-fold'];
  if(weakFoldEl&&weakFoldEl.onclick){ weakFoldEl.onclick(); }
  const rowsAll=els['ap-list'].children.filter(r=>r.className.includes('ap-club'));
  ok('展开后 20 支全部可见（折叠不是删信息）', rowsAll.length===20, String(rowsAll.length));
  /* 展开态下母队行仍在且禁用 */
  const ownRow=rowsAll.find(r=>String(r.innerHTML).includes('母队'));
  ok('母队行保留且禁用', ownRow&&btnOf(ownRow)&&btnOf(ownRow).disabled);
  /* 排序单调：可见行兴趣降序（母队除外） */
  const ints=rowsAll.filter(r=>!String(r.innerHTML).includes('母队'))
    .map(r=>parseFloat((r.innerHTML.match(/<b>([\d.]+)<\/b><span>兴趣/)||[])[1]||'0'));
  ok('队内按兴趣降序（可签在前）', ints.every((v,i)=>i===0||ints[i-1]>=v), ints.slice(0,5).join(','));
  /* 收起还原 */
  if(els['ap-fold']&&els['ap-fold'].onclick) els['ap-fold'].onclick();
  const rowsBack=els['ap-list'].children.filter(r=>r.className.includes('ap-club'));
  ok('收起后回到 1 行（母队）', rowsBack.length===1, String(rowsBack.length));

  /* ---- T4② 封面结论行 ---- */
  console.log('\n-- T4② 封面结论行 --');
  urun(PROFILE);
  urun('renderOffseason()');
  const note=els['os-window-note']?els['os-window-note'].textContent:'';
  ok('封面给出「本窗口还能做什么」单一结论（示好+提要求）',
    note.includes('示好')&&note.includes('要求'), note);
  /* 提过条件后：结论行说明转会路线关闭 */
  urun(`G.demandLog=[{kind:'reinforce',season:G.season,win:'summer',granted:false,chance:45,name:'要求补强'}]; renderOffseason();`);
  const note2=els['os-window-note']?els['os-window-note'].textContent:'';
  ok('已提条件 → 结论行披露转会路线关闭',
    note2.includes('转会路线')&&note2.includes('关闭'), note2);
  /* 机会用完：结论行不再说还能示好 */
  urun(`G.demandLog=[]; G.approachLog=[1,2,3].map(i=>({key:'5:'+i,tier:5,clubIdx:i,club:'X',interest:30,season:G.season,win:'summer'})); renderOffseason();`);
  const note3=els['os-window-note']?els['os-window-note'].textContent:'';
  ok('机会用完 → 结论行不再承诺示好', !/还能示好/.test(note3), note3);

  /* ---- T4③ 话语权卡分组排序 ---- */
  console.log('\n-- T4③ 话语权卡排序 --');
  urun(PROFILE);
  /* 画像校准：PROFILE 的 salary=顶薪 → 加薪卡 maxed（已完成），
     这是真实行为不是排序 bug。排序测试把 salary 压到顶薪 60%，
     让四张卡全部「可提」，验稳定序；maxed 沉底在混合态里验。 */
  urun('G.salary=Math.round(payCapOf(G)*0.6*10)/10; renderVoice();');
  const cards=els['vo-reqs'].children;
  ok('四张卡仍全渲染（排序不丢卡）', cards.length===4);
  const cardName=c=>(String(c.innerHTML).match(/<b>([^<]+)<\/b>/)||[])[1]||'';
  const names=cards.map(cardName);
  ok('全可提：保持原序（补强/加薪/倾斜/设施，稳定排序）',
    names[0].includes('补强')&&names[1].includes('加薪')&&names[2].includes('倾斜')&&names[3].includes('设施'),
    names.join('|'));
  /* 混合态：补强已提过（done）+ 加薪顶薪（maxed）→ 两张沉底，
     可提的倾斜/设施置顶（稳定序） */
  urun(`G.demandLog=[{kind:'reinforce',season:G.season,win:'summer',granted:true,chance:80,name:'要求补强',gain:5}];
    G.demandTried=['reinforce']; G.salary=payCapOf(G); renderVoice();`);
  const cards2=els['vo-reqs'].children;
  const names2=cards2.map(cardName);
  ok('混合态：可提的倾斜/设施置顶，已完成（补强/加薪）沉底',
    names2[0].includes('倾斜')&&names2[1].includes('设施')
    &&names2[2].includes('补强')&&names2[3].includes('加薪'), names2.join('|'));
  /* 分量不足居中：把 form 钉 0（清 history）+ tenure 0，
     pay 分量定标到 45（voice=45：补强/加薪 40 够，倾斜/设施 55 不够） */
  urun(`G.demandLog=[]; G.demandTried=[]; G.tenureSeasons=0; G.history=[];
    G.salary=Math.round(payCapOf(G)*45/VOICE_PAY_MAX*10)/10; renderVoice();`);
  const vMid=JSON.parse(urun('JSON.stringify(voiceScore(G))'));
  const cardsM=els['vo-reqs'].children;
  const namesM=cardsM.map(cardName);
  ok('分量不足居中：可提(补强/加薪) > 不足(倾斜/设施)',
    vMid.total>=40&&vMid.total<55
    &&namesM[0].includes('补强')&&namesM[1].includes('加薪')
    &&namesM[2].includes('倾斜')&&namesM[3].includes('设施'),
    `voice=${vMid.total.toFixed(1)} ${namesM.join('|')}`);
  /* 低话语权：四张全锁仍渲染（不隐藏） */
  urun(`G.demandLog=[]; G.demandTried=[]; G.tenureSeasons=0; G.salary=0.8; renderVoice();`);
  const cards3=els['vo-reqs'].children;
  ok('低话语权四张卡全锁仍全渲染', cards3.length===4&&cards3.every(c=>c.className.includes('locked')));

  /* ---- T3 三处披露实调 ---- */
  console.log('\n-- T3 互斥代价披露 --');
  urun(PROFILE);
  /* ① doDemand 确认弹窗 warn */
  urun('renderVoice()');
  const b0=btnOf(els['vo-reqs'].children[0]);
  ok('高话语权补强卡可点（前置）', b0&&!b0.disabled, b0?b0.textContent:'');
  b0.onclick();
  const warnTxt=els['confirm-warn-text'].textContent;
  ok('确认 warn 含「无论成败，本窗口将不能再接触其他球队」',
    warnTxt.includes('无论成败，本窗口将不能再接触其他球队'), warnTxt);
  ok('确认 warn 原有代价仍在（成功率/声望/作废）',
    warnTxt.includes('成功率')&&warnTxt.includes('声望'), warnTxt.slice(0,60));
  /* 提交被拒路径：结果层也提醒转会路线关闭。
     构造「够门槛但成功率低」：tenure 0 + salary=顶薪 62%（voice≈42，
     补强门槛 40 够、加薪 maxed 不掺和），chance 低 → 多 seed 必出拒。 */
  urun(`G.demandLog=[]; G.demandTried=[]; G.tenureSeasons=0;
    G.salary=Math.round(payCapOf(G)*0.62*10)/10;`);
  let refused=false;
  for(let sd=1;sd<=40&&!refused;sd++){
    urun(`G.seed=${sd}; G.rngState=${sd*2654435761>>>0}; G.demandLog=[]; G.demandTried=[]; renderVoice();`);
    const cardsX=els['vo-reqs'].children;
    const rfCard=cardsX.find(c=>cardName(c).includes('补强'));
    const pb=rfCard?btnOf(rfCard):null;
    if(pb&&!pb.disabled){
      pb.onclick();
      els['confirm-yes'].onclick();
      const last=JSON.parse(urun('JSON.stringify(G.demandLog[G.demandLog.length-1]||null)'));
      if(last&&!last.granted){
        refused=true;
        const extraHtml=els['confirm-layer'].children.filter(n=>String(n.className).includes('ap-extra')).map(n=>n.innerHTML).join('');
        ok('被拒结果层提醒转会路线关闭（T3 第三处）',
          extraHtml.includes('本窗口的转会路线也随之关闭'), extraHtml.slice(0,120));
      }
    }
  }
  ok('被拒路径已实调到（坏样本足够坏）', refused);
  /* ② 冬窗「留」卡披露 */
  urun(PROFILE);
  urun(`viewRound=20; renderMarketTile(); renderMarket();`);
  const stayCard=els['mk-choices'].children[1];
  ok('冬窗「留」卡披露「开口后本窗口不能再示好其他球队」',
    stayCard&&String(stayCard.innerHTML).includes('开口后本窗口不能再示好其他球队'),
    stayCard?String(stayCard.innerHTML).slice(0,140):'no-card');
  ok('冬窗面板仍两张选择卡（结构不变）', els['mk-choices'].children.length===2);
  /* ③ 夏窗确认弹窗同样披露（规则夏冬一致） */
  urun(`viewRound=0; renderVoice();`);
  const cardsS=els['vo-reqs'].children;
  const anyBtn=cardsS.map(btnOf).find(b=>b&&!b.disabled);
  if(anyBtn){ anyBtn.onclick();
    ok('夏窗确认 warn 同样披露互斥（口径一致）',
      els['confirm-warn-text'].textContent.includes('无论成败，本窗口将不能再接触其他球队'));
  } else ok('夏窗确认 warn 同样披露互斥（口径一致）', false, '无可点卡');
}

console.log(`\n== p1a-12055: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);