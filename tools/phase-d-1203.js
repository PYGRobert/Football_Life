/* ============================================================
   1203 Phase D：UI 优化验证（队徽 / 报纸新闻 / 结算与退役报告）
   ------------------------------------------------------------
   A 章 · 队徽资产：100 队全覆盖、零占位图、manifest 完整
   B 章 · 队徽入口：crestHtml 双路径（tier-idx / 队名反查）、
          兜底盾配色确定性、textContent 纯净（老测试口径不破坏）
   C 章 · 展示点：积分榜 / 赛果 / 赛程格 / 对阵卡 / 杯赛卡 /
          抽签行 / 转播 HUD / 模拟过场行 全部插徽（DOM 桩实调）
   D 章 · 报纸新闻：报头刊名 + 日期栏 + 队徽对照 + 官方通栏 + 双栏
   E 章 · 结算与退役：成绩单 2×2 大数字卡 + 头部徽；
          退役独立报告层（评级砸章 / 总账四卡 / 冠军墙 / 高光）
   F 章 · 全局约束：零 emoji、杯赛 idx 透传
   运行：node tools/phase-d-1203.js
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
const eng=read('js/engine.js');
const cups=read('js/cups.js');

/* ---------- A 章 · 队徽资产 ---------- */
console.log('\n-- A 队徽资产 --');
const crestDir=path.join(ROOT,'assets/crests');
const pngs=fs.readdirSync(crestDir).filter(f=>f.endsWith('.png'));
ok('100 支球队队徽文件齐全', pngs.length===100, `${pngs.length}/100`);
const sizes=pngs.map(f=>fs.statSync(path.join(crestDir,f)).size);
ok('零占位图（无 10591B 联赛徽误抓）', !sizes.some(s=>s===10591));
ok('100 张徽字节数互不相同（不是同一张图）', new Set(sizes).size===100,
  `unique=${new Set(sizes).size}`);
ok('全部是合法 PNG（魔数校验）', pngs.every(f=>{
  const b=fs.readFileSync(path.join(crestDir,f));
  return b[0]===0x89&&b.slice(1,4).toString()==='PNG';
}));
const manifest=JSON.parse(read('assets/crests/manifest.json'));
ok('manifest 100 项且 missing 为空',
  Object.keys(manifest.items).length===100&&manifest.missing.length===0);
ok('manifest 标注来源与用途（粉丝/非商业）',
  /football-logos/.test(manifest.source)&&/non-commercial/.test(manifest.source));
/* 文件名口径：<tier>-<idx>.png，与 LEAGUE_TIERS 一一对应 */
const tiers=vm.runInNewContext(read('js/leagues.js')+';LEAGUE_TIERS',{});
const expectKeys=[];
tiers.forEach(t=>t.clubs.forEach((c,i)=>expectKeys.push(t.id+'-'+i)));
ok('文件名与五级联赛 100 队一一对应',
  expectKeys.every(k=>pngs.includes(k+'.png')));

