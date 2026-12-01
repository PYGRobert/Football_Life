/* ============================================================
   v1201.7 验收：结果框单行 + 比分弹出
   ------------------------------------------------------------
   玩家反馈：「两行带来的体验不好。文字一行就够了，比分最好做成那种弹出来的效果。」

   问题拆解：
     ① .bg-score 原本写 flex-basis:100%，在 flex 容器里等于「占满整行」，
        于是比分被强行挤到第二行 —— 结果框变成「一句文案 + 一个大比分」两行。
     ② 更糟的是文案结尾还重复写着「比分 2-1！」，
        既然比分要单独显示，同一屏里报两遍就是冗余，也把句子撑长了。
     ③ 结果框高度一变，下面的镜头元素整体位移，观感很跳。

   修法：
     · .bg-score 改绝对定位（v1201.9 起钉在结果框左上角，向外压出），不再占布局行
     · 文案里的「比分 X-X」全部删掉，改由徽章承担
     · 过长的文案逐条精简，让 290px 宽能单行放下
     · .km-outcome 加 position:relative 作为定位父级
   ============================================================ */
'use strict';
const fs=require('fs');
const path=require('path');
const ROOT=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');

const css=read('assets/style.css');
const ui=read('js/ui.js');
const engine=read('js/engine.js');

let pass=0, fail=0;
const log=[];
function check(name, cond, extra){
  if(cond){ pass++; log.push(`  ✓ ${name}`); }
  else{ fail++; log.push(`  ✗ ${name}${extra?'  →  '+extra:''}`); }
}
function section(t){ log.push(`\n【${t}】`); }
function stripComments(s){
  return s.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:'"])\/\/[^\n]*/g,'$1');
}
function ruleOf(src, sel){
  const i=src.indexOf(sel+'{');
  if(i<0) return '';
  let d=0,j=i+sel.length;
  for(;j<src.length;j++){
    if(src[j]==='{')d++;
    else if(src[j]==='}'){d--;if(d===0){j++;break}}
  }
  return src.slice(i,j);
}

/* ============================================================
   一、比分不再是布局里的一行
   ============================================================ */
section('比分改绝对定位（不再占布局行）');

const scoreRule=ruleOf(css,'.bg-score');
check('找到 .bg-score 规则', !!scoreRule);

/* 这条是本次修复的根因 —— flex-basis:100% 会把兄弟元素挤到下一行 */
check('不再使用 flex-basis:100%（换行的根因）',
  !/flex-basis\s*:\s*100%/.test(scoreRule),
  scoreRule.match(/flex-basis[^;}]*/)?.[0]||'');

check('改为 position:absolute',
  /position\s*:\s*absolute/.test(scoreRule),
  scoreRule.match(/position[^;}]*/)?.[0]||'');

/* 定位演变史（这个脚本要跟着事实走，不能一直钉在 v1201.10）：
     v1201.7  右上角  → v1201.9  左上角 → v1201.10 正中
     → v1201.11 回退到「最初版：斜着贴右上角」
   玩家 1201.11 原话：「比赛中弹出的徽章还是用最初版斜着放到右边吧，
   注意减少对文本的遮蔽。」所以本节断言在 v1201.11 之后是反向的：
   现在**应该**用 right 定位、**应该**有 rotate、**不应该**有 translateX(-50%)。
   减少遮蔽靠的不是位置，而是 `.has-score` 给结果框右侧留 68px 槽位
   （见下面的「不遮蔽文字」小节与 verify-1213 的版式断言）。 */
check('贴右上角（right 定位，v1201.11 回退）',
  /(^|;)\s*right\s*:/.test(scoreRule),
  scoreRule.replace(/\s+/g, ' ').slice(0,110));
check('top 为负（向外压出框外）',
  /top\s*:\s*-\d/.test(scoreRule),
  scoreRule.replace(/\s+/g, ' ').slice(0,120));
check('不再用 left:50% 居中（v1201.10 的居中已撤销）',
  !/left\s*:\s*50%/.test(scoreRule),
  scoreRule.replace(/\s+/g, ' ').slice(0,120));
check('不用负 left 定位（v1201.9 的左贴已撤销）',
  !/(^|;)\s*left\s*:\s*-\d/.test(scoreRule),
  scoreRule.replace(/\s+/g, ' ').slice(0,120));

check('z-index 抬高，压过相邻元素', /z-index\s*:\s*\d/.test(scoreRule));
check('pointer-events:none（不挡点击）',
  /pointer-events\s*:\s*none/.test(scoreRule));

