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
section('事件胶囊（v1201.25：只留事件名）');

/* v1201.19 的改版：原来「左上事件徽标 + 右上比分徽章」两颗贴纸，
   玩家嫌「左右各一个胶囊有点太乱了」。现在合成 .km-chip 一颗。
   v1201.25 又把比分从胶囊里拿掉（顶部记分牌已有），只留 .chip-k 事件名，
   字号从 10px 提到 13px。本节的断言随之改为：
   「只有一颗胶囊」「它贴在框顶边」「胶囊里没有比分」。 */

check('旧的 .bg-score 徽章已移除（不再有第二颗贴纸）',
  !/\.bg-score\s*\{/.test(css),
  (css.match(/\.bg-score[^{]*\{[^}]*\}/)||[''])[0].replace(/\s+/g,' ').slice(0,90));

const chipRule=ruleOf(css,'.km-chip');
check('找到 .km-chip 规则', !!chipRule);
check('胶囊绝对定位（不占布局行）',
  /position\s*:\s*absolute/.test(chipRule),
  chipRule.match(/position[^;}]*/)?.[0]||'');
check('top 为负（压框外沿）',
  /top\s*:\s*-\d/.test(chipRule),
  chipRule.match(/top[^;}]*/)?.[0]||'');
check('left 为负（向左外压，与文字错开）',
  /(^|;)\s*left\s*:\s*-\d/.test(chipRule),
  chipRule.match(/left[^;}]*/)?.[0]||'');
check('z-index 抬高，压过相邻元素', /z-index\s*:\s*\d/.test(chipRule));
check('pointer-events:none（不挡点击）',
  /pointer-events\s*:\s*none/.test(chipRule));
/* v1201.24：胶囊是**一个**物体，不带自己的 transform / animation。
   它挂在结果框里，跟着 outcomeSlam 一起弹入 —— 这是「不分体」的根。 */
check('胶囊本身不倾斜（无 transform）',
  !/transform\s*:/.test(chipRule));
check('胶囊不带独立动画（跟结果框一起弹入）',
  !/animation\s*:/.test(chipRule));
check('没有白色外描边（不再是剪贴贴纸）',
  !/0 0 0 2px #fff/.test(chipRule),
  (chipRule.match(/box-shadow[^;}]*/)||[''])[0]);
check('有墨色硬投影（印刷标签）',
  /box-shadow\s*:\s*2px 2px 0 var\(--ink\)/.test(chipRule),
  (chipRule.match(/box-shadow[^;}]*/)||[''])[0]);

/* 定位父级：必须是结果框本身，否则贴纸会跑到整块镜头的角落 */
const outcomeRule=ruleOf(css,'.km-outcome');
check('.km-outcome 有 position:relative（作为定位父级）',
  /position\s*:\s*relative/.test(outcomeRule));

/* 胶囊是「两段」而不是两枚：左段墨底、右段白底，中间一道墨线 */
const chipK=ruleOf(css,'.chip-k');
check('胶囊 .chip-k 是墨底白字',
  /background\s*:\s*var\(--ink\)/.test(chipK) && /color\s*:\s*#fff/.test(chipK));
check('标签字号放大到 13px（原 10px）',
  /font-size\s*:\s*13px/.test(chipK),
  chipK.match(/font-size[^;}]*/)?.[0]||'无');
check('不再有比分段 .chip-v（比分交给记分牌）',
  !/\.chip-v\s*\{/.test(css));

/* ============================================================
   二、单段动画：胶囊随结果框一起弹入，内部不再有第二套节奏
   ============================================================ */
section('弹出动画（一个物体，一次动画）');

/* 玩家原话：「看起来是分体式的，导致动画不自然，而且怎么成了手绘风」。
   旧版是 chipIn（外框 -14°→-2.5°）+ scoreStamp（右段 -22°→**-4°**）两套，
   右段终帧永久歪 4°，接缝在任何一帧都张着；起始帧 opacity:0，
   前 0.1s 还会露出一颗「半截白胶囊」。
   现在两层动画都删掉，只留结果框自己的 outcomeSlam。 */
/* v1201.25 已把 .chip-v 整段删除，没有"右段"可查；
   保留下面两条关键帧守卫，防止旧动画被重新加回来。 */
check('scoreStamp 关键帧已删除（终帧 -4° 是分体的根源）',
  !/@keyframes\s+scoreStamp/.test(css));
check('chipIn 关键帧已删除（外框不再自己转）',
  !/@keyframes\s+chipIn/.test(css));
check('结果框仍有 outcomeSlam —— 胶囊作为子节点随之一起动',
  /animation\s*:\s*outcomeSlam/.test(outcomeRule),
  (outcomeRule.match(/animation[^;}]*/)||['无'])[0]);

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
   初始化语句会被上面的正则一起抓到，抽出一条空串，把"最短文案"报成 0.0。
   1203.8：写法再演变 —— 全部结果句都进了多句池（outcome=pick([...]) /
   pick(T.goal)），直接字面量赋值已归零。口径跟着再扩一层：
   把 pick([...]) 内联数组与射门结果表 T 的 goal/saved/miss 池
   里的字符串也抽出来做内容检查（它们就是现在真正的 outcome 文案）。 */