/* ---------- DOM 桩（与 cup-ui 同款最小实现） ---------- */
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
    set innerHTML(v){
      this._html=String(v);
      if(this._html===''){ this.children.length=0; return; }
      /* 桩：解析顶层带 class 的元素为子桩（真实 DOM 会建子节点）。
         成绩单 sr-cards / 退役 rt-stats 的「逐张落下」动画靠
         querySelectorAll('.sr-card') 遍历子节点 —— 不解析就永远空转。 */
      this.children.length=0;
      const re=/<(div|span)\b[^>]*class="([^"]+)"/g;
      let m;
      while((m=re.exec(this._html))){
        const c=mkEl('');
        m[2].split(/\s+/).filter(Boolean).forEach(x=>c._cls.add(x));
        this.children.push(c);
      }
    },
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
    querySelectorAll:sel=>{
      /* 桩：按 class 在 innerHTML 里数（真实 DOM 建子节点，桩不解析嵌套）。
         成绩单/退役报告的「逐张落下」动画与断言都靠它。 */
      if(sel&&sel[0]==='.'){
        const c=sel.slice(1);
        const re=new RegExp('class="[^"]*\\b'+c+'\\b[^"]*"','g');
        const n=(this._html.match(re)||[]).length;
        return Array.from({length:n},()=>mkEl(''));
      }
      return [];
    },
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el.dataset[k]=String(v);},
    getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,
    removeAttribute:k=>{delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{if(el.onclick)el.onclick({target:el});},
    closest:()=>null,scrollTop:0,scrollIntoView:()=>{},
    getContext:()=>null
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

/* ---------- B 章 · 队徽入口 ---------- */
console.log('\n-- B 队徽入口 --');
ok('CREST_BY_NAME 覆盖 100 队且无重名', run('Object.keys(CREST_BY_NAME).length')===100);
const c1=run('crestHtml(1,0,"利物浦",18)');
ok('tier+idx 路径拼出正确文件名', c1.includes('assets/crests/1-0.png'), c1.slice(0,80));
const c2=run('crestHtml(null,null,"阿森纳",18)');
ok('队名反查路径命中同一文件', c2.includes('assets/crests/1-1.png'));
const c3=run('crestHtml(null,null,"自定义队名XYZ",18)');
ok('未知队名直接落兜底盾（no-img，不发请求）',
  c3.includes('no-img')&&!c3.includes('<img'), c3.slice(0,80));
ok('兜底盾带首字与哈希配色', c3.includes('crest-fb')&&c3.includes('--c1:')&&c3.includes('自'));
const colA=run('JSON.stringify(crestColors("利物浦"))');
const colB=run('JSON.stringify(crestColors("利物浦"))');
const colC=run('JSON.stringify(crestColors("阿森纳"))');
ok('兜底配色确定性（同队同色）', colA===colB);
ok('不同队配色有区分', colA!==colC);
ok('onerror 兜底链路存在（加载失败挂 no-img）',
  c1.includes('onerror')&&c1.includes("classList.add('no-img')"));
ok('CSS 兜底盾定义齐全', css.includes('.crest-fb')&&css.includes('.crest.no-img .crest-fb')
  &&css.includes('clip-path'));

/* ---------- C 章 · 展示点插徽（DOM 桩实调） ---------- */
console.log('\n-- C 展示点 --');
run(`
  newGame('徽测','前锋','hometown','none','poacher','taker',424242);
  G.roleId='key'; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  G.trainPlan={line:'body',nature:'basic',days:3,picks:[]}; G.planRound=0;
`);
let err=null;
try{ run('renderAll(); renderFixturePanel(); renderLeaguePanel();'); }catch(e){ err=e.message; }
ok('插徽后渲染全链路无异常', !err, err||'');
/* 积分榜：球队列带徽 */
const lgTable=els['lg-table']?els['lg-table'].innerHTML:'';
ok('积分榜球队列带徽（crest-cell）',
  lgTable.includes('crest-cell')&&lgTable.includes('assets/crests/'), `len=${lgTable.length}`);
ok('积分榜徽数 = 20 行', (lgTable.match(/class="crest[ "]/g)||[]).length===20,
  `${(lgTable.match(/class="crest[ "]/g)||[]).length}`);
/* 赛程格：textContent 纯净 + 兄弟节点挂徽 */
const fxOpp=els['tile-fx-opp']?els['tile-fx-opp'].textContent:'';
const fxCrest=els['tile-fx-crest']?els['tile-fx-crest'].innerHTML:'';
const nextOpp=run('(nextFixture()||{}).opp')||'';
ok('赛程格 textContent 仍是纯队名（老测试口径）', fxOpp===nextOpp&&fxOpp.length>0,
  `text="${fxOpp}" opp="${nextOpp}"`);
