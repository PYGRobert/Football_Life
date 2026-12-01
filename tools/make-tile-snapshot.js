/* 生成「主界面方格」的静态渲染快照（真实 CSS，无 JS 依赖）
   目的：在无浏览器环境里，把六格的实际结构 + 真实样式摊成一份可打开核对的页面，
   确认 v1201.12 的职责重划落到画面上：
     ① 赛程格外面只有「踢谁 + 难度」
     ② 积分榜格外面只有「第几名 + 哪个集团」
     ③ 赛程面板里才有双方近 5 场 + 双方名次
     ④ 积分榜面板里才有具体积分榜（且没有下一场）
   输出：tools/_tile-snapshot.html */
const fs=require('fs'), path=require('path');
const ROOT=path.resolve(__dirname,'..');
const css=fs.readFileSync(path.join(ROOT,'assets/style.css'),'utf8');

/* ---------- 近 5 场点（与 ui.js 的 formDotsHtml 输出一致） ---------- */
const FORM=(arr)=>{
  let out='';
  for(let k=0;k<5;k++){
    const v=arr[k];
    out+=v?`<i class="${v==='W'?'w':v==='D'?'d':'l'}">${v}</i>`:'<i class="none">·</i>';
  }
  return out;
};

/* ---------- 六格（结构与 index.html 完全一致） ---------- */
const tileHtml=`
    <div class="tile t-attr">
      <div class="t-head"><span class="t-name">属性</span></div>
      <div class="t-main">★★★☆</div>
      <div class="t-sub">潜力 ★★★★ · 联赛 62%</div>
      <div class="t-foot">相对联赛评级 ›</div>
    </div>
    <div class="tile t-train">
      <div class="t-head"><span class="t-name">训练</span></div>
      <div class="t-main small">均衡训练</div>
      <div class="t-sub">每周 3 天 · 已确认</div>
      <div class="t-foot">预期体能 <span class="t-pill" style="color:#0e7a3e">86%</span></div>
    </div>
    <div class="tile t-play">
      <div class="t-head"><span class="t-name">现状</span><span class="t-more">详情 ›</span></div>
      <div class="t-main small">轮换球员</div>
      <div class="t-sub">预期上场 62 分钟</div>
      <div class="t-foot">场均出场 <b>47</b> 分钟</div>
    </div>
    <div class="tile t-data">
      <div class="t-head"><span class="t-name">数据</span><span class="t-more">详情 ›</span></div>
      <div class="t-main small">12 场</div>
      <div class="t-sub">7 球 · 3 助攻</div>
      <div class="t-foot">场均评分 7.1</div>
    </div>
    <div class="tile t-fixture">
      <div class="t-head"><span class="t-name">赛程</span><span class="t-more">第 1 轮</span></div>
      <div class="fx-who">
        <span class="fx-opp">伯恩茅斯</span>
        <span class="fx-diff" style="--dot:#cf2330">强敌</span>
      </div>
      <div class="fx-meta">
        <span class="fx-ha away">客场</span>
      </div>
    </div>
    <div class="tile t-league">
      <div class="t-head"><span class="t-name">积分榜</span><span class="t-more">榜单 ›</span></div>
      <div class="t-main">14<small>名</small></div>
      <div class="lg-band" data-band="safe">保级无忧</div>
    </div>`;

/* 四档集团胶囊各来一份，供目视核对配色 */
const bandSwatches=['title','upper','safe','releg'].map((id,i)=>{
  const names={title:'争冠集团',upper:'中上游',safe:'保级无忧',releg:'力争保级'};
  const poss=['第 2 名','第 6 名','第 14 名','第 18 名'];
  return `    <div class="tile t-league">
      <div class="t-head"><span class="t-name">积分榜</span><span class="t-more">榜单 ›</span></div>
      <div class="t-main">${poss[i].replace(/\D/g,'')}<small>名</small></div>
      <div class="lg-band" data-band="${id}">${names[id]}</div>
    </div>`;
}).join('\n');

/* ---------- 三条线配色（v1201.23） ---------- */
const LINES=[['tech','技术','#00b8e6'],['mind','精神','#ffc61a'],['body','身体','#2ecc40']];
const paletteHtml=`
  <div class="pal-grid">
    ${LINES.map(([id,name,hex])=>`
    <div class="pal-card" data-line="${id}">
      <div class="pal-bar"></div>
      <div class="pal-meta"><i class="lg-dot"></i><b>${name}</b><code>${hex}</code></div>
    </div>`).join('')}
  </div>
  <div class="tc-cal" style="margin-top:12px">
    <div class="tc-day-cell training on" data-line="tech"><span class="tc-dc-label">周一</span></div>
    <div class="tc-day-cell resting on"><span class="tc-dc-label">周二</span></div>
    <div class="tc-day-cell training on" data-line="tech"><span class="tc-dc-label">周三</span></div>
    <div class="tc-day-cell training on" data-line="tech"><span class="tc-dc-label">周四</span></div>
    <div class="tc-day-cell resting on"><span class="tc-dc-label">周五</span></div>
    <div class="tc-day-cell training on" data-line="tech"><span class="tc-dc-label">周六</span></div>
    <div class="tc-day-cell matchday on"><span class="tc-dc-label">比赛</span></div>
  </div>`;

