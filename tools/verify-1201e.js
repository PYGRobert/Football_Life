/* ============================================================
   v1201.5 验收：闪光语义 + 成长来源文案
   ------------------------------------------------------------
   这一版改了两个「看起来只是配色」的问题，但本质都是语义问题：

   ① 队友进球闪绿光 → 和自己助攻撞车
      绿光在本作里早已被 .flash-assist 占用（助攻）。
      队友进球再闪绿，等于把「分不清」从一个位置搬到另一个位置。
      修法：闪光只分好坏（我方得分金 / 对手得分红），
            主次靠节奏与强度区分（自己 1 次重闪、队友 2 次浅脉冲）。

   ② 成长来源头部写「本月 +N 级」
      等级口径在比赛里几乎永远涨不出整级，于是常态是「+0 级」，
      而下面的百分比条却在动 —— 自相矛盾。
      修法：改报「N 项提升 / 积累中」，与「属性成长」列表同源。

   本脚本同时验证「旧 bug 确实存在」和「新实现确实修好」，
   避免出现「改了个地方，但那个地方本来就不会触发」的假修。
   ============================================================ */
'use strict';
const fs=require('fs');
const path=require('path');
const vm=require('vm');

const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

const css=read('assets/style.css');
const ui=read('js/ui.js');
const engine=read('js/engine.js');
const html=read('index.html');

let pass=0, fail=0;
const log=[];
function check(name, cond, extra){
  if(cond){ pass++; log.push(`  ✓ ${name}`); }
  else{ fail++; log.push(`  ✗ ${name}${extra?'  →  '+extra:''}`); }
}
function section(t){ log.push(`\n【${t}】`); }

/* 断言必须在「代码」上做，不能在「注释」上做 ——
   注释里为说明改动会引用旧类名/旧文案，直接匹配源串会误判成没改。 */
function stripComments(s){
  return s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"])\/\/[^\n]*/g,'$1');
}

/* 精确截取某个 CSS 规则块（含 @keyframes） */
function ruleOf(src, sel){
  const i=src.indexOf(sel+'{');
  if(i<0) return '';
  let d=0, j=i+sel.length;
  for(; j<src.length; j++){
    if(src[j]==='{') d++;
    else if(src[j]==='}'){ d--; if(d===0){ j++; break; } }
  }
  return src.slice(i,j);
}
/* 取某个函数体（到下一个顶格 function 或文件尾） */
function funcBody(src, name){
  const i=src.indexOf('function '+name+'(');
  if(i<0) return '';
  const rest=src.slice(i+1);
  const m=rest.match(/\nfunction /);
  return m? src.slice(i, i+1+m.index) : src.slice(i);
}

/* ============================================================
   一、配色表：一色一事件，且全部无闪光
   ------------------------------------------------------------
   v1201.6 定稿（玩家指定）：
     自己进球 金 / 自己助攻 绿 / 队友进球 青 / 对手进球 红 / 关键失败 紫
   并且「去掉闪光」—— 结果框不再有任何 drop-shadow 动画。
   所以底色成了唯一信息通道，必须严格一色一事件、色值互斥。
   ============================================================ */
section('配色表（一色一事件）');

const OUT={
  goal:      'gold',     // .km-outcome.goal       --sun
  assist:    'lime',     // .km-outcome.assist     --lime
  teammate:  'cyan',     // .km-outcome.bg-scored  --cyan
  conceded:  'red',      // .km-outcome.bg-conceded --comic-red
  bad:       'grape',    // .km-outcome.bad        --grape
};
const cssVar={
  gold:'--sun', lime:'--lime', cyan:'--cyan', red:'--comic-red', grape:'--grape',
};
function bgOf(sel){
  const b=ruleOf(css,sel);
  const m=b.match(/background:\s*var\((\-\-[a-z-]+)\)/);
  return m? m[1] : (b.match(/background:\s*([^;}]+)/)||[])[1]||'';
}
const gotGoal=bgOf('.km-outcome.goal');
const gotAssist=bgOf('.km-outcome.assist');
const gotTeammate=bgOf('.km-outcome.bg-scored');
const gotConceded=bgOf('.km-outcome.bg-conceded');
const gotBad=bgOf('.km-outcome.bad');