ok('赛程格徽挂兄弟节点', fxCrest.includes('assets/crests/')||fxCrest.includes('no-img'));
/* 对阵卡 */
const duel=els['fx-duel']?els['fx-duel'].innerHTML:'';
ok('赛程对阵卡双方带徽', (duel.match(/class="crest[ "]/g)||[]).length===2,
  `${(duel.match(/class="crest[ "]/g)||[]).length}`);
/* 赛果行（先踢一轮才有） */
run(`
  doTraining('body','basic',3,[]);
  prepareMatchFitness();
  const fx0=fixtures[viewRound];
  const m0=simMatch(G,fx0.opp,fx0.home,'normal');
  viewRound++; applyWeekResult(m0,3);
  if(G.pendingReport) G.pendingReport=null;
  renderLeaguePanel();
`);
const lgRes=els['lg-results']?els['lg-results'].innerHTML:'';
ok('积分榜面板赛果行带徽', lgRes.includes('class="crest')&&lgRes.includes('cc-name'));
/* 转播 HUD */
run(`
  prepareMatchFitness();
  const fx1=fixtures[viewRound];
  const m1=simMatch(G,fx1.opp,fx1.home,'normal');
  startMatchPlayback(m1,fx1,viewRound+1,[],[]);
`);
const hud=els['mh-teams']?els['mh-teams'].innerHTML:'';
ok('转播 HUD 双方队徽 + 队名行', hud.includes('mh-teams-row')&&(hud.match(/class="crest[ "]/g)||[]).length===2,
  hud.slice(0,60));