/* ---------- 赛程面板：下一场 + 双方近况 ---------- */
const nextHtml=`
  <div class="fx-next">
    <div class="fxn-kicker">下一场 · 第 1 轮</div>
    <div class="fxn-main"><span class="fxn-ha">客场</span><b class="fxn-opp">伯恩茅斯</b></div>
    <div class="fxn-verdict" style="background:#cf2330">强敌</div>
  </div>`;

const duelHtml=`
  <div class="fx-duel">
    <div class="fx-side">
      <span class="fx-side-tag">对手</span>
      <div class="fx-side-name">伯恩茅斯</div>
      <div class="fx-form">${FORM(['L','L','D','W','L'])}</div>
      <div class="fx-side-rank">第 <b>2</b> 名<span class="fx-side-of">/ 20 队</span></div>
      <div class="fx-side-note">近 5 场 1 胜 2 负</div>
    </div>
    <div class="fx-side me">
      <span class="fx-side-tag">我的队</span>
      <div class="fx-side-name">水晶宫</div>
      <div class="fx-form">${FORM(['W','W','D','L','W'])}</div>
      <div class="fx-side-rank">第 <b>14</b> 名<span class="fx-side-of">/ 20 队</span></div>
      <div class="fx-side-note hot">2 连胜</div>
    </div>
  </div>`;

/* ---------- 积分榜（真实表格，含升降级行底色） ---------- */
const ROWS=[
  [1,'伯恩利',12,9,2,1,'+18',29,'up'],
  [2,'伯恩茅斯',12,8,3,1,'+14',27,'up'],
  [3,'切尔西',12,8,1,3,'+9',25,'up'],
  [4,'利兹联',12,7,3,2,'+7',24,''],
  [5,'利物浦',12,6,4,2,'+6',22,''],
  [13,'桑德兰',12,3,5,4,'-2',14,''],
  [14,'水晶宫',12,3,2,7,'-6',11,'me'],
  [15,'狼队',12,2,4,6,'-8',10,''],
  [18,'诺丁汉森林',12,1,3,8,'-15',6,'down'],
  [19,'埃弗顿',12,1,2,9,'-17',5,'down'],
  [20,'谢菲联',12,0,3,9,'-21',3,'down'],
];
const lgRow=r=>{
  const [pos,name,pl,w,d,l,gd,pts,zone]=r;
  return `        <tr class="lg-row ${zone}"><td class="lg-pos">${pos}</td><td class="lg-club">${name}</td>
          <td>${pl}</td><td>${w}</td><td>${d}</td><td>${l}</td><td>${gd}</td><td class="lg-pts">${pts}</td></tr>`;
};

/* ---------- 结果框 + 事件胶囊（v1201.19：一颗贴纸，两段） ---------- */
const outcomeHtml=`
    <div class="km-outcome goal">
      <span class="km-chip"><span class="chip-k">进球</span></span>
      <span>你判断错落点，门前混战，球被队友踢出边线。</span>
    </div>
    <div class="km-outcome assist">
      <span class="km-chip"><span class="chip-k">助攻</span></span>
      <span>一脚横敲带走门将，跟上的队友推射空门得手。</span>
    </div>
    <div class="km-outcome bg-scored">
      <span class="km-chip"><span class="chip-k">队友进球</span></span>
      <span>这一脚抽在皮球外侧，绕过门将指尖钻进死角。</span>
    </div>
    <div class="km-outcome bg-conceded">
      <span class="km-chip"><span class="chip-k">失球</span></span>
      <span>你被对手一步过掉，对方直接把球送进球门。</span>
    </div>
    <div class="km-outcome bad">
      <span class="km-chip"><span class="chip-k">失误</span></span>
      <span>你的传球意图被看穿，防守球员提前卡位。</span>
    </div>
    <div class="km-outcome bg-missed no-chip">
      <span>这脚射门被后卫用身体挡出，皮球弹回禁区外。</span>
    </div>`;

