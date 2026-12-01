/* 生成结果框配色对照页（v1201.8 定稿：一色一事件 + 无闪光 + 关键失败用紫）
   直接从 assets/style.css 抽真实规则渲染，不手抄颜色，
   保证预览与游戏内完全一致。 */
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const css=fs.readFileSync(path.join(ROOT,'assets/style.css'),'utf8');

function block(start, sel){
  const i=start.indexOf(sel+'{');
  if(i<0) return '';
  let d=0,j=i+sel.length;
  for(;j<start.length;j++){
    if(start[j]==='{')d++;
    else if(start[j]==='}'){d--;if(d===0){j++;break}}
  }
  return start.slice(i,j);
}
const varBlock=(css.match(/:root\{[\s\S]*?\n\}/)||[''])[0];
const rule=sel=>block(css,sel);

const parts=[
  varBlock,
  rule('.km-outcome'),
  rule('.km-outcome.goal'),
  rule('.km-outcome.assist'),
  rule('.km-outcome.save'),
  rule('.km-outcome.block'),
  rule('.km-outcome.bad'),
  rule('.km-outcome.bg-scored'),
  rule('.km-outcome.bg-conceded'),
  rule('.km-outcome.bg-conceded .event-badge'),
  rule('.km-outcome.bg-missed'),
  rule('.event-badge'),
  rule('.bg-score'),
  rule('.bg-score.gain'),
  rule('.bg-score.lost'),
  rule('@keyframes goalSlam'),
  rule('@keyframes outcomeSlam'),
  rule('@keyframes scoreStamp'),
].filter(Boolean).join('\n');

const cards=[
  {t:'自己进球', cls:'goal', badge:'进球', text:'禁区前沿推射远角得手！',
   sw:'--sun 金 #ffd23f', fg:'墨字 11.7:1'},
  {t:'自己助攻', cls:'assist', badge:'助攻', text:'直塞身后，队友单刀破门。',
   sw:'--lime 绿 #a3e635', fg:'墨字 11.2:1'},
  {t:'队友进球', cls:'bg-scored', badge:'队友进球', text:'边路传中，队友头球破门！',
   score:'2 - 1', scoreCls:'gain', sw:'--cyan 青 #00c2d1', fg:'墨字 7.7:1'},
  {t:'对手进球', cls:'bg-conceded', badge:'失球', text:'对手反击打穿防线，扳平比分。',
   score:'2 - 2', scoreCls:'lost', sw:'--comic-red-d 红 #d63447', fg:'白字 4.7:1'},
  {t:'关键失败', cls:'bad', badge:'失误', text:'回传力度太小，被对手直接断下。',
   sw:'--grape 紫 #7c3aed', fg:'白字 5.7:1'},
  {t:'扑救', cls:'save', badge:'扑救', text:'飞身把球托出横梁！',
   sw:'--cyan-bg 极浅青 #dff6fb', fg:'深青字 5.5:1'},
  {t:'关键防守', cls:'block', badge:'关键防守', text:'卡住身位，把球护出底线。',
   sw:'--grass-bg 极浅绿 #e8f5ee', fg:'深绿字 7.2:1'},
  {t:'射失', cls:'bg-missed', badge:'', text:'射门偏出立柱，可惜。',
   sw:'--bg 中性米色', fg:'ink-2 字 7.5:1'},
];

const html=`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>结果框配色对照 v1201.8</title>
<style>
body{font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
  background:linear-gradient(180deg,#fffdf7 0%,#fdf6e3 42%,#fbf1dd 100%);
  padding:22px 18px 40px;max-width:480px;margin:0 auto;color:#1b1b2f}
h1{font-size:17px;font-weight:900;letter-spacing:1px;margin-bottom:4px}
.sub{font-size:11px;color:#6b7280;font-weight:700;line-height:1.6;margin-bottom:20px}
.item{margin-bottom:30px}
.lbl{display:flex;align-items:baseline;gap:8px;margin-bottom:7px;flex-wrap:wrap}
.lbl b{font-size:12px;font-weight:900;letter-spacing:1px}
.lbl i{font-size:10px;font-style:normal;color:#6b7280;font-weight:700;
  background:#fff;border:1.5px solid #1b1b2f;border-radius:6px;padding:1px 6px}
.lbl em{font-size:10px;font-style:normal;color:#9aa0ae;font-weight:600}
/* 留出上方 26px、右侧 12px：比分徽章是绝对定位、向上压出 16px、
   向右压出 10px 的，父级不留给它就会被裁掉或压到上一个标签上 */
.box{display:flex;justify-content:center;padding:26px 12px 0}
${parts}
.note{margin-top:26px;padding:13px 14px;background:#fff;border:2.5px solid #1b1b2f;
  border-radius:14px;font-size:11px;line-height:1.75;font-weight:700;color:#4a5060;
  box-shadow:3px 3px 0 rgba(27,27,47,.9)}
.note b{color:#1b1b2f}
</style></head><body>

<h1>结果框配色对照</h1>
<div class="sub">v1201.7 · 一色一事件 · 无闪光 · 文字单行 + 比分弹出</div>

${cards.map(c=>`
<div class="item">
  <div class="lbl"><b>${c.t}</b><i>${c.sw}</i><em>${c.fg}</em></div>
  <div class="box">
    <div class="km-outcome ${c.cls}" style="width:290px">
      ${c.badge?`<span class="event-badge">${c.badge}</span>`:''}
      <span>${c.text}</span>
      ${c.score?`<div class="bg-score ${c.scoreCls}">${c.score}</div>`:''}
    </div>
  </div>