run('matchToken++; matchState.playing=false; $("#match-layer").classList.remove("show");');
/* 模拟过场行 */
const feed=els['sim-feed'];
run('simCineRow("lg win","联赛 R1",crestHtml(null,null,"利物浦",13)+"主 利物浦 · 2-0 · 1球0助 · 7.5分")');
const simRow=feed&&feed.children.length?feed.children[feed.children.length-1].innerHTML:'';
ok('模拟过场行可携带小徽', simRow.includes('class="crest'));
/* 杯赛 idx 透传 */
ok('cupDrawView slim 透传 idx', /slim=t=>t\?\{name:t\.name,tier:t\.tier,idx:t\.idx/.test(cups));
ok('cupWeekSummary 透传 oppIdx', cups.includes('oppIdx:pend.opp&&pend.opp.idx!=null'));
ok('cupWeekPreview 透传 oppIdx', (cups.match(/oppIdx:pend\.opp&&pend\.opp\.idx!=null/g)||[]).length>=2);

/* ---------- D 章 · 报纸新闻 ---------- */
console.log('\n-- D 报纸新闻 --');
const mv=run(`(function(){
  G.transferHistory=[{season:1,from:'利物浦',to:'阿森纳',kind:'upgrade'}];
  return buildTransferNews({club:'阿森纳',tier:1,role:'核心球员',kind:'upgrade'});
})()`);
ok('转会新闻携带 fromClub/toClub/toTier',
  mv.fromClub==='利物浦'&&mv.toClub==='阿森纳'&&mv.toTier===1);
const card=run('newsCardHtml(G.lastTransferNews||{kind:"contract",kicker:"转会快讯",title:"测试加盟",sub:"英超 · 核心球员",fromClub:"利物浦",toClub:"阿森纳",toTier:1,lines:[{who:"俱乐部官方",text:"官方声明。"},{who:"主教练",text:"教练说。"},{who:"球迷",text:"球迷说。"},{who:"测试",text:"本人说。"}]},"第 2 赛季 · 休赛期")');
ok('报头刊名 + 英文刊名', card.includes('足球人生日报')&&card.includes('Football Life Daily'));
ok('日期栏（赛季 + 专刊类型）', card.includes('第 2 赛季')&&card.includes('转会专刊'));
ok('号外横幅保留', card.includes('nc-banner')&&card.includes('nc-flash'));
ok('队徽对照图（旧东家 → 新东家）',
  card.includes('nc-crests')&&card.includes('nc-arrow')
  &&card.includes('assets/crests/1-0.png')&&card.includes('assets/crests/1-1.png'));
ok('官方通栏 + 双栏花边', card.includes('nc-quote official')&&card.includes('nc-cols'));
ok('开档新闻走签约专刊', run('newsCardHtml({kind:"debut",lines:[]},"x")').includes('签约专刊'));
ok('续约新闻走续约专刊', run('newsCardHtml({kind:"renew",lines:[]},"x")').includes('续约专刊'));
ok('开档新闻对象带 toClub/toTier', /toClub:club, toTier:gg\.clubTier/.test(eng));
ok('续约新闻对象带 toClub/toTier', /toClub:o\.club, toTier:o\.tier/.test(eng));
ok('报纸 CSS 齐全', css.includes('.nc-mast')&&css.includes('.nc-mast-date')
  &&css.includes('.nc-cols')&&css.includes('.nc-crests'));
/* 两处过场都走统一构建器 */
ok('playOffseasonCine 用 newsCardHtml', /news\.innerHTML=newsCardHtml\(moved/.test(ui));
ok('playDebutNews 用 newsCardHtml', (ui.match(/newsCardHtml\(moved/g)||[]).length>=2);

/* ---------- E 章 · 结算与退役 ---------- */
console.log('\n-- E 结算与退役 --');
ok('成绩单头部有徽位 #sr-crest', html.includes('id="sr-crest"'));
ok('成绩单大数字卡容器 #sr-cards', html.includes('id="sr-cards"'));
ok('退役独立报告层 #retire-layer', html.includes('id="retire-layer"'));
['rt-title','rt-sub','rt-grade','rt-grade-note','rt-stats','rt-trophies','rt-seasons','rt-epilogue','rt-again']
  .forEach(id=>ok(`退役层存在 #${id}`, html.includes(`id="${id}"`)));
/* 实调成绩单 */
const s=run(`(function(){
  return {season:1,club:'利物浦',tier:1,age:19,apps:38,goals:22,assists:5,
    cupApps:6,cupGoals:3,cupAssists:1,avgRating:7.2,standing:1,impact:52,
    impactAtk:40,impactOrg:8,impactDef:4,cups:null,promoted:false,relegated:false,
    motm:8,cleanSheets:0,minutes:3300,stars:4.5,value:45};
})()`);
let srErr=null;
try{ run('showSeasonReport('+JSON.stringify(s)+',[],[])'); }catch(e){ srErr=e.message; }
ok('showSeasonReport 无异常', !srErr, srErr||'');
const srCards=els['sr-cards']?els['sr-cards'].innerHTML:'';
ok('成绩单 2×2 大数字卡（出场/进球/助攻/评分）',
  (srCards.match(/sr-card/g)||[]).length>=4&&srCards.includes('22')&&srCards.includes('7.2'));
ok('大数字卡带杯赛拆分小字', srCards.includes('含杯赛 3'));
const srCrest=els['sr-crest']?els['sr-crest'].innerHTML:'';
ok('成绩单头部挂俱乐部徽', srCrest.includes('assets/crests/1-0.png'));
const srRowsHtml=(els['sr-rows']?els['sr-rows'].children:[]).map(c=>c.innerHTML).join('');
ok('清单区保留排名/影响/动向（不再重复前四项）',
  srRowsHtml.includes('联赛排名')&&srRowsHtml.includes('个人影响')&&!srRowsHtml.includes('出场次数'),
  srRowsHtml.slice(0,60));
/* 实调退役报告 */
run(`
  G.careerStats={apps:420,goals:260,assists:90,ratings:[7.0,7.2,6.8],seasons:12};
  G.history=[{season:1,club:'利物浦',goals:18,apps:38,standing:3},
             {season:2,club:'利物浦',goals:31,apps:40,standing:1}];
  G.trophies=[{year:2,name:'英超冠军'},{year:2,name:'足总杯冠军'}];
  G.legacy={score:280,grade:'S 传奇巨星',sSeasons:6};
  G.name='徽测'; G.position='前锋';
`);
let rtErr=null;
try{ run('showRetire([])'); }catch(e){ rtErr=e.message; }
ok('showRetire 无异常', !rtErr, rtErr||'');
ok('退役层亮出评级（S 传奇巨星）',
  els['rt-grade']&&els['rt-grade'].textContent==='S 传奇巨星'&&els['rt-grade']._cls.has('gr-s'));
const rtStats=els['rt-stats']?els['rt-stats'].innerHTML:'';
ok('生涯总账四卡（出场/进球/助攻/评分）',
  (rtStats.match(/rt-stat/g)||[]).length>=4&&rtStats.includes('420')&&rtStats.includes('260'));
const rtTroph=els['rt-trophies']?els['rt-trophies'].innerHTML:'';
/* 1205.0b：冠军墙从「每座一条金底 trophy-chip」改为分组计数卡
   （奖杯图 + 赛事名 + ×N + 年份）。原意图（有冠军墙、能读出赛事名、
   全游戏零 emoji）完整保留，只把载体断言跟进到新范式。 */
ok('冠军墙用分组计数卡 + 奖杯素材（无 emoji）',
  rtTroph.includes('tp-card')&&rtTroph.includes('assets/trophies/')
  &&rtTroph.includes('英超冠军')&&rtTroph.includes('×1')
  &&!/\p{Emoji_Presentation}/u.test(rtTroph));
const rtSeasons=els['rt-seasons']?els['rt-seasons'].innerHTML:'';
ok('生涯高光（S 级赛季数 + 单季最多进球）',
  rtSeasons.includes('6 个')&&rtSeasons.includes('31 球'));
ok('退役结语保留', els['rt-epilogue']&&els['rt-epilogue'].textContent.includes('老球迷'));
ok('retireFlow 改走 showRetire（不再纯文字）',
  /* 1204.6：retireFlow 在 showRetire 前加了成就检查（一人一城/传奇退役），
     200 字符窗口放宽到 500，语义不变：退役必须走独立报告层 */
  /function retireFlow\(\)\{[\s\S]{0,500}showRetire\(/.test(ui));
ok('退役层 CSS 齐全', css.includes('.rt-head')&&css.includes('.rt-grade')
  &&css.includes('.rt-stat')&&css.includes('.rt-trophy-wall'));
ok('评级砸章动画复用 gradeSlam', css.includes('.rt-grade.slammed'));

/* ---------- F 章 · 全局约束 ---------- */
console.log('\n-- F 全局约束 --');
/* 零 emoji：检查本次新增/改动的 UI 文本段（crestHtml/newsCardHtml/showRetire） */
const newSegs=[
  ui.slice(ui.indexOf('const CREST_BY_NAME'),ui.indexOf('/* 当前训练模块 */')),
  ui.slice(ui.indexOf('function newsCardHtml'),ui.indexOf('async function playOffseasonCine')),
  ui.slice(ui.indexOf('function showRetire'),ui.indexOf('/* ---------- 赛季开始'))
];
ok('新增代码段零 emoji', !newSegs.some(s=>/\p{Emoji_Presentation}/u.test(s)));
ok('队徽 CSS 不引入 emoji 内容', !/content:'[^']*\\u/.test(css.slice(css.indexOf('Phase D · 队徽'))));
/* 版本号已 bump（收尾时检查，这里只锁格式） */
ok('index.html 资源带版本号', /style\.css\?v=\d+/.test(html)&&/ui\.js\?v=\d+/.test(html));

/* ---------- G 章 · 1203.19 队徽三修复 ---------- */
console.log('\n-- G 1203.19 修复 --');
/* G1 模拟杯赛行：pend.opp 必须是完整对象（带 crestKey），不再是字符串 */
run(`
  newGame('徽修','前锋','hometown','none','poacher','taker',777001);
  G.roleId='key'; G.fitness=fitMax(G);
  fixtures=genFixture(G); viewRound=0;
  G.trainPlan={line:'body',nature:'basic',days:3,picks:[]}; G.planRound=0;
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
const cr=run('(function(){ const r=cupPlayWeek(null,G); return r&&r.pend?{oppType:typeof r.pend.opp, name:r.pend.opp&&r.pend.opp.name, key:r.pend.opp&&r.pend.opp.crestKey}:null; })()');
ok('cupPlayWeek 返回 pend.opp 为对象（含 name/crestKey）',
  cr&&cr.oppType==='object'&&!!cr.name&&!!cr.key, JSON.stringify(cr));
ok('模拟杯赛行徽键可解析（对象键或名字反查）',
  cr&&(cr.key||run('CREST_BY_NAME')[cr.name]), `key=${cr&&cr.key}`);
/* G2 升级后身份键不变：出身队徽跟着名字走 */
const up=run(`(function(){
  const before={name:G.clubName,key:G.clubCrestKey,tier:G.clubTier};
  /* 直接构造升级：改级别 + 重随机索引 + 重建联赛（advanceSeason 同口径） */
  G.clubTier=Math.max(1,G.clubTier-1);
  G.clubIdx=17;
  G.league=createLeague(G.clubTier,G.clubIdx,null,calcCA(G),true,G.clubName,G.clubCrestKey);
  const me=G.league.teams[G.clubIdx];
  return {before,afterName:me.name,afterKey:me.crestKey,
    poolName:clubName(G.clubTier,G.clubIdx)};
})()`);
ok('升级后队名仍是身份名（不是新池位队名）',
  up.afterName===up.before.name&&up.afterName!==up.poolName,
  `${up.before.name} → ${up.afterName}（池位是 ${up.poolName}）`);
ok('升级后队徽键仍是出身键（徽与名匹配）',
  up.afterKey===up.before.key, `${up.before.key} → ${up.afterKey}`);
ok('升级后积分榜徽指向出身队文件',
  run('crestHtml(G.league.tier,G.league.teams[G.clubIdx].idx,G.league.teams[G.clubIdx].name,16,G.league.teams[G.clubIdx].crestKey)')
    .includes('assets/crests/'+up.before.key+'.png'));
/* 转会 = 身份变更：键跟着新东家走 */
const tr=run(`(function(){
  const oldKey=G.clubCrestKey;
  acceptOffer&&0; /* 不真走报价流，直接验证键更新逻辑存在 */
  return {oldKey, hasUpdate:/clubCrestKey=o\\.tier\\+'-'\\+G\\.clubIdx/.test(${JSON.stringify(eng)})};
})()`);
ok('转会时身份键更新为新东家池位', tr.hasUpdate);
/* 老档迁移：无键档按名字/转会史补键 */
const mig=run(`(function(){
  const S={attrVersion:5,attr:{},xp:{},position:'前锋',clubTier:2,clubIdx:17,
    clubName:'韦尔德斯通',transferHistory:[],history:[],careerStats:{ratings:[]},
    trophies:[],achievements:{},seasonStats:{ratings:[]},cupLog:[]};
  /* 韦尔德斯通在 5-12，升级后人在英冠 17 号位 —— 键必须补成 5-12 */
  const m=migrateSave(S);
  return m.clubCrestKey;
})()`);
ok('老档迁移按身份名反查补键（升级档徽不换队）', mig==='5-12', `key=${mig}`);
/* G3 预加载：函数存在、启动即热、renderAll 补热身份键 */
ok('preloadCrests 函数存在且幂等守卫', /function preloadCrests/.test(ui)&&/crestPreloaded/.test(ui));
ok('脚本执行即预热（不等 DOMContentLoaded）', /if\(typeof Image!=='undefined'\) preloadCrests\(\)/.test(ui));
ok('renderAll 补热身份键徽', /function renderAll\(\)\{[\s\S]{0,120}preloadCrests\(\)/.test(ui));
ok('徽 img 不再 lazy（首屏即加载）', !/<img[^>]*loading="lazy"/.test(ui.slice(ui.indexOf('function crestHtml'),ui.indexOf('function preloadCrests'))));
/* crestKey 优先级：显式键 > tier+idx > 名字反查 */
ok('crestKeyOf 显式键优先', run('crestKeyOf(1,0,"利物浦","5-12")')==='5-12');
ok('crestKeyOf 无键回退 tier+idx', run('crestKeyOf(1,0,"利物浦",null)')==='1-0');
ok('crestKeyOf 只有名字走反查', run('crestKeyOf(null,null,"阿森纳",null)')==='1-1');
/* 杯赛摘要透传 crestKey */
ok('cupWeekSummary/Preview 透传 oppCrestKey',
  (cups.match(/oppCrestKey:pend\.opp&&pend\.opp\.crestKey/g)||[]).length>=2);
ok('cupDrawView slim 透传 crestKey', /crestKey:t\.crestKey/.test(cups));
ok('cupBuildPool 玩家队用身份键', /hit\.crestKey=me\.crestKey\|\|G_\.clubCrestKey/.test(cups));

/* ---------- H 章 · 1203.20 续约不产生假转会 ---------- */
console.log('\n-- H 1203.20 续约假转会 --');
/* 源码守卫：UI 按 kind 分工 + engine 层防御 */
ok('showOffers 接受回调按 kind 分工（renew 不覆盖新闻）',
  /const kind=offerKind\(o\);[\s\S]{0,600}if\(kind!=='renew'\)\{[\s\S]{0,120}buildTransferNews/.test(ui));
ok('buildTransferNews 对 renew 早退（engine 层防御）',
  /function buildTransferNews\(o, mode\)\{[\s\S]{0,600}if\(o && o\.kind==='renew'\)/.test(eng));
/* 端到端：有转会史的老将 + 当前队续约 —— 报纸卡不得出现旧东家 */
run(`
  newGame('续测','前锋','hometown','none','poacher','taker',777020);
  G.roleId='key';
  /* 伪造一段生涯：初始队 → 当前队（很久以前的一次真转会） */
  G.transferHistory=[{season:1,from:'利物浦',to:G.clubName,kind:'contract'}];
  G.contractYears=0;
  G.offers=[{kind:'renew',club:G.clubName,tier:G.clubTier,
    role:ROLE_PLAN[G.roleId].name,salary:G.salary,years:3,band:'safe'}];
`);
const beforeClub=run('G.clubName');
let ofErr=null;
try{ run('showOffers({kinds:["renew"]})'); }catch(e){ ofErr=e.message; }
ok('showOffers 渲染续约报价无异常', !ofErr, ofErr||'');
/* 找到「续约」按钮并点它（走真实 UI 回调，不是直调 engine）。
   注意桩的 children：innerHTML 解析出的子桩在前，appendChild 的按钮在后，
   所以按 tagName==='BUTTON' 取，不能按固定下标。 */
const acceptBtn=run(`(function(){
  const card=$('#offers-box').children[0];
  const btns=(card?card.children:[]).filter(c=>c.tagName==='BUTTON');
  return JSON.stringify(btns.map(b=>b.textContent));
})()`);
const btnTexts=JSON.parse(acceptBtn);
ok('续约卡按钮文案是「续约」/「不续约」',
  btnTexts[0]==='续约'&&btnTexts[1]==='不续约', acceptBtn);
let clickErr=null;
try{ run(`(function(){
  const card=$('#offers-box').children[0];
  const b=card.children.filter(c=>c.tagName==='BUTTON')[0];
  b.onclick();
})()`); }catch(e){ clickErr=e.message; }
ok('点击续约无异常', !clickErr, clickErr||'');
const rn=run('JSON.stringify({kind:G.lastTransferNews&&G.lastTransferNews.kind,'
  +'kicker:G.lastTransferNews&&G.lastTransferNews.kicker,'
  +'title:G.lastTransferNews&&G.lastTransferNews.title,'
  +'from:G.lastTransferNews&&G.lastTransferNews.fromClub,'
  +'to:G.lastTransferNews&&G.lastTransferNews.toClub})');
const rnObj=JSON.parse(rn);
ok('续约后新闻仍是 renew（未被转会新闻覆盖）', rnObj.kind==='renew', rn);
ok('续约新闻刊头是「续约快讯」', rnObj.kicker==='续约快讯', `kicker=${rnObj.kicker}`);
ok('续约标题不含「加盟」', rnObj.title&&!rnObj.title.includes('加盟'), `title=${rnObj.title}`);
ok('续约新闻无 fromClub（不摆旧东家）', !rnObj.from, `from=${rnObj.from}`);
ok('续约新闻 toClub 是当前队', rnObj.to===beforeClub, `${rnObj.to} vs ${beforeClub}`);
ok('续约不改俱乐部身份', run('G.clubName')===beforeClub);
ok('续约写入合同年限', run('G.contractYears')===3, `years=${run('G.contractYears')}`);
/* 报纸卡渲染：单徽、无箭头、不出现初始队名 */
const rCard=run('newsCardHtml(G.lastTransferNews,"第 3 赛季 · 休赛期")');
ok('续约报纸卡走「续约专刊」', rCard.includes('续约专刊'));
ok('续约报纸卡无转会箭头', !rCard.includes('nc-arrow'));
ok('续约报纸卡只摆一个队徽侧', (rCard.match(/class="nc-side"/g)||[]).length===1,
  `sides=${(rCard.match(/class="nc-side"/g)||[]).length}`);
ok('续约报纸卡不出现旧东家「利物浦」', !rCard.includes('利物浦'));
ok('续约报纸卡摆当前队徽', rCard.includes('assets/crests/'+run('G.clubCrestKey')+'.png'));
/* engine 层防御：即便有人拿 renew 报价再问一次，也不会得到「加盟」 */
const guardNews=run(`(function(){
  const n=buildTransferNews(G.offers&&G.offers[0]?G.offers[0]:{kind:'renew',club:G.clubName,tier:G.clubTier,role:'核心球员'});
  return JSON.stringify({kind:n.kind,title:n.title,from:n.fromClub||null});
})()`);
const gN=JSON.parse(guardNews);
ok('buildTransferNews(renew) 不返回转会语义',
  gN.kind==='renew'&&!gN.title.includes('加盟')&&!gN.from, guardNews);
/* 真转会仍然正常摆双徽对照（守卫不能把转会也拦掉） */
const realTr=run(`(function(){
  G.transferHistory=[{season:1,from:'利物浦',to:'阿森纳',kind:'upgrade'}];
  const n=buildTransferNews({club:'阿森纳',tier:1,role:'核心球员',kind:'upgrade'});
  return JSON.stringify({kind:n.kind,from:n.fromClub,to:n.toClub});
})()`);
const rT=JSON.parse(realTr);
ok('真转会仍带 fromClub/toClub（守卫不误伤）',
  rT.kind==='upgrade'&&rT.from==='利物浦'&&rT.to==='阿森纳', realTr);
const trCard=run('newsCardHtml({kind:"upgrade",kicker:"转会快讯",title:"X加盟阿森纳",'
  +'sub:"英超 · 核心球员",fromClub:"利物浦",toClub:"阿森纳",toTier:1,lines:[]},"x")');
ok('真转会报纸卡仍有双徽箭头',
  trCard.includes('nc-arrow')&&(trCard.match(/class="nc-side"/g)||[]).length===2);

console.log(`\n== phase-d: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);