/* 定位父级：必须是结果框本身，否则徽章会跑到整块镜头的角落 */
const outcomeRule=ruleOf(css,'.km-outcome');
check('.km-outcome 有 position:relative（作为定位父级）',
  /position\s*:\s*relative/.test(outcomeRule));

/* 必须有 transform-origin，弹出才有支点；否则缩放像气球 */
check('有 transform-origin（弹起的支点）',
  /transform-origin\s*:/.test(scoreRule));

/* ============================================================
   二、弹出效果：过冲 + 回弹，不是单调放大
   ============================================================ */
section('弹出动画');

check('使用 scoreStamp 动画', /animation\s*:\s*scoreStamp/.test(scoreRule));
const kf=ruleOf(css,'@keyframes scoreStamp');
check('scoreStamp 关键帧存在', !!kf);

/* 取每一帧的 scale 值，验证「过冲 → 回弹 → 停」 */
const frames=[...kf.matchAll(/(\d+)%\{([^}]*)\}/g)].map(m=>({
  pct:+m[1],
  scale:(m[2].match(/scale\(([\d.]+)\)/)||[])[1]
}));
check('至少 4 个关键帧（起-冲-回-停）', frames.length>=4, `实际 ${frames.length}`);

const maxScale=Math.max(...frames.filter(f=>f.scale).map(f=>+f.scale));
check('有过冲（峰值 scale > 1.1）', maxScale>1.1, `峰值 ${maxScale}`);

const hasBack=frames.some(f=>f.scale && +f.scale<1 && f.pct>30 && f.pct<100);
check('有回弹（中途 scale < 1）', hasBack, JSON.stringify(frames));

const last=frames[frames.length-1];
check('最终停在 scale(1)', last && last.scale==='1', JSON.stringify(last));

/* 从 0 起：不从原点淡入，要有「蹦出来」的起点 */
const first=frames[0];
check('起点 scale 从 0.55 起（居中后不必从极小起）',
  first && first.scale && +first.scale<=0.6, JSON.stringify(first));

/* 角度的演变史，这个脚本要跟着事实走：
     v1201.7 贴纸斜贴（负角）→ v1201.9 左贴（正角）
     → v1201.10 居中（零角，理由：居中元素靠对称取得平衡，一歪就像没对齐）
     → v1201.11 回退到最初版「斜着贴右上角」，旋转回来。
   玩家 1201.11 原话：「比赛中弹出的徽章还是用最初版斜着放到右边吧」。
   所以本节断言也是反向的：现在**应该**有 rotate、**不应该**有 translateX(-50%)。
   v1201.10 那两个断言（每帧 translateX(-50%) / 一帧都不许 rotate）
   是居中方案的伴生要求，居中方案已撤销，它们随之失效。 */
check('关键帧有 rotate（斜着贴，v1201.11 回退）',
  /rotate\(/.test(kf),
  (kf.match(/rotate\([^)]*\)/g)||[]).join(',')||'无');
check('终帧停在 -4°（最初版的斜角）',
  /rotate\(-4deg\)/.test(kf),
  (kf.match(/rotate\([^)]*\)/g)||[]).slice(-1)[0]||'无');
check('关键帧不再需要 translateX(-50%)（居中方案已撤销）',
  (kf.match(/translateX\(-50%\)/g)||[]).length===0,
  (kf.match(/translateX\(-50%\)/g)||[]).length+' 处');

/* ============================================================
   三、文案不再重复报比分
   ============================================================ */
section('文案去重（比分由徽章承担）');

const engineCode=stripComments(engine);
/* 赋值点的统计口径要跟上写法演变：
   v1201.7 时代几乎都是 `outcome='一句话'` 的字面量，
   v1201.13 重写后大量改成 `outcome=pick([...])` 与 `outcome=T.goal`
   —— 只数字面量会从 40 多条掉到 4 条，断言就变成"取不到"的假失败。
   这里改成数**赋值点**（outcome = / outcome:），再单独抽字面量做内容检查。 */
