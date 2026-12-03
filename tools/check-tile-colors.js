/* 方格配色对比度校验（v1201.10 建，v1201.11 扩到六格）
   ------------------------------------------------------------
   方格从「白底 + 顶条」改成实心色块后，文字全都压在饱和色上。
   这一改把可读性的风险从「顶条颜色深不深」整体搬到了「整块底色」上，
   所以必须逐格算一遍，不能靠肉眼。

   判据：WCAG AA 正文 4.5:1（正文最小 9px，属 small text，不能降标准）。
   另算相邻格的 ΔE（CIE76），低于 25 人眼在手机上要靠亮度才分得开。

   v1201.11 变化：
     · 属性格从电光青 #00c2d1 换成深蓝 #2a4d8f（玩家要求「色系统一」）
     · 赛程格从 --grape #7c3aed 换成深紫 #5b2fa8（降一档明度，压住六格里的暖色）
     · 新增第六格「积分榜」（纸白 --paper，唯一浅色格）
     · 新增积分榜三处新色：升级行底色 / 降级行底色 / 主队黄
*/
const fs=require('fs'),path=require('path');
const CSS=path.resolve(__dirname,'..','assets','style.css');
const css=fs.readFileSync(CSS,'utf8');

function hex(h){ h=h.replace('#',''); return [0,2,4].map(i=>parseInt(h.substr(i,2),16)); }
function lum(h){ const s=hex(h).map(v=>{v/=255; return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);});
  return .2126*s[0]+.7152*s[1]+.0722*s[2]; }
function cr(a,b){ const l1=lum(a),l2=lum(b); return (Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05); }
function lab(h){
  let [r,g,b]=hex(h).map(v=>v/255).map(v=>v>0.04045?Math.pow((v+0.055)/1.055,2.4):v/12.92);
  let x=(r*0.4124+g*0.3576+b*0.1805)/0.95047, y=(r*0.2126+g*0.7152+b*0.0722), z=(r*0.0193+g*0.1192+b*0.9505)/1.08883;
  const f=t=>t>0.008856?Math.cbrt(t):(7.787*t+16/116);
  x=f(x); y=f(y); z=f(z);
  return [116*y-16, 500*(x-y), 200*(y-z)];
}
function dE(a,b){ const A=lab(a),B=lab(b); return Math.hypot(A[0]-B[0],A[1]-B[1],A[2]-B[2]); }

/* 从 :root 里把变量读出来，避免这份脚本里再抄一遍色值 */
const V={};
for(const m of css.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})/g)) V[m[1]]=m[2];
const pick=n=>V[n]||null;
const INK=pick('ink'), WHITE='#ffffff';

/* 六格：底色 / 本体字色 / 标题胶囊底 / 胶囊字色。
   属性蓝与赛程紫是直接写死的色值（它们不属于 :root 的通用调色板，
   只给这一格用），所以用裸 hex；其余走变量名。 */
const TILES=[
  {n:'属性',  tc:'#2a4d8f',  tct:'#ffffff', tcap:'#ffffff', tcapt:'#2a4d8f'},
  {n:'训练',  tc:'pop',      tct:'ink',     tcap:'ink',    tcapt:'#ffffff'},
  {n:'现状',  tc:'ink',      tct:'#ffffff', tcap:'#ffffff', tcapt:'ink'},
  {n:'数据',  tc:'grass-d',  tct:'#ffffff', tcap:'#ffffff', tcapt:'grass-d'},
  {n:'赛程',  tc:'#5b2fa8',  tct:'#ffffff', tcap:'#ffffff', tcapt:'#5b2fa8'},
  /* 积分榜格：唯一浅色格。胶囊是墨底白字（反着来） */
  {n:'积分榜', tc:'paper',   tct:'ink',     tcap:'ink',    tcapt:'#ffffff'},
];
const res=h=>h.startsWith('#')?h:(pick(h)||INK);

let pass=0, fail=0;
const ck=(n,ok,d)=>{ if(ok){pass++;console.log('  ✓ '+n+'   '+(d||''));}
  else{fail++;console.log('  ✗ '+n+'   '+(d||''));} };

console.log('\n【方格配色 · WCAG AA 对比度】');
const bgs=[];
for(const t of TILES){
  const bg=res(t.tc), fg=res(t.tct);
  bgs.push({n:t.n,hex:bg});
  const c1=cr(bg,fg);
  ck(`${t.n}格：正文 ${fg==='#ffffff'?'白字':'墨字'} on ${bg}`,
    c1>=4.5, c1.toFixed(2)+':1');

  const cap=res(t.tcap), capt=res(t.tcapt);
  const c2=cr(cap,capt);
  ck(`${t.n}格：标题胶囊 ${capt==='#ffffff'?'白字':'本色字'} on ${cap}`,
    c2>=4.5, c2.toFixed(2)+':1');

  /* 胶囊与本体必须有反差，否则胶囊"看不见"，标题就又变回一条糊在色块上的字 */
  const c3=dE(bg,cap);
  ck(`${t.n}格：胶囊与本体反差足够（ΔE）`, c3>=40, 'ΔE '+c3.toFixed(1));
}