/* 允许基础色与其加深变体（红用 -d 才够对比度） */
check('自己进球 = 金（--sun）', gotGoal==='--sun', gotGoal);
check('自己助攻 = 绿（--lime）', gotAssist==='--lime', gotAssist);
check('队友进球 = 青（--cyan）', gotTeammate==='--cyan', gotTeammate);
check('对手进球 = 红（--comic-red / -d）',
  gotConceded==='--comic-red'||gotConceded==='--comic-red-d', gotConceded);
/* v1201.8：从橙改紫。橙与金只差 ΔE 28.3，「我进球」和「我失误」
   是最需要对立的两个结果，留在暖黄区里天生分不清。 */
check('关键失败 = 紫（--grape）', gotBad==='--grape', gotBad);

/* 五件事必须拿到五个不同的底色变量 —— 这是「一色一事件」的硬约束 */
const allBg=[gotGoal,gotAssist,gotTeammate,gotConceded,gotBad];
check('五个事件底色互不相同', new Set(allBg).size===5, allBg.join(' / '));

/* v1201.19：游戏没有门将角色，引擎不再产出 save 事件，
   `.km-outcome.save` 这一档（原来的极浅青）随之删除。
   青于是整块归「队友进球」一个使用者 —— 这里改成正向断言。 */
const saveUsed=/\.km-outcome\.save\s*\{/.test(css);
check('扑救档已删除（无门将角色，不再有 save 结果框）', !saveUsed);
check('饱和青只被队友进球使用', allBg.filter(x=>x==='--cyan').length===1);

/* 红色同理：关键失败让出红之后，红只剩对手进球一个使用者 */
check('红只被对手进球使用', allBg.filter(x=>x==='--comic-red-d'||x==='--comic-red').length===1);

/* ---- 可读性：底色 + 字色必须过 WCAG AA（正文 15px 需 ≥ 4.5:1） ----
   配色一旦只靠底色传递信息，字读不清就等于信息丢失。
   这里把实际色值算一遍对比度，避免「看起来还行」但实测不达标。 */
function lum(hex){
  const h=hex.replace('#','');
  const rgb=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255)
    .map(c=>c<=0.03928? c/12.92 : Math.pow((c+0.055)/1.055,2.4));
  return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
}
function contrast(a,b){
  const l1=lum(a), l2=lum(b);
  return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
}
const PAIRS=[
  ['自己进球', '#ffd23f', '#1b1b2f'],
  ['自己助攻', '#a3e635', '#1b1b2f'],
  ['队友进球', '#00c2d1', '#1b1b2f'],
  ['对手进球', '#d63447', '#ffffff'],
  ['关键失败', '#f07300', '#1b1b2f'],
  ['扑救',     '#dff6fb', '#006c79'],
  ['关键防守', '#e8f5ee', '#0a5c30'],
  ['射失',     '#fdf6e3', '#4a5060'],
];
PAIRS.forEach(([n,bg,fg])=>{
  const r=contrast(bg,fg);
  check(n+' 框对比度 ≥ 4.5:1（实际 '+r.toFixed(2)+'）', r>=4.5);
});

/* ---- 五个事件底色两两色距 ≥ 25（ΔE CIE76） ----
   低于这个数人眼在手机屏上就要靠亮度猜，认错颜色 = 认错事件。 */
