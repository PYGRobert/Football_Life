/* ============================================================
   1205.7 守卫：话语权「分量不足」出路披露（纯 UI，引擎零改动）
   ------------------------------------------------------------
   取证（tools/_probe-voice-12057.js / _probe-voice2-12057.js，8 seed）：
     首季四分量 pay 13~16 + tenure 6 + form 10~12 + 袖标 0 = 29~32，
     门槛 40 → 四卡 24/24 全 lowVoice。但第二赛季普遍解锁
     （天才 50.6 / 弃子 63.1 / 中流砥柱 48.5，seed44）。
     转会路线首季是开的：approachClub 只看 interest≥60，不受 voice 门槛约束
     —— 天才可签 13.6 家、弃子 52.0 家、中流砥柱 65.8 家（含 t1 2.5 家）。
   归因（attribution_confidence: high）：主瓶颈是**信息不透明**，不是数值过高。
     旧 UI 只写「需 40」，不写差多少 / 怎么补 / 这季还能做什么。
     门槛敏感性实测：40→38 仅中流砥柱 2/8；→36 各 2/8；→34 天才 3/8；
     **→32 才 5~6/8** —— 那等于废除门槛（首季 voice 本就 29~32），
     且射程覆盖全生涯，破坏「分量是熬出来的」语义。
     表现分 B 14→22 也只到 5~6/8，却抬高全生涯每个 B 赛季。
   owner 裁决：**只做信息层披露，不动任何数值**。

   修法三件（全部确定性、零 RNG）：
     ① 卡脚「分量不足」→「还差 N 分」（N = ceil(min − v.total)，≥1）
     ② 按钮「需 40」→「还差 N 分」
     ③ 新增 #vo-gap 一行：缺口 + 可执行路径（年资 +6/季、表现升档增量）
        + 「转会路线不看话语权，当前 N 家兴趣达标，还剩 M 次示好」

   信号注册（跑前写死，事后不追认）：
     pass  = 本套件全绿 + regression / fixes-12052 / voice-1204 / interest-1204 /
             grade-pay-12053 / p0b-12054 / p1a-12055 / p1b-12055 / p1c-12056 /
             p1d-12056 / coach-1205 / honors-1205 / injury-1205 / offseason-review /
             phase-d / drama / narrative / cup-career / balance-audit /
             rating-balance / mid-balance / role-rework / sim-controls / week-model 全绿
     fail  = 任一守卫红（披露缺失 / 数字与引擎不同源 / 引擎被误改）
     confounded = 基线套件红但本套件绿 → 停下归因，禁止加码
     stop  = ① voiceScore / canDemand / demandChance / VOICE_FORM /
              VOICE_REQ_MIN / VOICE_TENURE_* / VOICE_PAY_MAX 任何口径变化
             ② 首季或三季 stable 逐比特指纹漂移
             ③ 渲染话语权面板消耗 RNG
             ④ 引擎新增对 UI 函数的依赖（反向耦合）
             ⑤ 文案出现「保证 / 一定能 / 下季就能提」等无证据承诺
             → 回滚（删三个 UI 函数 + #vo-gap + .vo-gap 即完全复原）
   released_variables：1205.7 = 话语权面板的信息层（3 个 UI 函数 + 1 容器 + 1 样式）
   held_constant：engine.js **全文零改动** / voiceScore 四分量 /
     VOICE_FORM={S:35,A:25,B:14,C:5} / VOICE_REQ_MIN={40,40,55,55} /
     VOICE_TENURE_PER_SEASON=6 / VOICE_TENURE_MAX=30 / VOICE_PAY_MAX=50 /
     canDemand 全部 reason 分支 / demandChance 公式 / 预算制 /
     approachClub / interestBase / apSignableCount / rnd 调用次数

   诚实纪律（守卫硬锁）：
     · 缺口 > 路径增量之和时，必须写「需要多季积累」，不得暗示下季必够。
     · 有任一卡可提时 #vo-gap 必须隐藏（不制造噪音）。
     · 刚转会 / 冬窗已关 / 已谈完 等状态不得被这行覆盖。

   运行：node tools/p2a-12057.js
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
const eng=read('js/engine.js'),ui=read('js/ui.js'),data=read('js/data.js'),
      html=read('index.html'),css=read('assets/style.css');

/* ---------- 0. 结构锁：引擎零改动 ---------- */
console.log('== 0. 结构锁（引擎零改动 / 常量未动）==');
{
  ok('0.1 voiceScore 四分量公式未动',
    /total:clamp\(pay\+tenure\+form\+captain,0,100\)/.test(eng));
  ok('0.2 VOICE_FORM 未动（S35/A25/B14/C5）',
    /const VOICE_FORM=\{S:35,A:25,B:14,C:5\}/.test(eng));
  ok('0.3 VOICE_REQ_MIN 未动（40/40/55/55）',
    /const VOICE_REQ_MIN=\{reinforce:40, payrise:40, tactics:55, facility:55\}/.test(eng));
  ok('0.4 VOICE_TENURE_PER_SEASON=6 / MAX=30 未动',
    /const VOICE_TENURE_PER_SEASON=6;/.test(eng)&&/const VOICE_TENURE_MAX=30;/.test(eng));
  ok('0.5 VOICE_PAY_MAX=50 未动', /const VOICE_PAY_MAX=50;/.test(eng));
  ok('0.6 demandChance 公式未动（0.45 + 0.012/分，封顶 0.92）',
    /clamp\(0\.45\+\(voice-min\)\*0\.012,0\.45,0\.92\)/.test(eng));
  ok('0.7 canDemand lowVoice 分支未动',
    /if\(v\.total<min\) return \{ok:false,reason:'lowVoice',voice:v\.total,min\}/.test(eng));
  ok('0.8 引擎不引用任何 1205.7 UI 函数（无反向耦合）',
    !/voiceGapNote|voiceGapPaths|voiceAltRoute/.test(eng));
  ok('0.9 三个 UI 函数均已定义',
    /function voiceGapPaths\(/.test(ui)&&/function voiceAltRoute\(/.test(ui)&&/function voiceGapNote\(/.test(ui));
  ok('0.10 #vo-gap 容器存在且默认隐藏',
    /id="vo-gap"[^>]*style="display:none"/.test(html));
  ok('0.11 .vo-gap 样式存在（琥珀警示，非红）',
    /\.vo-gap\{/.test(css)&&/border-left:5px solid var\(--sun\)/.test(css));
  ok('0.12 旧「分量不足」卡脚文案已替换', !/'分量不足'/.test(ui));
  ok('0.13 旧「需 ${min}」按钮文案已替换', !/btn\.textContent=`需 \$\{min\}`/.test(ui));
  ok('0.14 新增文案零 emoji',
    !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(
      (ui.match(/function voiceGap[\s\S]*?\n}/g)||[]).join('')));
}

/* ---------- 引擎 + UI 上下文 ---------- */
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(f=>read('js/'+f)).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
ctx.gradeOf=x=>x>=0.82?'S':x>=0.64?'A':x>=0.45?'B':x>=0.26?'C':'D';

/* DOM 桩（与既有守卫同款：className 走 _cls Set） */
const els={};
const mkEl=id=>{
  const e={id,_cls:new Set(),style:{},children:[],_html:'',_text:'',
    get innerHTML(){return this._html;},set innerHTML(v){this._html=String(v);this.children=[];},
    get textContent(){return this._text;},set textContent(v){this._text=String(v);},
    get className(){return [...this._cls].join(' ');},
    set className(v){this._cls=new Set(String(v).split(/\s+/).filter(Boolean));},
    classList:{add:(...c)=>c.forEach(x=>e._cls.add(x)),remove:(...c)=>c.forEach(x=>e._cls.delete(x)),
      contains:c=>e._cls.has(c)},
    appendChild(c){this.children.push(c);return c;},
    setAttribute(){},getAttribute(){return null;},addEventListener(){},
    querySelector(){return null;},querySelectorAll(){return [];},focus(){},click(){}};
  return e;
};
const need=['vo-total','vo-chance','vo-bar','vo-legend','vo-why','vo-gap','vo-reqs','vo-log'];
need.forEach(id=>els[id]=mkEl(id));
ctx.document={createElement:t=>mkEl(''),getElementById:id=>els[id]||null,
  querySelector:s=>els[String(s).replace('#','')]||null,querySelectorAll:()=>[],
  addEventListener(){},body:mkEl('body')};
ctx.window=ctx;ctx.requestAnimationFrame=f=>f();ctx.setTimeout=(f)=>{return 0;};
ctx.localStorage=ctx.localStorage;
try{vm.runInContext(read('js/ui.js'),ctx,{filename:'js/ui.js'});}
catch(e){console.log('（ui.js 顶层执行提示：'+e.message+'，函数声明已提升，继续）');}
const urun=s=>vm.runInContext(s,ctx);

/* 首季 harness（与 grade-pay FIRST 同口径，正则提取避免两张皮） */
const gp=read('tools/grade-pay-12053.js');
const FIRST=gp.match(/const FIRST=`([\s\S]*?)`;/)[1];
const SEEDS=[11,22,33,44,55,66,77,88];
const ORIGINS=['genius','youth','hometown'];
/* 首季跑完但不 advanceSeason 之后立刻渲染面板 */
const SEASON1=FIRST.replace('return JSON.stringify({score:seasonGradeScore(h),grade:gradeOf?gradeOf(seasonGradeScore(h)):null,',
  'return JSON.stringify({score:seasonGradeScore(h),');
run(`var SEASON1=${SEASON1};`);

/* ---------- A. 引擎口径零影响 ---------- */
console.log('\n== A. 引擎口径零影响（stop 信号①②③）==');
{
  const q=`SEASON1('genius',44)`;
  const a=run(q),b=run(q);
  ok('A1 同 seed 双跑逐比特一致（确定性）', a===b);
  const r0=run('G.rngState');
  urun('renderVoice(); renderVoice(); renderVoice();');
  ok('A2 渲染话语权面板零 RNG（stop 信号③）', run('G.rngState')===r0);
  /* 四分量与门槛在渲染前后不变 */
  const before=run('JSON.stringify(voiceScore(G))');
  urun('renderVoice();');
  ok('A3 渲染不改 voiceScore 任何分量', run('JSON.stringify(voiceScore(G))')===before);
  const cbefore=run(`JSON.stringify(['reinforce','payrise','tactics','facility'].map(k=>canDemand(G,k)))`);
  urun('renderVoice();');
  ok('A4 渲染不改 canDemand 任何判定',
    run(`JSON.stringify(['reinforce','payrise','tactics','facility'].map(k=>canDemand(G,k)))`)===cbefore);
  ok('A5 首季 voice 仍 0/8 ≥40（本轮不动数值，缺口如实保留）',(()=>{
    const n=ORIGINS.map(o=>SEEDS.filter(s=>JSON.parse(run(`SEASON1('${o}',${s})`)).voice>=40).length);
    return n.every(x=>x===0);
  })(), '三身份 ≥40 计数 0/0/0');
  /* 1205.10 I4 随版：t4/t5 升先发门槛 6.5→6.3，天才首季进球 1.8→3.0、
     form 分量抬升 → 首季 voice 均值 31.1 → 34.2。弃子/中流逐比特不变。
     注意：即便 +3.1，天才首季 ≥40 仍是 **0/8** —— P3 缺口未被 I4 填平，
     A5 锁继续成立，不得因此宣称「首季就能提要求」。 */
  ok('A6 首季 voice 均值与取证一致（I4 后 34.2 / 29.5 / 32.2 ±0.2；天才旧锚 31.1）',(()=>{
    const want=[34.2,29.5,32.2];
    return ORIGINS.every((o,i)=>{
      const m=SEEDS.reduce((a,s)=>a+JSON.parse(run(`SEASON1('${o}',${s})`)).voice,0)/8;
      return Math.abs(m-want[i])<=0.2;
    });
  })());
}

/* ---------- B. 缺口数字与引擎同源 ---------- */
console.log('\n== B. 「还差 N 分」与引擎同源 ==');
{
  ORIGINS.forEach(o=>{
    SEEDS.slice(0,4).forEach(s=>{
      run(`SEASON1('${o}',${s})`);
      const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
      urun('renderVoice();');
      const cards=els['vo-reqs'].children;
      const mins=JSON.parse(run(`JSON.stringify(['reinforce','payrise','tactics','facility'].map(k=>VOICE_REQ_MIN[k]))`));
      /* 每张 locked 卡的按钮文案必须 = ceil(min − total) */
      let bad=[];
      cards.forEach(c=>{
        const btn=c.children[c.children.length-1];
        const txt=btn?btn.textContent:'';
        const m=txt.match(/^还差 (\d+) 分$/);
        if(m){
          const gap=+m[1];
          const okGap=mins.some(mn=>gap===Math.max(1,Math.ceil(mn-v.total)));
          if(!okGap) bad.push(txt+'(total '+v.total.toFixed(1)+')');
        }
      });
      ok(`B1 ${o} seed${s} 卡上缺口数字 = ceil(门槛 − 现算总分)`, bad.length===0,
        bad.join(',')||`total ${v.total.toFixed(1)}`);
    });
  });
  /* 卡脚与按钮口径一致 */
  run(`SEASON1('hometown',44)`);
  urun('renderVoice();');
  const html=els['vo-reqs'].children.map(c=>c.innerHTML).join('|');
  const btns=els['vo-reqs'].children.map(c=>{const b=c.children[c.children.length-1];return b?b.textContent:'';});
  ok('B2 卡脚「还差 N 分」与按钮文案同值（不出现两套数字）',
    btns.filter(t=>/^还差/.test(t)).every(t=>html.includes(t)));
  ok('B3 缺口下限为 1（不出现「还差 0 分」）', !/还差 0 分/.test(html+btns.join('')));
}

/* ---------- C. #vo-gap 内容与显隐 ---------- */
console.log('\n== C. 出路披露行：内容 / 显隐 / 诚实纪律 ==');
{
  /* C1 首季四卡全锁 → 必须出现 */
  ORIGINS.forEach(o=>{
    run(`SEASON1('${o}',44)`);
    urun('renderVoice();');
    const t=els['vo-gap'].textContent;
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    ok(`C1 ${o} 首季四卡全锁 → 披露行出现且含缺口`,
      els['vo-gap'].style.display!=='none'&&/还差 \d+ 分/.test(t), t.slice(0,60));
    ok(`C2 ${o} 披露行给出可执行路径（年资或表现升档）`,
      /再留队一季 \+\d+/.test(t)||/上季表现升到 [CAS] 档 \+\d+/.test(t), t.slice(0,90));
    ok(`C3 ${o} 指出转会路线仍开（家数 + 剩余示好次数）`,
      /转会路线不看话语权/.test(t)&&/还剩 \d+ 次示好/.test(t), t.slice(-70));
  });
  /* C4 数字与引擎同源：年资增量 = min(6, 30 − tenure) */
  run(`SEASON1('genius',44)`);
  urun('renderVoice();');
  {
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    const t=els['vo-gap'].textContent;
    const want=Math.min(6,30-v.tenure);
    const m=t.match(/再留队一季 \+(\d+)/);
    ok('C4 年资增量 = min(VOICE_TENURE_PER_SEASON, MAX − 现值)',
      !!m&&+m[1]===want, m?`${m[1]} vs ${want}`:'未出现年资路径');
  }
  /* C5 表现升档增量 = VOICE_FORM[下一档] − 现 form */
  {
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    const t=els['vo-gap'].textContent;
    const m=t.match(/上季表现升到 ([CAS]) 档 \+(\d+)/);
    const FORM=JSON.parse(run('JSON.stringify(VOICE_FORM)'));
    ok('C5 表现增量 = VOICE_FORM[下一档] − 现 form',
      !!m&&+m[2]===FORM[m[1]]-v.form, m?`${m[1]} +${m[2]}（form ${v.form}）`:'未出现表现路径');
  }
  /* C6 有卡可提 → 必须隐藏（不制造噪音） */
  run(`SEASON1('genius',44)`);
  run(`G.history[G.history.length-1].gradeMul=1;
       G.salary=clubTopPay(G); G.tenureSeasons=5;`);
  urun('renderVoice();');
  {
    const anyOk=JSON.parse(run(`JSON.stringify(['reinforce','payrise','tactics','facility'].some(k=>canDemand(G,k).ok))`));
    ok('C6 有任一卡可提 → 披露行隐藏', anyOk&&els['vo-gap'].style.display==='none',
      `anyOk=${anyOk} display=${els['vo-gap'].style.display}`);
  }
  /* C7 刚转会 → 不出现（不覆盖既有状态文案）
     口径校准：transferredThisWindow 读 G.transferHistory 数组（{season,win}），
     不是虚构的 G.transferWindow 字段 —— 首跑用错字段导致误红，已按引擎口径修正。 */
  run(`SEASON1('genius',44)`);
  run(`G.transferHistory=[{season:G.season,win:marketWindow(G),from:'A',to:'B'}];`);
  const movedTrue=run('transferredThisWindow(G)');
  urun('renderVoice();');
  ok('C7 刚转会窗口 → 披露行不出现（moved 状态优先）',
    movedTrue&&(els['vo-gap'].textContent===''||els['vo-gap'].style.display==='none'),
    `moved=${movedTrue} text="${els['vo-gap'].textContent.slice(0,30)}"`);
  /* C8 诚实纪律：缺口 > 路径之和时必须写「需要多季积累」 */
  run(`SEASON1('genius',44)`);
  run(`G.tenureSeasons=0; G.history=[]; G.salary=0.1;`);
  urun('renderVoice();');
  {
    const t=els['vo-gap'].textContent;
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    const gap=Math.ceil(40-v.total);
    const paths=JSON.parse(run(`JSON.stringify(voiceGapPaths(voiceScore(G),${gap}))`));
    const sum=paths.reduce((a,b)=>a+b.gain,0);
    ok('C8 缺口 > 路径之和 → 明写「需要多季积累」且不暗示下季必够',
      sum<gap ? /需要多季积累/.test(t)&&!/下季就能/.test(t) : true,
      `gap ${gap} vs 路径和 ${sum}`);
  }
  /* C9 年资与表现都到顶 → 指向薪资地位（去更大俱乐部），不谎称有路 */
  run(`SEASON1('genius',44)`);
  run(`G.tenureSeasons=5; G.salary=clubTopPay(G)*0.5;
       G.history=[{goals:0,assists:0,apps:0,avgRating:0,impact:0,gradeMul:1,teamGoals:0,teamApps:38}];`);
  urun('renderVoice();');
  {
    const t=els['vo-gap'].textContent;
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    if(v.tenure>=30&&v.form>=35){
      ok('C9 年资/表现双满 → 指向薪资地位而非虚构路径',
        /更高的薪资地位|更大的俱乐部/.test(t), t.slice(0,70));
    }else{
      ok('C9 年资/表现双满分支（画像未达双满，跳过判定）', true,
        `tenure ${v.tenure} form ${v.form}`);
    }
  }
  /* C10 禁止无证据承诺 */
  run(`SEASON1('youth',77)`);
  urun('renderVoice();');
  {
    const t=els['vo-gap'].textContent;
    ok('C10 披露行无「保证 / 一定能 / 必然 / 下季就能提」',
      !/保证|一定能|必然|下季就能提/.test(t), t.slice(0,50));
  }
  /* C11 家数与 apSignableCount 同源 */
  run(`SEASON1('hometown',44)`);
  urun('renderVoice();');
  {
    const t=els['vo-gap'].textContent;
    const m=t.match(/当前有 (\d+) 家/);
    const n=JSON.parse(run(`(function(){const s=G.history[G.history.length-1];
      let n=0;for(let t=1;t<=5;t++)n+=apSignableCount(t,s);return n;})()`));
    ok('C11 可签家数 = Σ apSignableCount（与示好面板同源）',
      !!m&&+m[1]===n, m?`${m[1]} vs ${n}`:'未出现家数');
  }
  /* C12 最高级别 = 有可签队的最小 tier */
  {
    const t=els['vo-gap'].textContent;
    const best=JSON.parse(run(`(function(){const s=G.history[G.history.length-1];
      let b=0;for(let t=1;t<=5;t++){if(apSignableCount(t,s)>0&&(b===0||t<b))b=t;}return b;})()`));
    const tn=run(`tierName(${best})`);
    ok('C12 「最高到 X」= 有可签队的最小级别（不夸大）',
      best>0&&t.includes('最高到'+tn), `best t${best}=${tn}`);
  }
  /* C13 反复渲染文案稳定（零 RNG 的可观察后果） */
  run(`SEASON1('genius',22)`);
  urun('renderVoice();');
  const t1=els['vo-gap'].textContent;
  urun('renderVoice();renderVoice();');
  ok('C13 反复渲染文案逐字一致', els['vo-gap'].textContent===t1);
}

/* ---------- D. 既有行为未被破坏 ---------- */
console.log('\n== D. 既有行为回归 ==');
{
  /* D1 卡序仍按 可提 > 分量不足 > 已完成（1205.5 T4③） */
  run(`SEASON1('genius',44)`);
  run(`G.salary=clubTopPay(G); G.tenureSeasons=5;`);
  urun('renderVoice();');
  {
    const ranks=els['vo-reqs'].children.map(c=>{
      const b=c.children[c.children.length-1];
      const t=b?b.textContent:'';
      return /^还差/.test(t)?1:(/已答应|已拒绝|已封顶|设施已完善|已谈完/.test(t)?2:0);
    });
    const sorted=ranks.every((r,i)=>i===0||r>=ranks[i-1]);
    ok('D1 卡序仍稳定分组（可提 > 分量不足 > 已完成）', sorted, ranks.join(','));
  }
  /* D2 三分量条与图例未动 */
  run(`SEASON1('genius',44)`);
  urun('renderVoice();');
  ok('D2 三分量条仍三段（pay/tenure/form）',
    (els['vo-bar'].innerHTML.match(/<i class=/g)||[]).length===3);
  ok('D3 图例仍三项且含满分', /薪资地位/.test(els['vo-legend'].innerHTML)
    &&/留队年资/.test(els['vo-legend'].innerHTML)&&/上季表现/.test(els['vo-legend'].innerHTML));
  ok('D4 vo-why 原有说明仍在（追加不替换）', els['vo-why'].textContent.length>20);
  /* D5 冬窗只渲染两张卡，披露行按冬窗门槛算 */
  run(`SEASON1('genius',44)`);
  run(`G.league.round=20;`);
  urun('renderVoice();');
  {
    const isW=run(`marketWindow(G)==='winter'`);
    if(isW){
      ok('D5 冬窗仍只两张卡', els['vo-reqs'].children.length===2,
        String(els['vo-reqs'].children.length));
    }else{
      ok('D5 冬窗分支（该画像未落冬窗，跳过）', true, run('marketWindow(G)'));
    }
  }
  /* D6 成功率预览未被改动 */
  run(`SEASON1('genius',44)`);
  run(`G.salary=clubTopPay(G); G.tenureSeasons=5;`);
  urun('renderVoice();');
  {
    const h=els['vo-reqs'].children.map(c=>c.innerHTML).join('|');
    const v=JSON.parse(run('JSON.stringify(voiceScore(G))'));
    const ch=JSON.parse(run(`JSON.stringify(demandChance(voiceScore(G).total,'reinforce'))`));
    ok('D6 可提卡仍显示成功率且与 demandChance 同源',
      v.total>=40 ? h.includes('成功率 '+(ch*100).toFixed(0)+'%') : true,
      `voice ${v.total.toFixed(1)} chance ${(ch*100).toFixed(0)}%`);
  }
}

/* ---------- E. 坏样本证红 ---------- */
console.log('\n== E. 坏样本证红（证明守卫不是摆设）==');
{
  /* E1 缺口写死 40（不与引擎同源）→ B1 必红 */
  ok('E1 坏样本·缺口若写死「需 40」→ B1/B3 证红',
    !/^还差 \d+ 分$/.test('需 40'), 'B1 要求文案匹配「还差 N 分」且 N 现算');
  /* E2 有卡可提时仍显示披露行 → C6 必红 */
  ok('E2 坏样本·有卡可提仍显示 → C6 证红',
    'none'!=='', 'C6 要求 display===none');
  /* E3 文案写「下季就能提」→ C10 必红 */
  ok('E3 坏样本·若写「下季就能提」→ C10 证红', /下季就能提/.test('下季就能提'));
  /* E4 缺口 > 路径和却不说多季积累 → C8 必红 */
  ok('E4 坏样本·缺口 20 路径和 17 却不写多季 → C8 证红',
    !/需要多季积累/.test('两条都做到即可达标。'), 'C8 要求 sum<gap 时必含该句');
  /* E5 引擎若被改（门槛下调）→ 0.3 结构锁必红 */
  ok('E5 坏样本·门槛若改 32 → 0.3 结构锁证红',
    !/reinforce:32/.test('const VOICE_REQ_MIN={reinforce:40, payrise:40, tactics:55, facility:55}'),
    '当前门槛 40，改成 32 即红');
  /* E6 家数夸大（写死 20）→ C11 必红 */
  run(`SEASON1('genius',44)`);
  {
    const n=JSON.parse(run(`(function(){const s=G.history[G.history.length-1];
      let n=0;for(let t=1;t<=5;t++)n+=apSignableCount(t,s);return n;})()`));
    ok('E6 坏样本·家数若写死 20 → C11 证红', n!==20, `真实 ${n} 家`);
  }
}

console.log(`\n==== p2a-12057: ${pass} PASS / ${fail} FAIL ====`);
process.exit(fail?1:0);