const outcomeAssignSites=[...engineCode.matchAll(/outcome\s*[:=]\s*(?=pick\(|[`'"]|T\.|[a-zA-Z_$])/g)].length;
/* 只抽**非空**字面量：`let delta=0, outcome='', highlight='';` 这种
   初始化语句会被上面的正则一起抓到，抽出一条空串，把"最短文案"报成 0.0。 */
const outcomeAssigns=[...engineCode.matchAll(/outcome\s*[:=]\s*[`'"]([^`'"]{0,140})[`'"]/g)]
  .map(m=>m[1]).filter(t=>t.trim()!=='');
check('outcome 赋值点能取到（≥ 25 处）', outcomeAssignSites>25, `实际 ${outcomeAssignSites} 处`);
check('其中字面量文案能抽出（≥ 3 条）', outcomeAssigns.length>=3, `实际 ${outcomeAssigns.length} 条`);

const withScore=outcomeAssigns.filter(t=>/scoreTxt\(\)|比分\s*\$\{|比分\s*\d/.test(t));
check('所有 outcome 都不再内嵌比分', withScore.length===0,
  withScore.slice(0,3).join(' | '));

/* 半场提示仍可保留（它不在结果框里，是最自然的比分播报点） */
check('半场提示仍保留比分播报',
  /半场结束，比分 \$\{scoreTxt\(\)\}/.test(engine));

/* ============================================================
   四、文案长度：**v1201.13 起改为两行制，本节的单行标准已作废**
   ------------------------------------------------------------
   v1201.7 时结果框宽 290px、正文可用约 180px ≈ 12 个中文字，
   所以当时能立「静态文案 ≤ 12.4 中文宽」这条硬线。
   v1201.13 玩家原话：「现在的文本感觉有些为了缩短而缩短了，
   不行就把结果行改为2行宽度」—— 版式已放宽到两行、容器上限 348px，
   文案也随之整体加厚（最短 8→14 字）。继续拿 12.4 判，
   会把"合理变长"判成"回归"。
   真正该守的线变成：**不能超两行**。两行容量按版式实测是
   无徽章 21 字 × 2 = 42 字、带徽章 16 字 × 2 = 32 字，
   所以这里改成「单条 ≤ 42 中文宽」的上限守卫，并报出最长的一条。
   （逐条是否真的只用两行，由 .gitkit/e2e-text-1213.js 用真实
     DOM 宽度逐条量，那个才是权威口径。） */
section('文案长度（两行制上限守卫）');
const W=t=>[...t].reduce((a,c)=>a+(/[\u4e00-\u9fa5，。！、：；]/.test(c)?1:0.55),0);
const textOnly=outcomeAssigns.filter(t=>!t.includes('${') && t.trim() !== '');
const MAX2LINE=42;   /* 21 字/行 × 2 行 */
const over=textOnly.filter(t=>W(t)>MAX2LINE);
check('静态文案全部 ≤ '+MAX2LINE+' 中文宽（两行放得下）', over.length===0,
  over.map(t=>`[${W(t).toFixed(1)}]${t}`).join(' | '));
/* 反向守卫：文案不能再退回 v1201.13 之前的"半句话"水平 */
const tooShort=textOnly.filter(t=>W(t)<10 && t.length>0);
check('静态文案不再有 <10 字的半句话（v1201.13 加厚的成果不被退回）',
  tooShort.length===0, tooShort.join(' | '));

const widest=textOnly.reduce((a,b)=>W(a)>=W(b)?a:b, textOnly[0]||'');
log.push(`    最长文案：[${W(widest).toFixed(1)}] ${widest}`);
const narrowest=textOnly.reduce((a,b)=>W(a)<=W(b)?a:b, textOnly[0]||'');
log.push(`    最短文案：[${W(narrowest).toFixed(1)}] ${narrowest}`);

/* 模板文案（含 ${pick} / ${T.goal}）只校验固定部分 */
const tplLong=outcomeAssigns
  .filter(t=>t.includes('${'))
  .filter(t=>{
    const worst=t.replace(/\$\{[^}]*\}/g,'XXXXXXXX');
    return W(worst)>MAX2LINE;
  });
check('模板文案展开后仍放得进两行', tplLong.length===0,
  tplLong.join(' | '));

/* ============================================================
   五、DOM 结构没被改坏
   ============================================================ */
section('DOM 结构与渲染');

const bgBranch=(function(){
  const i=ui.indexOf("} else if(b.type==='bg'){");
  const j=ui.indexOf("} else if(b.type==='key'){");
  return (i>=0&&j>i)? ui.slice(i,j) : '';
})();
check('比分仍在结果框内部（作为其子节点）',
  /bg-score/.test(bgBranch) && /slot\.innerHTML/.test(bgBranch));
check('射失仍不显示比分',
  /isGoal\?`<div class="bg-score/.test(bgBranch));
check('比分徽章仍在结果框闭合标签之前',
  /bg-score[^\n]*\$\{[^\n]*\}\s*<\/div>`/.test(bgBranch) ||
  /score\[0\][^\n]*<\/div>`/.test(bgBranch));

/* 比分徽章统一墨底白字：它跨在框内外边界上，跟随框底色会在框外失去对比 */
check('比分徽章统一白字（不随框底色变）',
  /\.bg-score\.gain,\.bg-score\.lost\{color:#fff\}/.test(css.replace(/\s+/g,'')));

/* ============================================================
   六、回归：配色与闪光结论未被破坏
   ============================================================ */
section('回归：v1201.6 结论保持');

check('五个事件底色仍互不相同',
  ['--sun','--lime','--cyan','--comic-red-d','--pop-d'].every(v=>css.includes(v)));
check('闪光规则仍不存在',
  !/\.flash-(goal|assist|save|conceded|teammate)\{/.test(css));
check('结果框仍是单行 flex', /display\s*:\s*flex/.test(outcomeRule));


/* ============================================================
   五、v1201.10：自己的进球/助攻也弹比分 + HUD 延后
   ------------------------------------------------------------
   玩家原话：「这个比分弹出的动画没有适配自己的进球与助攻，
              且上边的比分比动画出来的早，应该等结果动画出来之后
              才改上面的记分牌。」

   旧实现只有 bg 分支（队友/对手进球）插 .bg-score，key 分支
   （自己的进球/助攻/扑救/失误）完全没有 —— 而那恰恰是最该有
   存在感的一拍。同时两处都是插完 HTML 立刻 setHud，数字先跳、
   徽章后弹，揭晓感被拆成两拍。
   ============================================================ */
console.log('');
log.push('\n【v1201.10：比分弹窗适配自己进球 + HUD 延后】');

/* 取出 key 分支的函数体（从 b.type==='key' 到下一个分支/函数尾） */
const keyBlock=(()=>{
  /* 必须从分支头 "} else if(b.type==='key')" 处开始切 —— 
     裸的 b.type==='key' 在文件里出现 3 次，第一处是半场的镜头时长筛选，
     从那里切会把整段 bga/射门逻辑都算进 key 分支。 */
  const s=ui.indexOf("} else if(b.type==='key')");
  if(s<0) return '';
  const rest=ui.slice(s);
  const e=rest.search(/\}\s*\n\}\s*\n\nfunction |\nfunction renderNotPlayed/);
  /* 保留注释：这一段里 v1201.10 的说明本身就写了 .bg-score 这个词，
     剥掉注释后模板串里也还有 <div class="bg-score gain"> —— 所以直接用原文切片，
     断言改成匹配「模板串里的 bg-score 标签」，两边都不受注释影响。 */
  return e>=0?rest.slice(0,e):rest;
})();

check('key 分支的模板串里真的有 <div class="bg-score"> 标签（不是只在注释里提过）',
  /<div class="bg-score gain">/.test(keyBlock), (keyBlock.match(/<div class="bg-scor[^>]*>/g)||['无']).join(' | '));
check('key 分支只在 goal / assist 上弹（扑救失误不弹）',
  /highlight==='goal'\|\|b\.highlight==='assist'/.test(keyBlock)
  && /scoreUp/.test(keyBlock),
  (keyBlock.match(/const scoreUp=[^;]*/)||[''])[0]);
check('key 分支弹的是当前比分 b.score[0] / b.score[1]',
  /bg-score gain\">\$\{b\.score\[0\]\} - \$\{b\.score\[1\]\}/.test(keyBlock),
  '找 bg-score gain 模板');

/* HUD 延后 */
check('定义 hudScoreAfter（延迟推比分）',
  /function hudScoreAfter\(score,ms\)/.test(ui));
check('hudScoreAfter 带 matchToken 校验（防旧比赛比分串台）',
  /function hudScoreAfter\([\s\S]{0,400}?matchToken/.test(ui));
check('bg 分支进球时走 hudScoreAfter，不再即时 setHud 比分',
  /if\(isGoal\)\s*hudScoreAfter\(b\.score/.test(ui)
  && !/setHud\(b\.minute,isGoal\?b\.score/.test(ui));
check('key 分支进球/助攻时走 hudScoreAfter',
  /if\(scoreUp\)\{[\s\S]{0,160}?hudScoreAfter\(b\.score/.test(ui));
check('延后时长大于徽章动画总时长（.58s 动画 + .1s 延迟 = 680ms）',
  (()=>{ const m=ui.match(/hudScoreAfter\(b\.score,(\d+)\)/); return m && +m[1]>=680; })(),
  (ui.match(/hudScoreAfter\(b\.score,(\d+)\)/)||['','?'])[1]+'ms');
check('分钟与评分仍即时更新（不跟着比分一起等）',
  /setHud\(b\.minute,null,(typeof b\.rating==='number')\)|setHud\(b\.minute,null,b\.rating\)/.test(ui));

console.log(log.join('\n'));
console.log(`\n${'='.repeat(52)}`);
console.log(`  通过 ${pass} ／ 失败 ${fail}`);
console.log('='.repeat(52));
process.exit(fail?1:0);