const html=`<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8">
<title>方格样式快照 · v1201.23</title>
<link rel="stylesheet" href="../assets/style.css">
<style>
  body{max-width:none;margin:0;padding:24px;background:#fdf6e3}
  .wrap{max-width:390px;margin:0 auto}
  .tiles{--tile-max:175px}
  h2{font-size:12px;letter-spacing:2px;color:#1b1b2f;margin:26px 0 10px;font-weight:900}
  h2 span{font-weight:700;color:#6b7280;letter-spacing:0;font-size:11px;margin-left:6px}
  .note{font-size:11px;color:#4a5060;line-height:1.6;margin:6px 0 0}
  .card{background:#fff;border:3px solid #1b1b2f;border-radius:14px;padding:14px;
    box-shadow:3px 3px 0 #1b1b2f}
  .pal-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
  .pal-card{background:#fff;border:2.5px solid #1b1b2f;border-radius:12px;
    overflow:hidden;box-shadow:3px 3px 0 #1b1b2f}
  .pal-bar{height:34px;background:var(--ln)}
  .pal-meta{display:flex;align-items:center;gap:6px;padding:7px 9px;font-size:11px;font-weight:900}
  .pal-meta code{margin-left:auto;font-size:9.5px;font-weight:700;color:#6b7280}
</style></head>
<body><div class="wrap">

  <h2>三条线配色<span>技术 / 精神 / 身体 —— 全站唯一色源（v1201.23）</span></h2>
  ${paletteHtml}
  <p class="note">技术 #00b8e6 电光青 / 精神 #ffc61a 漫画黄 / 身体 #2ecc40 荧光绿。
  每一块都贴到 sRGB 的彩度边界；两两 ΔE 119 / 100 / 78，与比赛日红 108 / 84 / 134。
  属性页的打孔环、训练面板的孔洞、日历格、选线按钮全部引用同一组变量，
  改 :root 一处，四处同时变。</p>

  <h2>六格总览<span>① 赛程外=踢谁+难度 ② 积分榜外=第几名+集团</span></h2>
  <div class="tiles">${tileHtml}
  </div>
  <p class="note">赛程格外面是三行：对手名 → 难度胶囊 → 底栏一个主客小签（色点 + 小字）。
  近 5 场、双方名次全部退进面板 —— 外面只回答「我要踢谁、有多难」。
  积分榜格同理：一个名次封面字 + 一个集团签，不再有迷你榜。
  六格都是正方（aspect-ratio 1/1），内容居中，底边留 12px 呼吸。</p>

  <h2>集团胶囊四档<span>按当前名次分档，不是按球队 CA</span></h2>
  <div class="tiles">${bandSwatches}
  </div>
  <p class="note">争冠 #8a5a00 赭金 / 中上游 #0b6e78 深青 / 保级无忧 #4a5240 橄榄墨 /
  力争保级 #9e2b3a 暗红。四者两两 ΔE ≥ 28，白字对比度均 ≥ 5.9，
  与六格底色、升降级 zone 色、主队黄全部不撞色。</p>

  <h2>赛程面板<span>③ 点开才有双方近 5 场 + 名次，且不再有积分榜</span></h2>
  ${nextHtml}
  ${duelHtml}
  <p class="note">上面是 #fx-next（这一场是什么），下面是 #fx-duel（双方各自最近怎么样）。
  两列并排，各带 5 个 W/D/L 点和「第 N 名 / 20 队」，末尾一句话点出连胜连败。</p>

  <h2>积分榜面板<span>④ 点开才是具体榜，且不含下一场</span></h2>
  <div class="lg-legend">
    <span class="lg-key up">升级</span>
    <span class="lg-key play">中游</span>
    <span class="lg-key down">降级</span>
    <span class="lg-key me">我的队</span>
    <span class="lg-note">前 3 升 / 后 3 降</span>
  </div>
  <div class="lg-table-wrap"><table class="lg-table">
    <thead><tr><th>#</th><th class="lg-club">球队</th><th>场</th><th>胜</th><th>平</th><th>负</th><th>净</th><th>分</th></tr></thead>
    <tbody>
${ROWS.map(lgRow).join('\n')}
    </tbody></table></div>
  <p class="note">升降级用一整条横向行底色（绿/红），主队黄底 + 2px 墨色内描边。
  这个面板里没有对手、没有难度、没有轮次 —— 它只讲榜。</p>

  <h2>结果框 · 事件胶囊<span>v1201.25：只留事件名（比分在记分牌）；没有胶囊的框垂直居中</span></h2>
  <div class="card">
    <div class="key-moment">${outcomeHtml}
    </div>
  </div>
  <p class="note">胶囊只有一颗，钉在框顶左边，墨底白字只写「发生了什么」。
  比分不再放进胶囊（顶部记分牌已有，且结果框底色已经说明是谁进的），
  省下的宽度全给标签：10px → 13px，四个字的「关键防守」也一眼读完。
  射失那档没有胶囊，上内边距收回 11px，文字靠 flex 垂直居中 ——
  和带胶囊的框并排时不塌。</p>

</div></body></html>
`;

fs.writeFileSync(path.join(__dirname,'_tile-snapshot.html'), html);
console.log('已生成 tools/_tile-snapshot.html');
console.log('六格配色：');
for(const [n,cls] of [['属性','t-attr'],['训练','t-train'],['现状','t-play'],['数据','t-data'],['赛程','t-fixture'],['积分榜','t-league']]){
  const m=new RegExp('\\.tile\\.'+cls+'\\s*\\{--tc:([^;]+);').exec(css);
  console.log('  '+n.padEnd(4)+' '+(m?m[1]:'?'));
}
console.log('集团四档：');
for(const m of css.matchAll(/\[data-band="(\w+)"\]\s*\{background:(#[0-9a-f]{6})\}/g))
  console.log('  '+m[1].padEnd(6)+' '+m[2]);
