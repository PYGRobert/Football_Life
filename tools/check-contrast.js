/* 结果框配色对比度核算（v1201.6）
   底色 + 字色必须满足 WCAG AA（正文 4.5:1，大字 3:1）。
   结果框文案 15px/800，属小字，按 4.5 要求。 */
function lum(hex){
  const h=hex.replace('#','');
  const v=h.length===3? h.split('').map(c=>c+c).join('') : h;
  const rgb=[0,2,4].map(i=>parseInt(v.slice(i,i+2),16)/255)
    .map(c=>c<=0.03928? c/12.92 : Math.pow((c+0.055)/1.055,2.4));
  return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
}
function ratio(a,b){
  const l1=lum(a), l2=lum(b);
  return (Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
}
const V={
  sun:'#ffd23f', lime:'#a3e635', cyan:'#00c2d1', cyanBg:'#dff6fb',
  cyanDeep:'#006c79', red:'#d63447', redD:'#d63447', pop:'#f07300',
  grape:'#7c3aed',
  ink:'#1b1b2f', ink2:'#4a5060', white:'#ffffff', muted:'#6b7280',
  bg:'#fdf6e3', grassBg:'#e8f5ee', grassDd:'#0a5c30',
};

const cases=[
  ['自己进球  .goal',        V.sun,  V.ink,   '墨字'],
  ['自己助攻  .assist',      V.lime, V.ink,   '墨字'],
  ['队友进球  .bg-scored',   V.cyan, V.ink,   '墨字'],
  ['对手进球  .bg-conceded', V.red,  V.white, '白字'],
  ['关键失败  .bad',         V.grape, V.white,'白字'],
  ['扑救      .save',        V.cyanBg, V.cyanDeep,'深青字'],
  ['关键防守  .block',       V.grassBg, V.grassDd,'深绿字'],
  ['射失      .bg-missed',   V.bg,   V.ink2,  'ink-2 字'],
  ['比分·队友 .gain',        V.cyan, V.ink,   '墨字'],
  ['比分·对手 .lost',        V.red,  V.white, '白字'],
];

console.log('结果框配色对比度（正文 15px，AA 需 ≥ 4.5）\n');
let bad=0, warn=0;
for(const [name,bgf,fgf,desc] of cases){
  const r=ratio(bgf,fgf);
  const tag = r>=4.5? 'AA 通过' : r>=3 ? '仅达大字' : '不足';
  if(r<4.5 && r>=3) warn++;
  if(r<3) bad++;
  console.log(
    `${name.padEnd(24)} ${bgf} on ${fgf}  ${r.toFixed(2).padStart(6)} : 1   ${tag}`);
}
console.log('');
if(bad) console.log(`✗ ${bad} 组连大字标准都不到`);
else if(warn) console.log(`△ ${warn} 组只达大字标准，可考虑加深字色`);
else console.log('✓ 全部达到 AA（4.5:1）');

/* 顺带核对：五个事件底色两两之间的色差，够不够「一眼分辨」 */
console.log('\n五个事件底色的两两色距（ΔE，越低越像）：');
const ev=[['金',V.sun],['绿',V.lime],['青',V.cyan],['红',V.red],['紫',V.grape]];
function lab(hex){
  const h=hex.replace('#','');
  let [r,g,b]=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)/255);
  [r,g,b]=[r,g,b].map(c=>c>0.04045?Math.pow((c+0.055)/1.055,2.4):c/12.92);
  let x=(r*0.4124+g*0.3576+b*0.1805)/0.95047;
  let y=(r*0.2126+g*0.7152+b*0.0722)/1.0;
  let z=(r*0.0193+g*0.1192+b*0.9505)/1.08883;
  const f=t=>t>0.008856?Math.cbrt(t):(7.787*t+16/116);
  [x,y,z]=[f(x),f(y),f(z)];
  return [116*y-16, 500*(x-y), 200*(y-z)];
}
let minE=Infinity, minPair='';
for(let i=0;i<ev.length;i++) for(let j=i+1;j<ev.length;j++){
  const a=lab(ev[i][1]), b=lab(ev[j][1]);
  const dE=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  console.log(`  ${ev[i][0]} ↔ ${ev[j][0]}   ΔE ${dE.toFixed(1)}`);
  if(dE<minE){ minE=dE; minPair=`${ev[i][0]} ↔ ${ev[j][0]}`; }
}
console.log(`\n最小色距：${minPair} ΔE ${minE.toFixed(1)}` +
  (minE>=25? '  （足够区分）' : '  （偏近，建议再拉开）'));
