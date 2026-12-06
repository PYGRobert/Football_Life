/* ============================================================
   1205.15 B1 守卫：赛后「状态与机会」对账卡
   ------------------------------------------------------------
   立项依据：v14 全面检视报告 B1（信息层断链，L3 取证：
   m.form / m.xg 引擎已有，UI 零消费）。
   取证探针：tools/_probe-b1-120515.js（912 场 stable 实测）——
   球队进球/球队xG 均值 1.050，个人进球/球队xG 仅 0.204。
   口径裁定（纪律 15：旧报告是线索不是工单）：v14 原文
   「本场机会 1.8:0.7，你打进 0 球」按个人口径对账会几乎每场
   触发「机会没兑现」（个人产量只占球队期望 ~20%）—— 文案沦为
   噪音。对账行改为**球队机会 vs 全队进球**，个人发挥由 form
   档位解释。persXG 不在 simMatch 返回对象里，取它要动引擎，
   与 B1「0 个引擎变量」冲突，本批不做。

   ------------------------------------------------------------
   信号注册（跑前写死；事后不得追认）
   released_variable：
     · renderFinal 新增 reconcileCardHtml（form 档位 + 球队 xG 对账）
     · matchLog 两处写入增 form/xg 字段（原始浮点，异常 null）
     · matchLog 上限 12 → 38（MATCH_LOG_CAP，一季联赛轮次）
     · 现状面板新增 #st-form 连续状态条（>=3 场低迷，纯读 matchLog）
   held_constant：
     · 引擎模拟流全部（simMatch/playerFormRoll/cupExtraTime 一字未动）
     · form 抽样分布（均值锚 1、截断 0.15~2.10、惯性 0.25）
     · 伤缺观战路径（spectateResult form:1 是占位，不加对账卡）
     · 杯赛 cupLog（独立日志，本批不扩字段）
     · SAVE_VERSION 语义（只随版 bump，不改迁移逻辑）
   pass（主信号）：
     A1 档位边界锁：0.49→消失 / 0.5→低迷 / 0.84→低迷 / 0.85→正常 /
        1.14→正常 / 1.15→不错 / 1.5→不错 / 1.51→火热（v14 逐字边界）
     A2 非法输入（null/NaN/0/负数）→ null，调用方整块隐藏
     B1 对账卡：form<0.5 出现「近乎消失」、form>1.5 出现「状态火热」；
        球队进球−xG ≤−1 →「机会没兑现」、≥+1 →「超水平兑现」
     B2 加时扣回：cupExtraTime 改 score 不改 xg → 对账按 90 分钟口径
     B3 渲染零 RNG：同 m 重复渲染逐字一致 + rnd 计数为 0
     B4 文案铁律：不出现「实力下降/能力下降」类措辞（form 是当场状态）
     C1 matchLog 字段兜底：logFormOf/logXgOf 异常一律 null
     C2 上限 38：两处写入都用 MATCH_LOG_CAP，旧 12 上限清零
     C3 老档降级：matchLog 无 form/xg → 对账卡整块隐藏、状态条不显示
     D1 状态条：连续 >=3 场 form<0.85 才显示；中断即停；伤缺期隐藏
     D2 状态条数据源是 matchLog（不是 meTeam.pForm —— 那是下一场种子）
     E1 stable 逐比特：引擎源码除 SAVE_VERSION 外与取证基线一致；
        改动后生涯循环指纹与探针基线全等（912 场读数不变）
     E2 新 UI 函数零 RNG（20 轮实调 rnd 计数 0）
     F1 版本号 7 处一致 2026120519100 + SAVE_VERSION 同步
     F2 p7 已纳入全量清单（_runall）
   fail：A1/B1/B2/C3/D1 红 → 口径抄错或兜底失效，先修手法不许放宽标准
   confounded：
     · 取证探针的 form 分布（两端 ~6%）是 stable 实测，不是设计注释
       写的 10% —— 惯性+体能压制收窄了尾部。守卫锁实测分布，不锁注释。
     · 个人进球占比 0.204 只用于证「xg 是球队级」，不用于定标文案阈值。
   stop：
     S1 reconcileCardHtml/formBandOf/formStreakOf 出现 rnd/pick/ri → 停
     S2 引擎 simMatch/playerFormRoll 被改 → 停（E1 证红）
     S3 对账卡把 form 说成「实力/能力下降」→ 停（B4 证红）
     S4 伤缺观战路径被加对账卡（form:1 占位值会编造「状态正常」）→ 停
   rollback（v14 报告写死）：
     · 若披露后玩家把「状态低迷」误读为「该练了」→ 文案回炉（不是撤功能）
     · 本守卫 B4「是当场状态，不是能力」常驻文案即该触发器的哨兵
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),
      html=read('index.html'),cssRaw=read('assets/style.css');
const css=cssRaw.replace(/\/\*[\s\S]*?\*\//g,'');
const FILES=['leagues.js','data.js','league.js','cups.js','engine.js'];
const SRC={};FILES.forEach(f=>{SRC[f]=read('js/'+f);});

/* ---------- 0. 结构锁（防无声回退） ---------- */
console.log('\n== 0. 结构锁 ==');
ok('0.1 reconcileCardHtml / formBandOf / formStreakOf / logFormOf / logXgOf 存在',
  /function reconcileCardHtml\(m\)\{/.test(ui)&&/function formBandOf\(f\)\{/.test(ui)
  &&/function formStreakOf\(g\)\{/.test(ui)&&/function logFormOf\(m\)\{/.test(ui)
  &&/function logXgOf\(m\)\{/.test(ui));
ok('0.2 renderFinal 挂对账卡（final-note 之后、final-extra 之前）',
  /\$\{reconcileCardHtml\(m\)\}/.test(ui));
ok('0.3 MATCH_LOG_CAP=38 且两处写入都用它（旧 12 上限清零）',
  /const MATCH_LOG_CAP=38;/.test(ui)
  &&(ui.match(/G\.matchLog\.length>MATCH_LOG_CAP/g)||[]).length===2
  &&!/G\.matchLog\.length>12/.test(ui));
ok('0.4 matchLog 两处写入都带 form/xg 兜底字段',
  (ui.match(/form:logFormOf\(m\),xg:logXgOf\(m\)/g)||[]).length===2);
ok('0.5 现状面板状态条接线（renderStatusPanel 末尾调 renderFormStreak）',
  /renderOutputPreview\(\);\s*\n\s*renderFormStreak\(\);/.test(ui)
  &&/function renderFormStreak\(\)\{/.test(ui));
ok('0.6 index.html 有 #st-form 容器且默认隐藏',
  /id="st-form"[^>]*style="display:none"/.test(html));
ok('0.7 CSS 齐全（.recon-card / .recon-form / .recon-xg / .st-form）',
  css.includes('.recon-card{')&&css.includes('.recon-form{')
  &&css.includes('.recon-xg{')&&css.includes('.st-form{'));
ok('0.8 伤缺观战/未登场路径不加对账卡（form:1 是占位，不编造状态）',
  (()=>{
    const sp=ui.slice(ui.indexOf('function renderSpectateFinal'),ui.indexOf('function orderBeatsForPlay'));
    const np=ui.slice(ui.indexOf('function renderNotPlayed'),ui.indexOf('function cupOutcomeText'));
    return !sp.includes('reconcileCardHtml')&&!np.includes('reconcileCardHtml');
  })());

/* ---------- DOM 桩（与 p6 同款最小实现） ---------- */
const U=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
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
    set innerHTML(v){this._html=String(v);this.children.length=0;},
    get className(){return [...this._cls].join(' ');},
    set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
    classList:{
      add:(...c)=>c.forEach(x=>el._cls.add(x)),
      remove:(...c)=>c.forEach(x=>el._cls.delete(x)),
      contains:c=>el._cls.has(c),
      toggle:(c,on)=>{if(on===undefined)on=!el._cls.has(c);on?el._cls.add(c):el._cls.delete(c);return on;}
    },
    appendChild:c=>{el.children.push(c);return c;},
    removeChild:c=>{const i=el.children.indexOf(c);if(i>=0)el.children.splice(i,1);return c;},
    querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):mkEl(''),
    querySelectorAll:()=>[],
    addEventListener:()=>{},
    setAttribute:(k,v)=>{el.dataset[k]=String(v);},
    getAttribute:k=>el.dataset[k]!=null?el.dataset[k]:null,
    removeAttribute:k=>{delete el.dataset[k];},
    focus:()=>{},blur:()=>{},click:()=>{},closest:()=>null,
    scrollTop:0,scrollIntoView:()=>{},getContext:()=>null
  };
  return el;
}
const els={};
[...new Set((html.match(/id="([^"]+)"/g)||[]).map(s=>s.slice(4,-1)))].forEach(id=>{
  els[id]=mkEl(id);
});
U.document={
  getElementById:id=>els[id]||null,
  querySelector:sel=>(sel&&sel[0]==='#')?(els[sel.slice(1)]||null):null,
  querySelectorAll:()=>[],
  createElement:tag=>{const e=mkEl('');e.tagName=String(tag).toUpperCase();return e;},
  addEventListener:()=>{},
  body:mkEl('body')
};
U.window={addEventListener:()=>{},innerHeight:800,innerWidth:400,onerror:null};
U.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
U.location={reload:()=>{}};
vm.runInContext(FILES.map(f=>SRC[f]).join('\n')+'\n'+read('js/ui.js'),U);
const urun=s=>vm.runInContext(s,U);
urun(`newGame('B1守卫','前锋','genius','tech','poacher','none',20261203,'stable');
  G.clubTier=1; G.clubIdx=8; matchState={fx:{opp:'阿森纳',home:true},m:null,unl:[]};`);

/* ---------- A. 档位边界锁（v14 逐字边界） ---------- */
console.log('\n== A. form 五档边界 ==');
{
  const ids=JSON.parse(urun('JSON.stringify([0.15,0.49,0.5,0.84,0.85,1.14,1.15,1.5,1.51,2.1].map(f=>formBandOf(f).id))'));
  ok('A1 边界逐字：0.49消失/0.5低迷/0.84低迷/0.85正常/1.14正常/1.15不错/1.5不错/1.51火热',
    ids.join(',')==='gone,gone,cold,cold,norm,norm,good,good,hot,hot', ids.join(','));
  const names=JSON.parse(urun('JSON.stringify([formBandOf(0.3).name,formBandOf(0.7).name,formBandOf(1.0).name,formBandOf(1.3).name,formBandOf(1.8).name])'));
  ok('A1b 五档文案名齐全（近乎消失/状态低迷/状态正常/状态不错/状态火热）',
    names.join(',')==='近乎消失,状态低迷,状态正常,状态不错,状态火热', names.join(','));
}
ok('A2 非法输入 → null（null/NaN/0/负数/字符串，不编造档位）',
  urun('JSON.stringify([formBandOf(null),formBandOf(NaN),formBandOf(0),formBandOf(-1),formBandOf("0.7")])')
  ==='[null,null,null,null,null]');

/* ---------- B. 对账卡（DOM 桩实调 renderFinal） ---------- */
console.log('\n== B. 赛后对账卡 ==');
const M_LOW={played:true,starter:true,form:0.42,goals:0,assists:0,minutes:90,
  rating:5.4,motm:false,tackles:2,keyPasses:1,score:[0,2],win:false,draw:false,
  xg:{my:2.1,opp:0.8},subbed:false};
const M_HOT={played:true,starter:true,form:1.7,goals:2,assists:1,minutes:90,
  rating:8.6,motm:true,tackles:1,keyPasses:3,score:[3,0],win:true,draw:false,
  xg:{my:1.2,opp:1.0},subbed:false};
function renderM(m){ urun('renderFinal('+JSON.stringify(m)+')'); return els['match-lines'].innerHTML; }
{
  const h=renderM(M_LOW);
  ok('B1a form<0.5 → 「近乎消失」档文案（v14 pass 条款）',
    h.includes('近乎消失')&&h.includes('recon-form gone'));
  ok('B1b 球队进球−xG ≤−1 → 「机会没兑现」（球队口径，不是个人）',
    h.includes('机会没兑现')&&h.includes('本场机会 2.1 : 0.8')&&h.includes('全队打进 0 : 2'));
  ok('B1c 个人产量行只报事实（球/助/分钟，不伪造个人 xG）',
    h.includes('你个人 0 球 0 助 · 90 分钟')&&!h.includes('个人预期'));
}
{
  const h=renderM(M_HOT);
  ok('B1d form>1.5 → 「状态火热」+ 超水平兑现（dMy≥1）',
    h.includes('状态火热')&&h.includes('超水平兑现'));
}
{
  /* 对手浪费 / 对手高效 两条分支 */
  const h1=renderM(Object.assign({},M_LOW,{form:1.0,score:[1,1],draw:true,win:false,xg:{my:1.5,opp:2.6}}));
  ok('B1e 对手 xG 高但没进 → 「对手也没抓住机会」', h1.includes('对手也没抓住机会'));
  const h2=renderM(Object.assign({},M_LOW,{form:1.0,score:[1,2],xg:{my:1.4,opp:0.3}}));
  ok('B1f 对手 xG 低但全进 → 「输在效率，不在机会」（dOpp=1.7≥1，我方 −0.4 在 ±1 内）', h2.includes('输在效率，不在机会'));
  const h3=renderM(Object.assign({},M_LOW,{form:1.0,score:[2,1],win:true,xg:{my:1.8,opp:1.2}}));
  ok('B1g 差值都在 ±1 内 → 「比分与机会基本相称」', h3.includes('比分与机会基本相称'));
}
{
  /* 加时扣回：cupExtraTime 改 score 不改 xg（90 分钟口径） */
  const mET=Object.assign({},M_HOT,{score:[4,0],goals:3,extraTime:{goals:[1,0],myGoals:1}});
  const h=renderM(mET);
  ok('B2 加时扣回：全队打进 3 : 0（不是 4 : 0）+ 90 分钟口径标注',
    h.includes('全队打进 3 : 0')&&h.includes('90 分钟口径，不含加时')&&!h.includes('全队打进 4'));
}
{
  /* 渲染零 RNG：同 m 重复渲染逐字一致 + rnd 计数 */
  const h1=renderM(M_LOW);
  const h2=renderM(M_LOW);
  ok('B3a 同 m 重复渲染逐字一致（幂等）', h1===h2);
  const n=urun(`(function(){
    const old=rnd;let n=0;rnd=function(){n++;return old();};
    for(let i=0;i<20;i++){
      formBandOf(0.3+i*0.1);
      reconcileCardHtml(${JSON.stringify(M_LOW)});
      reconcileCardHtml(${JSON.stringify(M_HOT)});
      formStreakOf(G);renderFormStreak();
      logFormOf({form:0.7});logXgOf({xg:{my:1,opp:1}});
    }
    rnd=old;return n;
  })()`);
  ok('B3b 新 UI 函数 20 轮实调 rnd 消耗为 0（纯读）', n===0, String(n));
}
{
  /* 文案铁律：form 是当场状态不是能力（v14 fail 条款）。
     只查**渲染字符串**（模板字面量/引号串），不查注释 ——
     注释里写「禁止实力下降类措辞」是纪律说明，不是玩家可见文案。 */
  const seg=ui.slice(ui.indexOf('1205.15 B1 · 赛后'),ui.indexOf('function renderFinal'));
  const seg2=(()=>{const s=ui.indexOf('function renderFormStreak');return ui.slice(s,ui.indexOf('\n}',s));})();
  const strings=(seg+seg2).match(/`[^`]*`|'[^']*'|"[^"]*"/g)||[];
  const visible=strings.join('\n');
  ok('B4a 低迷/消失档文案带「是当场状态，不是能力」',
    (visible.match(/是当场状态，不是能力/g)||[]).length>=2);
  ok('B4b 渲染文案不出现「实力下降/能力下降/实力变差」类措辞',
    !/实力下降|能力下降|实力变差|能力变差|实力衰退/.test(visible));
  ok('B4c 对账卡不报 form 小数（只报档位，避免刷数值）',
    !/form\.toFixed|\.form\)\.toFixed|m\.form\.toFixed/.test(seg));
}

/* ---------- C. matchLog 字段兜底与上限 ---------- */
console.log('\n== C. matchLog 扩字段 ==');
ok('C1a logFormOf：合法保留 / 异常 null',
  urun('JSON.stringify([logFormOf({form:0.7}),logFormOf({form:1}),logFormOf({form:0}),logFormOf({form:NaN}),logFormOf({}),logFormOf(null)])')
  ==='[0.7,1,null,null,null,null]');
ok('C1b logXgOf：合法保留原始浮点 / 异常 null',
  urun('JSON.stringify([logXgOf({xg:{my:1.8,opp:0.7}}),logXgOf({xg:{my:0,opp:1}}),logXgOf({xg:{my:1,opp:-1}}),logXgOf({}),logXgOf(null)])')
  ==='[{"my":1.8,"opp":0.7},null,null,null,null]');
{
  /* 上限 38 行为锁：settleMatchWith 真调 40 场 */
  urun(`G.matchLog=[];`);
  urun(`(function(){
    for(let i=0;i<40;i++){
      const m={played:true,form:0.9,xg:{my:1.4,opp:1.1},score:[1,1],rating:6.5,
        goals:0,assists:0,minutes:90,subbed:false,motm:false,injured:false,impact:0};
      settleMatchWith(m,0,{opp:'T'+i,home:true},i+1);
    }
  })()`);
  const len=urun('G.matchLog.length');
  const first=urun('G.matchLog[0].round'), last=urun('G.matchLog[G.matchLog.length-1].round');
  ok('C2 上限 38：40 场写入后只留最近 38 场（round 3~40）',
    len===38&&first===3&&last===40, `len=${len} [${first},${last}]`);
  ok('C2b 留档字段齐全（form/xg 原始浮点）',
    urun('G.matchLog[0].form')===0.9&&urun('G.matchLog[0].xg.my')===1.4);
}
{
  /* 老档降级：matchLog 无 form/xg → 对账卡隐藏、状态条不显示 */
  const mOld=Object.assign({},M_LOW); delete mOld.form; delete mOld.xg;
  const h=renderM(mOld);
  ok('C3a 老档 m 无 form/xg → 对账卡整块隐藏（不编造）', !h.includes('recon-card'));
  urun(`G.matchLog=[{played:true},{played:true},{played:true}]; renderFormStreak();`);
  ok('C3b 老档 matchLog 无 form → 状态条隐藏', els['st-form'].style.display==='none');
  const mOnlyForm=Object.assign({},M_LOW); delete mOnlyForm.xg;
  ok('C3c 只有 form 没有 xg → 仍显示档位行（部分降级，不整块藏）',
    renderM(mOnlyForm).includes('近乎消失')&&!renderM(mOnlyForm).includes('recon-xg'));
}

/* ---------- D. 连续状态条 ---------- */
console.log('\n== D. 现状面板状态条 ==');
{
  urun(`G.matchLog=[{played:true,form:0.6},{played:true,form:0.4},{played:true,form:0.7}];`);
  ok('D1a 连续 3 场低迷 → streak=3', urun('formStreakOf(G)')===3);
  urun(`G.matchLog=[{played:true,form:0.6},{played:true,form:1.0},{played:true,form:0.7}];`);
  ok('D1b 中间一场正常 → 连续中断（只数尾部 1 场）', urun('formStreakOf(G)')===1);
  urun(`G.matchLog=[{played:true,form:0.6},{played:false,form:1},{played:true,form:0.7}];`);
  ok('D1c 伤缺场（played:false）→ 中断（不拿占位 form 说事）', urun('formStreakOf(G)')===1);
  urun(`G.matchLog=[{played:true,form:0.6},{played:true,form:0.4},{played:true,form:0.7}]; renderFormStreak();`);
  ok('D1d >=3 场 → 状态条显示 + 文案「连续 3 场状态低迷」',
    els['st-form'].style.display===''&&els['st-form-head'].textContent==='连续 3 场状态低迷');
  ok('D1e 状态条文案带「不是能力/不是你的能力」（rollback 哨兵）',
    els['st-form-note'].textContent.includes('不是你的能力'));
  urun(`G.matchLog=[{played:true,form:0.6},{played:true,form:1.2}]; renderFormStreak();`);
  ok('D1f 不足 3 场 → 隐藏', els['st-form'].style.display==='none');
  urun(`G.matchLog=[{played:true,form:0.3},{played:true,form:0.3},{played:true,form:0.3},{played:true,form:0.3},{played:true,form:0.3}]; renderFormStreak();`);
  ok('D1g >=5 场 → 长低迷文案（保证体能、等它回来）',
    els['st-form-note'].textContent.includes('保证体能'));
  /* 伤缺期隐藏 */
  urun(`G.playerInjury={weeks:2,total:3,name:'肌肉拉伤'}; renderFormStreak();`);
  ok('D1h 伤缺期 → 状态条隐藏（那段时间你根本不上场）',
    els['st-form'].style.display==='none');
  urun(`G.playerInjury=null;`);
}
ok('D2 状态条数据源是 matchLog（formStreakOf 段内不读 pForm）',
  (()=>{
    const s=ui.indexOf('function formStreakOf');
    const seg=ui.slice(s,ui.indexOf('\n}',s));
    return seg.includes('matchLog')&&!seg.includes('pForm');
  })());

/* ---------- E. stable 逐比特（引擎零改动证明） ---------- */
console.log('\n== E. 引擎零改动 / stable 逐比特 ==');
{
  /* E1a 引擎源码结构锁：simMatch 返回对象 / playerFormRoll / cupExtraTime
     的关键锚点逐字仍在（本批只允许 SAVE_VERSION 变化） */
  ok('E1a simMatch 返回 form/xg 锚点未动',
    /form,\s*\n\s*\/\* 1203 Phase C：本场双方期望进球/.test(eng)
    &&/xg:\{my:teamXG,opp:oppXG\}/.test(eng));
  ok('E1b playerFormRoll 常量与惯性未动',
    /const PLAYER_FORM_SD   = 0\.42;/.test(read('js/league.js'))
    &&/const PLAYER_FORM_CARRY= 0\.25;/.test(read('js/league.js')));
  ok('E1c cupExtraTime 不改 xg（对账扣回的前提）',
    (()=>{
      const cups=read('js/cups.js');
      const s=cups.indexOf('function cupExtraTime');
      const seg=cups.slice(s,cups.indexOf('\n}',s));
      return !/m\.xg=/.test(seg)&&/m\.score=\[startScore\[0\]\+myAdd/.test(seg);
    })());
  /* E1d 生涯循环指纹：改动后跑探针同源循环，读数与取证基线全等。
     基线（施工前实测写死，genius/20261203/stable/4季）：
       n=152 / ratio=0.98671 / persShare=0.15656 / lo=6.58% / hi=3.29%
     注意：单生涯读数 ≠ 6 生涯聚合（912 场 ratio 1.050）—— 小样本
     方差是正常现象（纪律 12），这里锁的是**同一种子同一循环的
     逐比特可复现性**，不是分布均值。引擎若被改动（form 抽样/
     xg 计算/成长曲线），这些读数必漂移。容差 1e-6 防浮点平台差。 */
  const C2=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,
    isFinite,isNaN,parseInt,parseFloat,Set,Map});
  const local2={};
  C2.localStorage={getItem:k=>local2[k]||null,setItem:(k,v)=>{local2[k]=String(v);},removeItem:k=>{delete local2[k];}};
  vm.runInContext('var mean=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:0;};',C2);
  vm.runInContext(FILES.map(f=>SRC[f]).join('\n'),C2);
  const fp=JSON.parse(vm.runInContext(`(function(){
    newGame('B1指纹','前锋','genius','tech','poacher','none',20261203,'stable');
    const plan=normalizeSimPlan({line:'avg',fit:'focus',half:'normal',stop:false});
    let n=0,sx=0,sp=0,lo=0,hi=0;
    for(let s=0;s<4&&!G.retired;s++){
      fixtures=genFixture(G); viewRound=0;
      let guard=0;
      while(viewRound<fixtures.length&&guard++<80){
        const shieldWk=shieldPending(G);
        let days=0;
        if(!weekTrained(G)){
          const line=simTrainLine(plan,viewRound);
          days=simTrainDays(plan,line);
          if(days>0) doTraining(line,'basic',days,[]);
          G.trainPlan={line,nature:'basic',days,picks:[]};
          G.trainLine=line; G.trainNature='basic'; G.trainDays=days;
          G.planRound=viewRound;
        }else days=G.trainDays||0;
        if(cupWeekPreview(G)) cupPlayWeek(null,G);
        if(shieldWk) continue;
        prepareMatchFitness();
        const fx=fixtures[viewRound]; if(!fx) break;
        const m=simMatchWithPlan(plan,fx.opp,fx.home);
        viewRound++;
        if(m&&m.played&&m.xg){
          n++; sx+=m.score[0]/m.xg.my; sp+=m.goals/m.xg.my;
          if(m.form<0.5)lo++; if(m.form>1.5)hi++;
        }
        applyWeekResult(m,days);
        updateValue(G);
        checkAchievements({match:m,season:true});
        if(G.pendingReport&&!G.pendingReport.seasonTail) G.pendingReport=null;
        takeRoleTalk(G);
      }
      const r=advanceSeason(); if(r.retired) break;
      if(G.offers.length&&G.offers[0].kind==='renew') acceptOffer(0);
      G.offers=[]; G.fitness=fitMax(G);
    }
    return JSON.stringify({n,ratio:sx/n,persShare:sp/n,lo:lo/n,hi:hi/n});
  })()`,C2));
  /* 基线容差：浮点累加顺序一致 → 应逐位相等；给 1e-9 容差防平台差异 */
  ok('E1d 生涯循环指纹与取证基线全等（genius/20261203/4季，引擎零改动）',
    fp.n===152&&Math.abs(fp.ratio-0.9867109819)<1e-6
    &&Math.abs(fp.persShare-0.1565619031)<1e-6
    &&Math.abs(fp.lo-0.0657894737)<1e-6&&Math.abs(fp.hi-0.0328947368)<1e-6,
    `n=${fp.n} ratio=${fp.ratio.toFixed(4)} pers=${fp.persShare.toFixed(4)} lo=${(fp.lo*100).toFixed(2)}% hi=${(fp.hi*100).toFixed(2)}%`);
}
ok('E2 新 UI 函数段零 RNG 调用（源码级：rnd/pick/ri/Math.random 不出现）',
  (()=>{
    const s=ui.indexOf('1205.15 B1 · 赛后');
    const e=ui.indexOf('function renderFinal');
    const seg=ui.slice(s,e);
    const s2=ui.indexOf('function renderFormStreak');
    const seg2=ui.slice(s2,ui.indexOf('\n}',s2));
    return !/\brnd\(|\bpick\(|\bri\(|Math\.random/.test(seg+seg2);
  })());

/* ---------- F. 版本号与清单纳入 ---------- */
console.log('\n== F. 版本号与全量清单 ==');
ok('F1 版本号 7 处一致且已 bump 到 2026120519100（1205.15 随版）',
  (html.match(/2026120519100/g)||[]).length===7&&!html.includes('2026120514100'),
  String((html.match(/2026120519100/g)||[]).length));
ok('F1b SAVE_VERSION 同步', /const SAVE_VERSION=2026120519100;/.test(eng));
ok('F2 p7-120515 已纳入全量清单（不许守卫游离在清单外）',
  /p7-120515\.js/.test(read('tools/_runall-12056.js')));

console.log(`\n== p7-120515 合计：${pass} PASS / ${fail} FAIL ==`);
process.exit(fail?1:0);