function lab(hex){
  const h=hex.replace('#','');
  let [r,g,b]=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255);
  [r,g,b]=[r,g,b].map(c=>c>0.04045?Math.pow((c+0.055)/1.055,2.4):c/12.92);
  let x=(r*0.4124+g*0.3576+b*0.1805)/0.95047;
  let y=(r*0.2126+g*0.7152+b*0.0722);
  let z=(r*0.0193+g*0.1192+b*0.9505)/1.08883;
  const f=t=>t>0.008856?Math.cbrt(t):(7.787*t+16/116);
  [x,y,z]=[f(x),f(y),f(z)];
  return [116*y-16, 500*(x-y), 200*(y-z)];
}
function dE(a,b){
  const A=lab(a), B=lab(b);
  return Math.hypot(A[0]-B[0],A[1]-B[1],A[2]-B[2]);
}
const EVC=[['金','#ffd23f'],['绿','#a3e635'],['青','#00c2d1'],['红','#d63447'],['紫','#7c3aed']];
let minDE=Infinity, minPair='';
for(let i=0;i<EVC.length;i++) for(let j=i+1;j<EVC.length;j++){
  const d=dE(EVC[i][1],EVC[j][1]);
  if(d<minDE){ minDE=d; minPair=EVC[i][0]+'↔'+EVC[j][0]; }
}
check('五个事件底色最小色距 ≥ 25（实际 '+minDE.toFixed(1)+'，'+minPair+'）', minDE>=25);

/* ---- 闪光必须全部消失 ---- */
section('去掉闪光');

