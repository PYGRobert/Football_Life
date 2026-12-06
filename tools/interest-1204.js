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
ok('buyOffers kinds 收窄为 renew/approach（1204.3 被动市场移除）',
  /function buyOffers\(\)\{ return \(G&&G\.offers\|\|\[\]\)\.filter\(o=>\['renew','approach'\]\.includes\(offerKind\(o\)\)\); \}/.test(ui));
ok('休赛期示好方格 + 面板 HTML', html.includes('id="os-approach"')&&html.includes('id="ov-approach"')
  &&html.includes('id="ap-tabs"')&&html.includes('id="ap-list"')&&html.includes('id="ap-log"'));
ok('示好方格绑定 + renderApproach/doApproach 存在',
  /ap\.onclick=\(\)=>\{ renderApproach\(\); openPanel\('ov-approach'\); \}/.test(ui)
  &&/function renderApproach\(\)\{/.test(ui)&&/function doApproach\(tier,idx,name\)\{/.test(ui));
ok('CSS 示好面板样式齐全', css.includes('.tile.t-approach')&&css.includes('.ap-club')
  &&css.includes('.ap-interest')&&css.includes('.ap-result-bar'));
ok('报价卡展示示好兴趣值', /o\.kind==='approach'&&typeof o\.interest==='number'/.test(ui));

/* ---------- A2 · 1204.3 购买报价模块移除 + 浮层修复 ---------- */
ok('引擎被动报价生成器全部移除',
  !/function genOffers\(/.test(eng)&&!/function genEliteBid\(/.test(eng)
  &&!/function genChampionBid\(/.test(eng)&&!/function genHeadlinerBids\(/.test(eng)
  &&!/function genUpgradeOffer\(/.test(eng)&&!/function genSellOffers\(/.test(eng)
  &&!/function seasonFate\(/.test(eng));
ok('advanceSeason 结算清空报价（到期只留母队续约）',
  /G_\.offers=\[\];\n  if\(G_\.contractYears<=0\)\{/.test(eng));
ok('migrateSave 过滤旧被动报价（只留 renew/approach）',
  /S\.offers=S\.offers\.filter\(o=>o && \(o\.kind==='renew'\|\|o\.kind==='approach'\)\);/.test(eng));
ok('购买报价方格从 HTML 移除', !html.includes('id="os-offers"'));
ok('OFFER_INFO 只剩 renew/approach',
  !/contract:\{kicker/.test(ui)&&!/upgrade :\{kicker/.test(ui)&&!/sell    :\{kicker/.test(ui));
ok('合同面板承接报价入口（from=ov-contract）',
  /showOffers\(\{kinds:\['renew','approach'\],from:'ov-contract'\}\)/.test(ui));
ok('offer-layer 带返回按钮', html.includes('data-close="offer-layer"'));
ok('拒绝报价只移除当前份（不清空全部）',
  /const si=G\.offers\.indexOf\(o\); if\(si>=0\) G\.offers\.splice\(si,1\);/.test(ui));
ok('os-bar 显式 z-index 压住悬停方格（浮层修复）',
  /#os-bar\{[^}]*z-index:40;/.test(css));
ok('openConfirm 统一清理 ap-extra（兴趣条不再残留到下个弹窗）',
  /querySelectorAll\('\.ap-extra'\)/.test(ui)&&/stale\.forEach\(n=>\{ if\(n\.remove\) n\.remove\(\); \}\)/.test(ui));
ok('示好兴趣条走 opts.extra（不再调用方 insertAdjacentHTML 后无人收尸）',
  /yes:'查看报价', no:'稍后再看', extra:bar/.test(ui)
  &&/yes:'知道了', no:'关闭', extra:bar/.test(ui)
  &&!/sub\.insertAdjacentHTML\('afterend',bar\)/.test(ui));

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
  ok('表现声望 0~35 封顶（1204.6：传奇产量加成扩到 35）', title.rep>=0&&title.rep<=35);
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

/* ---------- B2 章 · 1204.6 兴趣校准：恐怖赛季必须有匹配的兴趣 ----------
   用户反馈：英超单季 74 球 42 助（场均 8.6）兴趣只有 70，不可思议。
   根因：grade 在普通 S 赛季（35+10）就顶满 1.0，rep 封顶 25 ——
   恐怖赛季与刚够 S 的赛季拿一样的 22 分，争冠队天花板 76。
   修复：传奇产量加成（贡献超额比每 +0.1 给 +1.2，封顶 +12），
   rep 上限 25 → 35。本章锁住「恐怖 > 普通 S > 普通 A」的区分度。 */
console.log('\n-- B2 兴趣校准（恐怖赛季区分度）--');
{
  run(`${MK}(1,5,27,424242)`);
  /* 普通 S 赛季（真实模拟产出 ≈34+11） */
  const normalS=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  /* 恐怖赛季：把 summary 改成用户实测的 74+42（48 场，场均 8.6）。
     impact 按真实口径估算：进攻=球×1.0+射正×0.15，策应=助×0.8+关键传球×0.25，
     74 球 42 助 ≈ 167 三维合计（折算 38 场 ≈132，超额比 ≈2.6）。 */
  run(`(function(){const h=G.history[G.history.length-1];
    h.apps=48;h.goals=74;h.assists=42;h.avgRating=8.6;h.impact=167;h.stars=5;})()`);
  const monster=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  ok('恐怖赛季兴趣显著高于普通 S 赛季（区分度回来了）',
    monster.total>normalS.total+5,
    `恐怖${monster.total.toFixed(1)} vs 普通S${normalS.total.toFixed(1)}`);
  ok('恐怖赛季对争冠队兴趣 ≥80（核心定位稳拿，掷骰前）',
    monster.total>=80, monster.total.toFixed(1));
  ok('恐怖赛季 rep 吃满传奇产量加成（≥32）', monster.rep>=32, monster.rep.toFixed(1));
  ok('普通 S 赛季 rep 仍受控（≤28，不批发核心）', normalS.rep<=28, normalS.rep.toFixed(1));
  /* 掷骰后最差情况（−8）仍 ≥70：恐怖赛季不会掉到轮换档 */
  ok('恐怖赛季掷骰最差仍 ≥72（先发保底）', monster.total-8>=72, (monster.total-8).toFixed(1));
  /* 中游队对恐怖赛季：接近满兴趣（饥渴 + 传奇） */
  const monsterSafe=JSON.parse(run('JSON.stringify(interestBase(G,1,10,G.history[G.history.length-1]))'));
  ok('中游队对恐怖赛季兴趣 ≥95（几乎必签）', monsterSafe.total>=95, monsterSafe.total.toFixed(1));
  /* 跨级护栏不受影响：英甲天才的恐怖赛季也够不着英超争冠队 */
  run(`${MK}(3,5,22,777)`);
  run(`(function(){const h=G.history[G.history.length-1];
    h.apps=48;h.goals=74;h.assists=42;h.avgRating=8.6;h.impact=167;h.stars=5;})()`);
  const plMonster=JSON.parse(run('JSON.stringify(interestBase(G,1,2,G.history[G.history.length-1]))'));
  ok('英甲天才恐怖赛季仍够不着英超争冠队（能力匹配跨级衰减不被声望绕过）',
    plMonster.total<60, plMonster.total.toFixed(1));
  /* 传奇加成零 RNG（预览原则） */
  const rngBefore=run('G.rngState');
  run('interestBase(G,1,2,G.history[G.history.length-1]); interestBase(G,1,10,G.history[G.history.length-1])');
  ok('传奇产量加成零 RNG 消耗', run('G.rngState')===rngBefore);
  /* 老存档 summary 缺 impact → 不加成（口径不变） */
  const legacy=JSON.parse(run(`(function(){
    const h=G.history[G.history.length-1];
    const old={apps:h.apps,avgRating:h.avgRating,stars:h.stars,position:'前锋',role:'poacher'};
    return JSON.stringify(interestBase(G,1,2,old));
  })()`));
  ok('老档缺 impact 不加成（rep ≤26，回退旧口径）', legacy.rep<=26, legacy.rep.toFixed(1));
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
      /* 与真实 DOM 一致：任何 innerHTML 赋值都重建子节点 */
      set innerHTML(v){this._html=String(v);this.children.length=0;},
      get className(){return [...this._cls].join(' ');},
      set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
      classList:{add:(...c)=>c.forEach(x=>el._cls.add(x)),remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
        contains:c=>el._cls.has(c),toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}},
      appendChild:c=>{el.children.push(c);c.parentNode=el;return c;},
      remove:()=>{const pn=el.parentNode;if(pn){const i=pn.children.indexOf(el);if(i>=0)pn.children.splice(i,1);el.parentNode=null;}},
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
  /* 1204.4：登记静态 HTML 的父子关系（openConfirm 的 extra 插入/清理
     依赖 confirm-sub.parentNode）。只接需要的几条，不解析整棵 DOM。 */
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
  /* 1205.5 T4① 随版校准：列表改为「可签置顶 + 兴趣降序 + 低兴趣折叠」，
     children 数不再恒 20、index 8/10 不再稳定。改为：
     ① 展开后 20 支不丢（信息层不删数据）② 按行内母队标记/可点按钮找行。
     这是 harness 与新信息架构失配，不是放宽标准（p1a-12055 有独立折叠守卫）。 */
  const foldBtn=els['ap-fold'];
  if(foldBtn&&foldBtn.onclick) foldBtn.onclick();   /* 展开（若无可折叠行则无操作） */
  ok('球队列表展开后 20 支不丢', els['ap-list'].children.length===20);
  /* 母队按钮禁用（按行内标记找，不依赖 index） */
  const ownRow=els['ap-list'].children.find(r=>String(r.innerHTML).includes('母队'));
  const ownBtn=ownRow&&ownRow.children.find(c=>c.tagName==='BUTTON');
  ok('母队行按钮禁用（母队）', ownBtn&&ownBtn.disabled&&ownBtn.textContent==='母队');
  /* 非母队可示好（找第一个可点「示好」按钮的行） */
  const row10=els['ap-list'].children.find(r=>{
    const b=r.children.find(c=>c.tagName==='BUTTON');
    return b&&!b.disabled&&b.textContent==='示好';
  });
  const btn10=row10&&row10.children.find(c=>c.tagName==='BUTTON');
  ok('中游队行按钮可示好', btn10&&!btn10.disabled&&btn10.textContent==='示好');
  /* 点击示好 → 机会减少 + 记录渲染 */
  btn10.onclick();
  ok('示好后机会减为 2', urun('G.approachesLeft')===2);
  ok('示好记录区渲染', els['ap-log'].innerHTML.includes('本休赛期示好记录'));
  /* 切换联赛 tab */
  const tab2=els['ap-tabs'].children[1];
  tab2.onclick();
  /* 切 tab 后默认折叠态：展开再验 20 支 */
  if(els['ap-fold']&&els['ap-fold'].onclick) els['ap-fold'].onclick();
  ok('切换到英冠 tab 后列表仍 20 支', els['ap-list'].children.length===20);
  /* 重渲染后 children 重建，取新元素验高亮 */
  ok('英冠 tab 高亮', els['ap-tabs'].children[1].className.includes('on'));

  /* ---- 1204.4：兴趣条生命周期 = 弹窗生命周期 ---- */
  /* 上面 btn10.onclick() 已触发一次示好（成功或婉拒都会 openConfirm）。
     确认框里应有且仅有一份 ap-extra；再开一个普通确认框必须清掉。 */
  {
    const cfPanel=els['confirm-layer'];
    /* 桩的 querySelectorAll 返回 []，清理走 children 兜底 ——
       但 confirm-sub 的 parentNode 在桩里未登记（HTML 静态结构），
       所以这里直接验 openConfirm 的 extra 插入/清理行为本身。 */
    urun(`openConfirm('测试弹窗',()=>{},{sub:'普通确认',extra:'<div class="ap-result-bar"></div>'})`);
    /* 插入后 sub 的兄弟里应出现 ap-extra（桩路径） */
    const sub=els['confirm-sub'];
    const hasExtra=sub.parentNode
      ?sub.parentNode.children.some(n=>String(n.className).includes('ap-extra'))
      :false;
    ok('extra 注入确认框（ap-extra 容器）', hasExtra===true);
    urun(`openConfirm('下一个弹窗',()=>{},{sub:'不带 extra'})`);
    const stillThere=sub.parentNode
      ?sub.parentNode.children.some(n=>String(n.className).includes('ap-extra'))
      :false;
    ok('下一个 openConfirm 清掉上一轮兴趣条', stillThere===false);
  }

  /* ---- 1204.3：报价入口收进合同面板 + 拒绝只移除当前份 ---- */
  /* 构造：母队续约 + 一份示好回应并存 */
  urun(`
    G.offers=[
      {kind:'renew',club:myClubName(G),tier:G.clubTier,clubIdx:G.clubIdx,band:'title',
       role:ROLE_PLAN[G.roleId].name,salary:G.salary*1.18,years:3,renew:true},
      {kind:'approach',club:'测试联',tier:1,clubIdx:3,band:'upper',
       role:ROLE_PLAN.starter.name,salary:G.salary*1.3,years:3,interest:75}
    ];
  `);
  urun('renderContract()');
  const cbody=els['contract-body'];
  const entryBtn=cbody.children.find(c=>c.tagName==='BUTTON');
  ok('合同面板出现待处理报价入口（2 份）',
    !!entryBtn&&entryBtn.textContent.includes('2'));
  /* 点开报价层：来源记录 + 两张卡 */
  entryBtn.onclick();
  ok('报价层从合同面板打开（panelFrom 记录）',
    urun("panelFrom['offer-layer']")==='ov-contract');
  ok('报价层渲染 2 张卡', els['offers-box'].children.length===2);
  /* 拒绝第一张（续约）→ 只移除它，另一张还在 */
  const card0=els['offers-box'].children[0];
  const stayBtn=card0.children.filter(c=>c.tagName==='BUTTON')[1];
  stayBtn.onclick();
  ok('拒绝续约只移除当前份（示好回应保留）',
    urun('G.offers.length')===1&&urun("G.offers[0].kind")==='approach');
  ok('报价层剩 1 张卡且不关闭', els['offers-box'].children.length===1
    &&els['offer-layer'].classList.contains('show'));
  /* 拒绝最后一张 → 层关闭 */
  const card1=els['offers-box'].children[0];
  const stayBtn1=card1.children.filter(c=>c.tagName==='BUTTON')[1];
  stayBtn1.onclick();
  ok('拒绝最后一份后报价层关闭', !els['offer-layer'].classList.contains('show'));
  ok('报价清空后合同面板不再显示入口',
    (urun('renderContract()'),!els['contract-body'].children.some(c=>c.tagName==='BUTTON')));
}

console.log(`\n== interest-1204: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);