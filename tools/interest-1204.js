/* ============================================================
   1204.2 主动示好 + 球队兴趣值系统回归
   ------------------------------------------------------------
   A 章 · 结构锁：引擎函数/常量/状态字段/UI 入口/CSS/HTML
   B 章 · 公式验证：兴趣值矩阵符合足球直觉（确定性，零 RNG）
   C 章 · 示好机制：机会/去重/母队/阈值/定位分档/报价插入
   D 章 · 存档兼容：migrateSave 兜底 + 往返 + advanceSeason 重置
   E 章 · UI 实调：面板渲染/示好按钮/结果反馈（DOM 桩）
   运行：node tools/interest-1204.js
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
const html=read('index.html'),ui=read('js/ui.js'),css=read('assets/style.css'),eng=read('js/engine.js');

/* ---------- A 章 · 结构锁 ---------- */
console.log('\n-- A 结构锁 --');
ok('interestBase 确定性兴趣值函数存在', /function interestBase\(g,tier,clubIdx,summary\)\{/.test(eng));
ok('approachClub 示好入口存在', /function approachClub\(g,tier,clubIdx\)\{/.test(eng));
ok('兴趣阈值 60 / 掷骰 ±8 / 每休赛期 3 次',
  /const INTEREST_THRESHOLD=60;/.test(eng)&&/const INTEREST_JITTER=8;/.test(eng)
  &&/const APPROACHES_PER_OFFSEASON=3;/.test(eng));
ok('处境需求表：保级>中游>中上游>争冠',
  /const INTEREST_NEED=\{title:4, upper:9, safe:15, releg:22\};/.test(eng));
ok('interestRole 三档定位（80核心/70先发/其余轮换）',
  /function interestRole\(interest\)\{/.test(eng)
  &&/if\(interest>=80\) return 'key';/.test(eng)&&/if\(interest>=70\) return 'starter';/.test(eng));
ok('newGame 初始化 approachesLeft/approachLog',
  /approachesLeft:3, approachLog:\[\],/.test(eng));
ok('advanceSeason 重置示好机会',
  /G_\.approachesLeft=APPROACHES_PER_OFFSEASON;/.test(eng)&&/G_\.approachLog=\[\];/.test(eng));
ok('migrateSave 兜底示好字段',
  /if\(typeof S\.approachesLeft!=='number'\) S\.approachesLeft=APPROACHES_PER_OFFSEASON;/.test(eng)
  &&/if\(!Array\.isArray\(S\.approachLog\)\) S\.approachLog=\[\];/.test(eng));
ok('OFFER_INFO 含 approach 类型', /approach:\{kicker:'主动示好 · 对方回应'/.test(ui));
ok('buyOffers/filterOffers kinds 含 approach',
  (ui.match(/'contract','upgrade','sell','renew','approach'/g)||[]).length>=3);
ok('休赛期示好方格 + 面板 HTML', html.includes('id="os-approach"')&&html.includes('id="ov-approach"')
  &&html.includes('id="ap-tabs"')&&html.includes('id="ap-list"')&&html.includes('id="ap-log"'));
ok('示好方格绑定 + renderApproach/doApproach 存在',
  /ap\.onclick=\(\)=>\{ renderApproach\(\); openPanel\('ov-approach'\); \}/.test(ui)
  &&/function renderApproach\(\)\{/.test(ui)&&/function doApproach\(tier,idx,name\)\{/.test(ui));
ok('CSS 示好面板样式齐全', css.includes('.tile.t-approach')&&css.includes('.ap-club')
  &&css.includes('.ap-interest')&&css.includes('.ap-result-bar'));
ok('报价卡展示示好兴趣值', /o\.kind==='approach'&&typeof o\.interest==='number'/.test(ui));

/* ---------- 引擎上下文（B/C/D 章） ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
/* 构造画像：级别+星级+年龄，踢一季生成 summary */
const MK=`(function(tier,stars,age,seed){
  newGame('兴趣','前锋','genius','tech','poacher','none',seed);
  G.clubTier=tier; G.clubIdx=8; G.roleId='key'; G.age=age;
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
  G.league=createLeague(tier,8,null,calcCA(G));
  fixtures=genFixture(G); viewRound=0;
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound; applyWeekResult(m,0); viewRound++;
    G.fitness=fitMax(G);
  }
  advanceSeason();
  return JSON.stringify({stars:caStars(calcCA(G),tier),ca:calcCA(G)});
})`;

/* ---------- B 章 · 公式验证 ---------- */
console.log('\n-- B 公式验证（确定性，零 RNG）--');
{
  const r=JSON.parse(run(`${MK}(1,5,27,424242)`));
  const before=run('G.rngState');
  const title=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  const safe=JSON.parse(run('JSON.stringify(interestBase(G,1,10,G.history[G.history.length-1]))'));
  const after=run('G.rngState');
  ok('interestBase 零 RNG 消耗（预览原则）', before===after);
  ok('英超5★：中游队兴趣 > 争冠队（处境需求差）', safe.total>title.total,
    `中游${safe.total.toFixed(0)} vs 争冠${title.total.toFixed(0)}`);
  ok('能力匹配封顶 50 / 处境需求按档位', title.fit<=50&&title.need===4&&safe.need===15);
  ok('表现声望 0~25 封顶', title.rep>=0&&title.rep<=25);
  /* 英甲天才够不着英超争冠队 */
  const r3=JSON.parse(run(`${MK}(3,5,22,777)`));
  const plTitle=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  const champ=JSON.parse(run('JSON.stringify(interestBase(G,2,5,G.history[G.history.length-1]))'));
  ok('英甲5★天才：英超争冠队兴趣 < 英冠中上游（能力匹配跨级衰减）',
    plTitle.total<champ.total, `英超争冠${plTitle.total.toFixed(0)} vs 英冠${champ.total.toFixed(0)}`);
  ok('英甲天才英超争冠队兴趣 < 60（够不着）', plTitle.total<60, plTitle.total.toFixed(0));
  /* 老将声望折扣 */
  const rOld=JSON.parse(run(`${MK}(1,5,34,424242)`));
  const oldRep=JSON.parse(run('JSON.stringify(interestBase(G,1,10,G.history[G.history.length-1]))'));
  ok('34岁老将表现声望被折扣（rep < 巅峰）', oldRep.rep<25, oldRep.rep.toFixed(1));
}

/* ---------- C 章 · 示好机制 ---------- */
console.log('\n-- C 示好机制 --');
{
  run(`${MK}(1,5,27,424242)`);
  ok('advanceSeason 后机会重置为 3', run('G.approachesLeft')===3);
  ok('示好记录清空', run('G.approachLog.length')===0);
  /* 母队拒绝 */
  const own=JSON.parse(run('JSON.stringify(approachClub(G,1,8))'));
  ok('向母队示好被拒（ownClub）', !own.ok&&own.reason==='ownClub');
  ok('母队示好不消耗机会', run('G.approachesLeft')===3);
  /* 三次示好 */
  const a1=JSON.parse(run('JSON.stringify(approachClub(G,1,10))'));
  ok('英超5★示好中游队 → 递报价', a1.ok&&a1.offer&&a1.interest>=60, `兴趣${a1.interest}`);
  ok('报价 kind=approach 且带 interest', a1.offer&&a1.offer.kind==='approach'&&typeof a1.offer.interest==='number');
  ok('报价插到 offers 最前', run('G.offers[0].kind')==='approach');
  ok('示好消耗一次机会', run('G.approachesLeft')===2);
  ok('示好记录写入（含分解）', run('G.approachLog.length')===1
    &&run('typeof G.approachLog[0].fit')==='number');
  /* 重复示好 */
  const dup=JSON.parse(run('JSON.stringify(approachClub(G,1,10))'));
  ok('同一休赛期重复示好同一家被拒（dup）', !dup.ok&&dup.reason==='dup');
  ok('重复示好不消耗机会', run('G.approachesLeft')===2);
  /* 用完机会 */
  run('approachClub(G,1,2); approachClub(G,2,5)');
  ok('三次机会用完', run('G.approachesLeft')===0);
  const no=JSON.parse(run('JSON.stringify(approachClub(G,3,5))'));
  ok('无机会时示好被拒（noChance）', !no.ok&&no.reason==='noChance');
  /* 定位分档 */
  ok('interestRole 80+核心 / 70+先发 / 其余轮换',
    run('interestRole(85)')==='key'&&run('interestRole(75)')==='starter'&&run('interestRole(65)')==='squad');
  /* 接受 approach 报价 → 永久转会 */
  run('G.approachesLeft=3; G.approachLog=[]; G.offers=[]');
  const res=JSON.parse(run('JSON.stringify(approachClub(G,1,10))'));
  if(res.offer){
    const idx=run('G.offers.findIndex(o=>o.kind==="approach")');
    run('acceptOffer('+idx+')');
    ok('接受示好报价 → 转会成功（级别/合同/定位）',
      run('G.clubTier')===1&&run('G.contractYears')>=2&&run('G.roleId')!=null);
    ok('转会后 offers 清空', run('G.offers.length')===0);
    ok('转会历史记录 approach 类型', run('G.transferHistory[G.transferHistory.length-1].kind')==='approach');
  }else{ ok('接受示好报价（构造失败）',false); }
}

/* ---------- D 章 · 存档兼容 ---------- */
console.log('\n-- D 存档兼容 --');
{
  /* 旧档无示好字段 → migrateSave 兜底 */
  const mig=JSON.parse(run(`(function(){
    const old={attrVersion:5,position:'前锋',clubTier:1,clubIdx:8,
      attr:{finishing:15,pace:15,stamina:15,technique:15,offball:15,decisions:15,composure:15,heading:12,strength:12,jumping:12,flair:12,dribbling:12,passing:12,vision:12,tackling:8,marking:8,aggression:10,teamwork:12,workrate:12},
      xp:{},season:3,age:24,seed:12345,fieldRoleId:'poacher',contractYears:2,salary:50,marketValue:500};
    const S=migrateSave(old);
    return JSON.stringify({left:S.approachesLeft,log:Array.isArray(S.approachLog)});
  })()`));
  ok('旧档 migrateSave 兜底 approachesLeft=3', mig.left===3);
  ok('旧档 migrateSave 兜底 approachLog=[]', mig.log===true);
  /* 存档往返 */
  run(`${MK}(1,5,27,424242)`);
  run('approachClub(G,1,10)');
  run('saveGame(1)');
  const loaded=run('loadGame(1)');
  ok('存档往返成功', loaded===true);
  ok('往返后机会/记录保留', run('G.approachesLeft')===2&&run('G.approachLog.length')===1);
}

/* ---------- E 章 · UI 实调（DOM 桩） ---------- */
console.log('\n-- E UI 实调 --');
{
  const uctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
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
      set innerHTML(v){this._html=String(v);if(this._html==='')this.children.length=0;},
      get className(){return [...this._cls].join(' ');},
      set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild:c=>{el.children.push(c);return c;},
      removeChild:c=>{const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
      insertAdjacentHTML:(pos,h)=>{el._html+=String(h);},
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
  urun(`
    newGame('示好UI','前锋','genius','tech','poacher','none',424242);
    G.clubTier=1; G.clubIdx=8; G.roleId='key';
    ATTRS_BY_POS['前锋'].forEach(k=>{G.attr[k]=17;});
    G.attr.stamina=16; G.potential=300; G.fitness=fitMax(G);
    G.league=createLeague(1,8,null,calcCA(G));
    fixtures=genFixture(G); viewRound=0;
    for(let r=0;r<38;r++){
      prepareMatchFitness();
      const fx=fixtures[viewRound];
      const m=simMatch(G,fx.opp,fx.home,'normal');
      m.round=viewRound; applyWeekResult(m,0); viewRound++;
      G.fitness=fitMax(G);
    }
    advanceSeason();
  `);
  /* renderOffseason 更新示好方格 */
  urun('renderOffseason()');
  ok('休赛期方格显示剩余机会 3', els['os-approach-count'].textContent==='3');
  /* 打开面板 */
  urun('renderApproach()');
  ok('面板机会文案', els['ap-chance'].textContent.includes('3'));
  ok('联赛 tab 渲染 5 级', els['ap-tabs'].children.length===5);
  ok('球队列表渲染 20 支', els['ap-list'].children.length===20);
  /* 母队按钮禁用 */
  const ownRow=els['ap-list'].children[8];
  const ownBtn=ownRow.children.find(c=>c.tagName==='BUTTON');
  ok('母队行按钮禁用（母队）', ownBtn&&ownBtn.disabled&&ownBtn.textContent==='母队');
  /* 非母队可示好 */
  const row10=els['ap-list'].children[10];
  const btn10=row10.children.find(c=>c.tagName==='BUTTON');
  ok('中游队行按钮可示好', btn10&&!btn10.disabled&&btn10.textContent==='示好');
  /* 点击示好 → 机会减少 + 记录渲染 */
  btn10.onclick();
  ok('示好后机会减为 2', urun('G.approachesLeft')===2);
  ok('示好记录区渲染', els['ap-log'].innerHTML.includes('本休赛期示好记录'));
  /* 切换联赛 tab */
  const tab2=els['ap-tabs'].children[1];
  tab2.onclick();
  ok('切换到英冠 tab 后列表仍 20 支', els['ap-list'].children.length===20);
  /* 重渲染后 children 重建，取新元素验高亮 */
  ok('英冠 tab 高亮', els['ap-tabs'].children[1].className.includes('on'));
}

console.log(`\n== interest-1204: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);