const flashSelectors=['.flash-goal','.flash-assist','.flash-save','.flash-conceded','.flash-teammate'];
flashSelectors.forEach(sel=>{
  check('CSS 已无 '+sel, !new RegExp(sel.replace('.','\\.')+'\\{').test(css));
});
const kfNames=['goalGlow','assistGlow','saveGlow','concededGlow','teammateGlow'];
kfNames.forEach(n=>{
  check('关键帧 @keyframes '+n+' 已删', !new RegExp('@keyframes\\s+'+n+'\\b').test(css));
});
/* 只允许「注释里提到」，不允许真的挂类名 */
const uiCode=stripComments(ui);
check('UI 不再挂任何 flash 类名', !/classList\.add\(\s*'flash/.test(uiCode));
check('UI 不再拼 flash- 前缀', !/['"`]flash-'/.test(uiCode) && !/'flash-'\+/.test(uiCode));

/* ============================================================
   二、UI 触发：类名对应关系必须与配色表一致
   ============================================================ */
section('UI 触发路径');

const bgBranch=(function(){
  const i=ui.indexOf("} else if(b.type==='bg'){");
  const j=ui.indexOf("} else if(b.type==='key'){");
  return (i>=0&&j>i)? ui.slice(i,j) : '';
})();
check('找到 bg 分支', !!bgBranch, bgBranch?'':'未找到');

/* bg 分支：队友进球 → bg-scored（青）/ 对手进球 → bg-conceded（红）*/
check('bg 分支队友进球用 bg-scored（青）',
  /b\.side===1\?'bg-conceded':'bg-scored'/.test(bgBranch));
check('bg 分支射失用 bg-missed（中性）',
  /:'bg-missed'/.test(bgBranch));
check('bg 分支不再挂闪光类', !/flash-/.test(stripComments(bgBranch)));

const keyBranch=(function(){
  const i=ui.indexOf("} else if(b.type==='key'){");
  return i>=0? ui.slice(i, i+4600) : '';
})();
/* key 分支：highlight → 类名映射必须覆盖 bad（紫）与 conceded（失球红） */
check('key 分支把 bad 映射到 bad 类',
  /highlight==='bad'\?'bad'/.test(keyBranch));
check('key 分支把 conceded 映射到失球红框',
  /highlight==='conceded'\?'bg-conceded'/.test(keyBranch));
check('key 分支不再有 save 映射（门将角色已移除）',
  !/highlight==='save'/.test(keyBranch));
check('key 分支 bad 有「失误」徽标',
  /highlight==='bad'\?'失误'/.test(keyBranch));
check('key 分支不再挂闪光类', !/flash-/.test(stripComments(keyBranch)));

/* ============================================================
   三、成长来源：头部文案不能与进度条矛盾
   ============================================================ */
section('成长来源文案');

const srcBlock=(function(){
  const i=ui.indexOf("const srcBox=$('#rp-src')");
  return i>=0? ui.slice(i, i+1400) : '';
})();
check('找到成长来源渲染块', !!srcBlock);

/* 断言要在「代码」上做，不能在「注释」上做 ——
   注释里为说明问题会引用旧文案（本月 +0 级），直接匹配会误判成没改。
   stripComments 已提到文件顶部（第一章就要用）。 */
const srcCode=stripComments(srcBlock);

check('头部不再写「本月 +N 级」', !/本月\s*\+/.test(srcCode),
  '仍残留等级口径文案');
check('头部不再引用 lvTotal', !/lvTotal/.test(srcCode),
  'lvTotal 是等级口径，会显示 +0 级');
check('头部改用 up（属性项数）', /rep\.up/.test(srcCode));
check('up 为 0 时有兜底文案', /积累中/.test(srcCode));

/* 不写属性值 / 经验值 */
check('段内不渲染经验数字', !/xpTrain|xpMatch/.test(srcCode),
  '仍引用经验数值');
const segTextLines=srcCode.match(/querySelector\('(span|b)'\)\.textContent=[^;]+;/g)||[];
const hasNumeric=segTextLines.some(l=>/xp|rep\.(train|match)\b/.test(l) && !/Pct/.test(l));
check('段内文本只有标签与百分比', !hasNumeric, segTextLines.join(' | '));

/* up 的定义必须与「属性成长」列表同源 */
check('engine 里 up = 涨幅 > 0 的属性项数',
  /up:growth\.filter\(g=>g\.d>0\)\.length/.test(engine));
check('UI 的属性列表也用同一判据',
  /rep\.growth\.filter\(g=>g\.d>0\)/.test(ui));

/* ============================================================
   四、HTML 占位符
   ============================================================ */
section('HTML 结构');

check('#rp-src-total 占位存在', /id="rp-src-total"/.test(html));
check('占位默认值是中性符号（不是数字）', /id="rp-src-total">[—\-–]</.test(html));
check('训练/比赛两段都在', /id="rp-src-train"/.test(html) && /id="rp-src-match"/.test(html));

/* ============================================================
   五、真实引擎跑一遍：验证矛盾在旧口径下确实存在
   ============================================================ */
section('真实引擎：等级口径 vs 经验口径');

const sandbox={
  console:{log(){},warn(){},error(){}},
  Math, Date, JSON, setTimeout, clearTimeout, setInterval, clearInterval, performance,
};
sandbox.globalThis=sandbox;
sandbox.localStorage={
  _d:{},
  getItem(k){ return Object.prototype.hasOwnProperty.call(this._d,k)?this._d[k]:null; },
  setItem(k,v){ this._d[k]=String(v); },
  removeItem(k){ delete this._d[k]; },
};
vm.createContext(sandbox);
try{
  /* engine.js 大量依赖 data.js / leagues.js 的常量表（ATTRS_BY_POS 等），
     必须先按 index.html 的真实加载顺序灌进去，否则跑不起来。 */
  vm.runInContext(read('js/leagues.js'), sandbox, {filename:'leagues.js'});
  vm.runInContext(read('js/data.js'), sandbox, {filename:'data.js'});
  vm.runInContext(read('js/league.js'), sandbox, {filename:'league.js'});
  vm.runInContext(read('js/cups.js'), sandbox, {filename:'cups.js'});
  vm.runInContext(engine, sandbox, {filename:'engine.js'});
}catch(e){
  check('引擎加载无异常', false, e.message);
}

/* G 在 engine.js 里是 `let G=null` —— 词法声明，不会挂到沙箱的 globalThis 上，
   所以 sandbox.G 永远是 undefined。整段模拟必须写在沙箱内部执行，
   再把它算好的结果 JSON 出来。 */
const probeScript=`
(function(){
  const probe={monthsWithXp:0, monthsWithZeroLevel:0, monthsWithZeroAttr:0, samples:[], error:null, weeks:0};
  try{
    newGame('测试员','ST','hometown',null,null,null);
    /* simMatch 的签名是 (G, oppName, isHome, tactic, h1Seed)：
       · opp 是「对手名」字符串，不是对象
       · h1Seed 是「续场种子」对象 {h1EndScore,h1Stats} 或 null，
         传数字会在 engine.js:1256 炸 h1EndScore[0] 读到 undefined
       跑 12 轮 = 3 个月，足够覆盖多次月报结算。 */
    let guard=0;
    while(guard++<12){
      const m=simMatch(G, '对手', guard%2===0, 'balance', null);
      applyWeekResult(m, 3);
      probe.weeks++;
      const rep=takePendingReport();
      if(rep){
        if(rep.xpTotal>0){
          probe.monthsWithXp++;
          if(rep.lvTotal===0) probe.monthsWithZeroLevel++;
          if(rep.up===0) probe.monthsWithZeroAttr++;
          if(probe.samples.length<6){
            probe.samples.push({
              idx:rep.idx, xp:rep.xpTotal, lv:rep.lvTotal,
              up:rep.up, train:rep.trainPct, match:rep.matchPct
            });
          }
        }
      }
      viewRound++;
    }
  }catch(e){ probe.error=e.message+'\\n'+(e.stack||'').split('\\n')[1]; }
  return JSON.stringify(probe);
})()
`;

let probe={monthsWithXp:0, monthsWithZeroLevel:0, monthsWithZeroAttr:0, samples:[], error:null};
try{
  probe=JSON.parse(vm.runInContext(probeScript, sandbox, {filename:'probe.js', timeout:60000}));
}catch(e){
  probe.error=e.message;
}

check('整季模拟无异常', !probe.error, probe.error||'');
check('确实跑出了带经验月份的样本', probe.monthsWithXp>0, `共 ${probe.monthsWithXp} 个月`);

/* 这条是整个修复的立论基础：等级口径真的常年为 0 */
check('存在「有经验但 0 级」的月份（旧文案会显示 +0 级）',
  probe.monthsWithZeroLevel>0,
  `有经验 ${probe.monthsWithXp} 个月，其中 0 级 ${probe.monthsWithZeroLevel} 个`);

if(probe.samples.length){
  log.push('    样本（等级口径 vs 经验口径）：');
  probe.samples.forEach(s=>{
    log.push(`      第${s.idx}月  xp=${s.xp}  lv=${s.lv}  up=${s.up}  `+
             `训练${s.train}% / 比赛${s.match}%`);
  });
  /* 立论核心：确实存在「经验投进去了、但一级没涨」的月份。
     旧文案在这两个月会写「本月 +0 级」，而下面是 "100% 比赛" 的彩色进度条 ——
     条在动、字说没长，这就是玩家看到的矛盾。
     顺带也证明了 up 同样可能为 0：所以头部不能写死「N 项提升」，
     必须留「积累中」这个不带数字的兜底，否则又是一个「0 项」。 */
  const contradictory=probe.samples.filter(s=>s.xp>0 && s.lv===0);
  check('存在「投了经验但 0 级」的月份（旧文案的矛盾成立）',
    contradictory.length>0,
    '样本里没出现 0 级情形，立论不成立');
  log.push(`    → 这类月份 ${contradictory.length}/${probe.samples.length} 个，`+
           `旧文案会显示「本月 +0 级」`);
  const zeroUp=probe.samples.filter(s=>s.xp>0 && s.up===0);
  if(zeroUp.length){
    log.push(`    → 其中 ${zeroUp.length} 个月连属性项也是 0，`+
             `故头部必须有「积累中」兜底`);
  }
}

console.log(log.join('\n'));
console.log(`\n${'='.repeat(52)}`);
console.log(`  通过 ${pass} ／ 失败 ${fail}`);
console.log('='.repeat(52));
process.exit(fail?1:0);