const outcomeAssigns=[...engineCode.matchAll(/outcome\s*[:=]\s*[`'"]([^`'"]{0,140})[`'"]/g)]
  .map(m=>m[1]).filter(t=>t.trim()!=='');
const pickPoolLiterals=[...engineCode.matchAll(/outcome\s*=\s*(?:[a-zA-Z_$?]+\s*\?\s*)?pick\(\[([\s\S]*?)\]\)/g)]
  .flatMap(m=>[...m[1].matchAll(/[`'"]([^`'"]{1,140})[`'"]/g)].map(x=>x[1]));
const tTable=(function(){
  const i=engineCode.indexOf('const T={');
  if(i<0) return [];
  const j=engineCode.indexOf('}[kind]',i);
  const seg=engineCode.slice(i,j>0?j:i+4000);
  return [...seg.matchAll(/(?:goal|saved|miss)\s*:\s*\[([\s\S]*?)\]/g)]
    .flatMap(m=>[...m[1].matchAll(/[`'"]([^`'"]{1,140})[`'"]/g)].map(x=>x[1]));
})();
outcomeAssigns.push(...pickPoolLiterals,...tTable);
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
check('胶囊仍在结果框内部（作为其子节点）',
  /km-chip/.test(bgBranch) && /slot\.innerHTML/.test(bgBranch));
check('射失不生成胶囊（没有事件名就没有胶囊）',
  /const hasChip=!!badge;/.test(bgBranch),
  (bgBranch.match(/const hasChip=[^;]*/)||['无'])[0]);
check('bg 分支的胶囊模板里没有比分',
  !/chip-v/.test(bgBranch));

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

check('key 分支配了单胶囊模板（不是两颗贴纸）',
  /<span class="km-chip">/.test(keyBlock) && !/class="bg-score/.test(keyBlock),
  (keyBlock.match(/<span class="km-chip">/g)||['无']).join(' | '));
check('key 分支仍把 goal / assist / conceded 标为比分变动（供 HUD 延迟）',
  /highlight==='goal'\|\|b\.highlight==='assist'\|\|b\.highlight==='conceded'/.test(keyBlock)
  && /scoreUp/.test(keyBlock),
  (keyBlock.match(/const scoreUp=[^;]*/)||[''])[0]);
check('key 分支的胶囊模板里没有比分',
  !/chip-v/.test(keyBlock));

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
/* 1204.8c 修订：这条锁原本要求「评分即时更新」，但那正是用户报的剧透 bug ——
   引擎在 push 节拍前就把 rating 的成败加减算完了，铺垫段推 b.rating
   等于「看一眼评分就知道成功还是失败」。现在评分与比分同一条延迟纪律，
   只有分钟仍即时。锁随之改写（保留意图：分钟不被比分拖住）。 */
check('分钟仍即时更新（不跟着比分/评分一起等）',
  /setHud\(b\.minute,null,null\)/.test(ui));

/* ============================================================
   六、1204.8c：评分不得先于事件结果刷新（防剧透）
   ------------------------------------------------------------
   用户原话：「现在比赛时评分会先于事件结果刷新，相当于看一眼评分
              就知道成功还是失败了，需要调整。」
   三条路都要堵：bg 铺垫段 / key 铺垫段 / 镜头裁剪的 HUD 追赶路径。
   ============================================================ */
console.log('');
log.push('\n【1204.8c：评分延迟到结果落定】');

check('定义 hudRatingAfter（延迟推评分）',
  /function hudRatingAfter\(rating,ms\)/.test(ui));
check('hudRatingAfter 带 matchToken 校验（防旧比赛评分串台）',
  /function hudRatingAfter\([\s\S]{0,400}?matchToken/.test(ui));
check('hudRatingAfter 对非数值评分直接跳过（不误写 HUD）',
  /function hudRatingAfter\(rating,ms\)\{[\s\S]{0,120}?typeof rating!=='number'/.test(ui));
check('bg 分支结果段走 hudRatingAfter',
  /hudRatingAfter\(b\.rating,1100\);\s*\n\s*if\(isGoal\) hudScoreAfter/.test(ui));
check('key 分支结果段走 hudRatingAfter（两个分支之外统一推）',
  /if\(scoreUp\)\{[\s\S]{0,260}?\}\s*\n\s*hudRatingAfter\(b\.rating,1100\)/.test(ui));
check('评分延后时长 ≥ 徽章动画总时长 680ms',
  (()=>{ const m=ui.match(/hudRatingAfter\(b\.rating,(\d+)\)/); return m && +m[1]>=680; })(),
  (ui.match(/hudRatingAfter\(b\.rating,(\d+)\)/)||['','?'])[1]+'ms');
check('铺垫段不再推本拍评分（bg / key 均传 null）',
  (()=>{
    const bg=ui.slice(ui.indexOf("const waitText=b.side===1"), ui.indexOf("} else if(b.type==='key')"));
    return /setHud\(b\.minute,null,null\)/.test(bg)
      && !/setHud\(b\.minute,null,b\.rating\)/.test(bg)
      && !/setHud\(b\.minute,null,\(typeof b\.rating/.test(bg);
  })());
check('镜头裁剪追赶路径只补历史评分 lastRating，不推 b.rating',
  /b\.__hudCaught=true;\s*\n(?:[^\n]*\n){0,6}?\s*setHud\(b\.minute,null,lastRating\)/.test(ui)
  && !/setHud\(b\.minute,null,\(typeof b\.rating==='number'\)\?b\.rating:lastRating\)/.test(ui));

console.log(log.join('\n'));
console.log(`\n${'='.repeat(52)}`);
console.log(`  通过 ${pass} ／ 失败 ${fail}`);
console.log('='.repeat(52));
process.exit(fail?1:0);