</div>`).join('')}

<div class="note">
  <b>一色一事件</b>：金=自己进球 · 绿=自己助攻 · 青=队友进球 · 红=对手进球 · 紫=关键失败。
  五色两两色距最小 47.3（ΔE，金↔绿），不需要读文字就能分辨。<br><br>
  <b>两处让位：</b><br>
  · 青原本是扑救的，让给队友进球后，扑救退到<b>极浅青</b>（同色相、不同饱和度）。
    队友进球是我方得分要看得见，扑救是防守动作不该抢眼。<br>
  · 关键失败原本是红。红让给对手进球（失球是全局最坏的事），失败先退到<b>橙</b>、
    再退到<b>紫</b>。<br><br>
  <b>为什么最后没用橙：</b>橙不是不好看，是<b>离金太近</b>——
  <code>--pop</code> 与 <code>--sun</code> 只差 ΔE 28.3，同属暖黄区间；
  而「我进球了」和「我失误了」是最需要一眼分清的一对，一场比赛里常常前后脚出现。
  紫与金 ΔE 169、与绿 192、与青 122、与红 104，正好落在四色中间的空档，
  不与任何现有事件共用色相。语义上也顺：紫在游戏语境里是「出事了但不是灾难」，
  比红轻、比橙冷，配白字 5.70:1。<br><br>
  <b>为什么红要比原色深一档：</b>原红色 <code>#ff4757</code> 上的白字只有 3.34:1，
  读不清；加深到 <code>#d63447</code> 后 4.73:1。全部对比度达到 AA 4.5:1。<br><br>
  <b>已去掉全部闪光</b>：结果框只保留一次弹入，靠底色和形状说话。<br><br>
  <b>v1201.7 单行 + 比分弹出：</b>比分原先是 <code>flex-basis:100%</code>，
  被强行挤到第二行，结果框变两行、把下面的镜头往下顶。
  现在它是一枚绝对定位的贴纸，钉在结果框右上角、向外压出，
  文案回到单行。动画是「起 → 过冲 1.18 → 回弹 0.96 → 停在 1 并保留 -4° 斜角」，
  而不是单调放大。<br><br>
  <b>文案也顺带瘦身：</b>原来句尾还重复写「比分 2-1！」——
  同一屏报两遍是冗余，还把句子撑长。现在比分只由徽章说，
  最长的一句 12.0 字宽，290px 单行放得下。
</div>

<div style="margin-top:18px;text-align:center">
  <button id="replay" style="font-family:inherit;font-size:13px;font-weight:900;
    padding:10px 22px;border:2.5px solid #1b1b2f;border-radius:12px;background:#ffd23f;
    color:#1b1b2f;box-shadow:3px 3px 0 #1b1b2f;cursor:pointer">
    重放比分弹出
  </button>
</div>

<script>
document.getElementById('replay').addEventListener('click',()=>{
  document.querySelectorAll('.bg-score').forEach(el=>{
    el.style.animation='none';
    void el.offsetWidth;              /* 强制回流，让动画能重新触发 */
    el.style.animation='';
  });
});
</script>

</body></html>`;

const out=path.join(ROOT,'tools','preview-goal-colors.html');
fs.writeFileSync(out,html,'utf8');
console.log('written: '+out);
console.log('注入规则块: '+(parts.match(/\{/g)||[]).length+' 个');