console.log('\n【相邻格可区分（ΔE ≥ 25）】');
/* 六格在 390px 屏上是 2 列 × 3 行，视觉上"挨着"的只有这 7 对：
   同行左右 3 对（0-1 / 2-3 / 4-5）+ 同列上下 4 对（0-2 / 1-3 / 2-4 / 3-5）。
   按网格邻接断言而不是全组合 —— 全组合里有一半（如属性↔积分榜）
   永远不会相邻，为它们放宽标准等于给未来留漏洞。 */
const ADJ=[[0,1],[2,3],[4,5],[0,2],[1,3],[2,4],[3,5]];
for(const [i,j] of ADJ){
  const d=dE(bgs[i].hex,bgs[j].hex);
  ck(`${bgs[i].n} ↔ ${bgs[j].n}`, d>=25, 'ΔE '+d.toFixed(1));
}

console.log('\n【脚注药丸：体能三档在白底上】');
const FIT=[['危险','#cf2330'],['警戒','#b35200'],['良好','#0e7a3e']];
for(const [n,c] of FIT) ck(`${n} ${c} on 白药丸`, cr(c,'#ffffff')>=4.5, cr(c,'#ffffff').toFixed(2)+':1');

console.log('\n【难度胶囊：六级难度色上的白字（1203.9 绿→黄→橙→红）】');
const DIFF=[['地狱客场','#870d1f'],['硬仗','#cf2330'],['客场硬仗','#b35200'],['主场之利','#937000'],['胜算不小','#647f1c'],['稳拿三分','#0e7a3e']];
for(const [n,c] of DIFF) ck(`${n} 白字 on ${c}`, cr(c,'#ffffff')>=4.5, cr(c,'#ffffff').toFixed(2)+':1');
/* 难度胶囊压在赛程格的紫上，还要和紫本体分得开 */
for(const [n,c] of DIFF) ck(`${n} 与赛程紫的反差`, dE(c,pick('grape'))>=25, 'ΔE '+dE(c,pick('grape')).toFixed(1));
/* 相邻两级必须分得开（6→5→4→3→2→1），否则六级退化成几色 */
for(let i=0;i<DIFF.length-1;i++){
  ck(`${DIFF[i][0]} ↔ ${DIFF[i+1][0]} 相邻可区分`, dE(DIFF[i][1],DIFF[i+1][1])>=25,
    'ΔE '+dE(DIFF[i][1],DIFF[i+1][1]).toFixed(1));
}

/* ---------- v1201.11 新增：积分榜行底色 ---------- */
console.log('\n【积分榜区域底色：墨字要压得住，且不能和描边色混】');
const ZONEUP=pick('zone-up'), ZONEDN=pick('zone-down'), SUN=pick('sun');
ck('升级行底色存在（--zone-up）', !!ZONEUP, ZONEUP);
ck('降级行底色存在（--zone-down）', !!ZONEDN, ZONEDN);
/* 表内正文 11.5px，属 small text，标准不降 */
ck('升级行：墨字 on 绿底', cr(INK,ZONEUP)>=4.5, cr(INK,ZONEUP).toFixed(2)+':1');
ck('降级行：墨字 on 红底', cr(INK,ZONEDN)>=4.5, cr(INK,ZONEDN).toFixed(2)+':1');
/* 主队黄：既要有足够对比，又不能和"降级红"撞成一片 */
ck('主队：墨字 on 黄底', cr(INK,SUN)>=4.5, cr(INK,SUN).toFixed(2)+':1');
/* 区域底色必须浅到不会和 --grass / --comic-red 这两支"描边/强调"色混淆：
   区域是"范围"，描边是"界线"，两者语义不同就不能看起来一样。 */
ck('绿区域底色与 --grass 描边色分得开（≥1.8:1）',
  cr(pick('grass'),ZONEUP)>=1.8, cr(pick('grass'),ZONEUP).toFixed(2)+':1');
ck('红区域底色与 --comic-red 描边色分得开（≥1.8:1）',
  cr(pick('comic-red'),ZONEDN)>=1.8, cr(pick('comic-red'),ZONEDN).toFixed(2)+':1');
/* 绿区 / 红区 / 主队黄 三者互不相混 */
ck('绿区 ↔ 红区 可区分', dE(ZONEUP,ZONEDN)>=25, 'ΔE '+dE(ZONEUP,ZONEDN).toFixed(1));
ck('绿区 ↔ 主队黄 可区分', dE(ZONEUP,SUN)>=25, 'ΔE '+dE(ZONEUP,SUN).toFixed(1));
ck('红区 ↔ 主队黄 可区分', dE(ZONEDN,SUN)>=25, 'ΔE '+dE(ZONEDN,SUN).toFixed(1));
/* 区域底色要比表格纸白"成条"，否则看不出是色带 */
ck('绿区与纸白成条（ΔE ≥ 8）', dE(ZONEUP,pick('paper'))>=8, 'ΔE '+dE(ZONEUP,pick('paper')).toFixed(1));
ck('红区与纸白成条（ΔE ≥ 8）', dE(ZONEDN,pick('paper'))>=8, 'ΔE '+dE(ZONEDN,pick('paper')).toFixed(1));

console.log('\n【比分徽章：墨底白字压在各类结果框上】');
const BADGE=[['自己进球(金)','sun'],['自己助攻(绿)','lime'],['队友进球(青)','cyan'],
  ['对手进球(红)','#d63447'],['关键失败(紫)','grape']];
for(const [n,c] of BADGE){
  const bg=res(c);
  /* 徽章自己带 2px 白描边，所以不用和底色比，只要确认底色足够亮、
     白描边能从底色里"剪"出来 */
  ck(`${n}：底色与白描边分得开`, cr('#ffffff',bg)>=1.4||dE('#ffffff',bg)>=20,
    'ΔE '+dE('#ffffff',bg).toFixed(1));
}

/* ---------- v1201.12 新增：集团胶囊四档 ---------- */
console.log('\n【集团胶囊四档：白字可读 + 四档互不混淆】');
/* 这四色写在 CSS 的 .lg-band[data-band="..."] 规则里，不在 :root；
   直接从源码抓，避免脚本里抄第二份 */
const BANDS={};
for(const m of css.matchAll(/\[data-band="(title|upper|safe|releg)"\](?:::before)?\s*\{background:(#[0-9a-f]{6})\}/g))
  BANDS[m[1]]=m[2];
const BAND_NAME={title:'争冠集团',upper:'中上游',safe:'保级无忧',releg:'力争保级'};
const BAND_ORDER=['title','upper','safe','releg'];

ck('四档底色都能从 CSS 里读到', BAND_ORDER.every(k=>!!BANDS[k]), JSON.stringify(BANDS));

for(const k of BAND_ORDER){
  const c=BANDS[k]; if(!c) continue;
  /* 胶囊字号 9.5px，属 small text，4.5:1 不能降 */
  ck(BAND_NAME[k]+' 白字 on '+c, cr(c,WHITE)>=4.5, cr(c,WHITE).toFixed(2)+':1');
  /* 胶囊压在纸白格上，本身也要能从格底里"长"出来 */
  ck(BAND_NAME[k]+' 与纸白格底成块（ΔE ≥ 25）',
    dE(c,pick('paper'))>=25, 'ΔE '+dE(c,pick('paper')).toFixed(1));
}

/* 四档两两可区分 —— 玩家要"属于哪个集团"，四档读不出差别就白做了 */
console.log('\n【四档两两 ΔE（≥ 25）】');
for(let i=0;i<BAND_ORDER.length;i++)for(let j=i+1;j<BAND_ORDER.length;j++){
  const a=BAND_ORDER[i], b=BAND_ORDER[j];
  if(!BANDS[a]||!BANDS[b]) continue;
  const d=dE(BANDS[a],BANDS[b]);
  ck(BAND_NAME[a]+' ↔ '+BAND_NAME[b], d>=25, 'ΔE '+d.toFixed(1));
}

/* 不能和既有语义色撞车：六格底色 / 升降级 zone / 主队黄 / 结果框五色 */
console.log('\n【集团四档不与既有语义色撞车（ΔE ≥ 25）】');
const EXISTING=[['属性格','#2a4d8f'],['训练格',pick('pop')],['现状格',INK],
  ['数据格',pick('grass-d')],['赛程格','#5b2fa8'],['积分榜纸白',pick('paper')],
  ['升级区',ZONEUP],['降级区',ZONEDN],['主队黄',SUN],
  ['进球金',pick('sun')],['助攻绿',pick('lime')],['队友青',pick('cyan')],
  ['关键失败紫',pick('grape')]];
for(const k of BAND_ORDER){
  const c=BANDS[k]; if(!c) continue;
  const collisions=EXISTING.filter(([n,v])=>v&&dE(c,v)<25).map(([n,v])=>n+'(ΔE'+dE(c,v).toFixed(0)+')');
  ck(BAND_NAME[k]+' 无撞色', collisions.length===0, collisions.join(', ')||'无');
}

/* L* 分布：四档应该落在相近的明度带上（"色系统一"），
   不能一档亮得像高亮、一档暗得看不见 */
console.log('\n【四档 L* 跨度（应 ≤ 12，属同一明度带）】');
const Ls=BAND_ORDER.filter(k=>BANDS[k]).map(k=>lab(BANDS[k])[0]);
ck('L* 极差 ≤ 12', Math.max(...Ls)-Math.min(...Ls)<=12,
  'L* '+Ls.map(v=>v.toFixed(0)).join(' / ')+'  极差 '+(Math.max(...Ls)-Math.min(...Ls)).toFixed(1));

console.log('\n'+'='.repeat(46));
console.log('  '+pass+' 通过 ／ '+fail+' 失败');
console.log('='.repeat(46));
process.exit(fail?1:0);
