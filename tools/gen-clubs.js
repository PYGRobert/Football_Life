/* ============================================================
   英格兰五级联赛 · CA 表生成器
   ------------------------------------------------------------
   思路：CA 不直接取 Elo（跨级别 Elo 压缩严重），而是
     · 级别之间：由联赛平均 CA 决定（PL 195 / CH 172 / L1 150 / L2 128 / NL 108）
     · 级别内部：由「预期名次」换算成正态分位，再乘标准差
   英超排序用公开 Elo（2026-11）校对过，其余级别按近年战绩与阵容估。
   输出：可直接粘进 data.js 的数组。
   ============================================================ */
const TIERS = [
  { tier:1, name:'Premier League',      mean:195, sd:14, clubs:[
    ['Arsenal',1],['Manchester City',2],['Liverpool',3],['Bournemouth',4],['Brighton',5],
    ['Aston Villa',6],['Brentford',7],['Leeds United',8],['Chelsea',9],['Newcastle',10],
    ['Everton',11],['Manchester United',12],['Tottenham',13],['Nottingham Forest',14],
    ['Fulham',15],['Crystal Palace',16],['Sunderland',17],['Coventry City',18],
    ['Ipswich Town',19],['Hull City',20]
  ]},
  { tier:2, name:'Championship',        mean:172, sd:12, clubs:[
    ['West Ham United',1],['Southampton',2],['Wolverhampton',3],['Middlesbrough',4],
    ['Birmingham City',5],['West Bromwich Albion',6],['Norwich City',7],['Wrexham',8],
    ['Sheffield United',9],['Swansea City',10],['Burnley',11],['Queens Park Rangers',12],
    ['Stoke City',13],['Portsmouth',14],['Millwall',15],['Blackburn Rovers',16],
    ['Lincoln City',17],['Cardiff City',18],['Bolton Wanderers',19],['Bristol City',20]
  ]},
  { tier:3, name:'League One',          mean:150, sd:11, clubs:[
    ['Luton Town',1],['Stockport County',2],['Huddersfield Town',3],['Bradford City',4],
    ['Leicester City',5],['Oxford United',6],['Reading',7],['Stevenage',8],
    ['Plymouth Argyle',9],['Wycombe Wanderers',10],['Milton Keynes Dons',11],
    ['Charlton Athletic',12],['Derby County',13],['Preston North End',14],
    ['Barnsley',15],['Blackpool',16],['Wigan Athletic',17],['Peterborough United',18],
    ['Rotherham United',19],['Burton Albion',20]
  ]},
  { tier:4, name:'League Two',          mean:128, sd:10, clubs:[
    ['Barnet',1],['York City',2],['Doncaster Rovers',3],['Port Vale',4],
    ['Notts County',5],['Walsall',6],['AFC Wimbledon',7],['Grimsby Town',8],
    ['Salford City',9],['Crewe Alexandra',10],['Chesterfield',11],['Colchester United',12],
    ['Swindon Town',13],['Fleetwood Town',14],['Tranmere Rovers',15],['Accrington Stanley',16],
    ['Harrogate Town',17],['Newport County',18],['Morecambe',19],['Carlisle United',20]
  ]},
  { tier:5, name:'National League',     mean:108, sd:8, clubs:[
    ['Boreham Wood',1],['Southend United',2],['Forest Green Rovers',3],['Altrincham',4],
    ['FC Halifax Town',5],['Solihull Moors',6],['Aldershot Town',7],['Hartlepool United',8],
    ['Yeovil Town',9],['Woking',10],['Sutton United',11],['Dagenham & Redbridge',12],
    ['Maidenhead United',13],['Wealdstone',14],['Braintree Town',15],['Tamworth',16],
    ['Needham Market',17],['Aveley',18],['Hornchurch',19],['Dover Athletic',20]
  ]}
];

/* 名次 → 正态分位（1 名最强） */
function zFor(rank, n){
  const p = 1 - (rank - 0.5) / n;      // 第 1 名 → 0.975
  /* 逆正态（Abramowitz-Stegun 近似） */
  const a=[-3.969683028665376e+01,2.209460984245205e+02,-2.759285104469687e+02,
           1.383577518672690e+02,-3.066479806614716e+01,2.506628277459239e+00];
  const b=[-5.447609879822406e+01,1.615858368580409e+02,-1.556989798598866e+02,
           6.680131188771972e+01,-1.328068155288572e+01];
  const c=[-7.784894002430293e-03,-3.223964580411365e-01,-2.400758277161838e+00,
           -2.549732539343734e+00,4.374664141464968e+00,2.938163982698783e+00];
  const d=[7.784695709041462e-03,3.224671290700398e-01,2.445134137142996e+00,
           3.754408661907416e+00];
  let q, r;
  if (p < 0.02425){ q=Math.sqrt(-2*Math.log(p));
    return (((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) /
           ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  if (p > 1-0.02425){ q=Math.sqrt(-2*Math.log(1-p));
    return -(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5]) /
            ((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1); }
  q=p-0.5; r=q*q;
  return (((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q /
         (((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
}

/* 风格按球队气质分配（可后续手工微调） */
const STYLE_BY_RANK = ['control','press','control','press','control','direct','press','direct',
  'control','direct','lowblock','balanced','press','lowblock','balanced','lowblock','lowblock',
  'direct','lowblock','lowblock'];
const STYLE_BY_RANK_WEAK = ['lowblock','lowblock','direct','lowblock','balanced','lowblock',
  'direct','lowblock','lowblock','balanced','direct','lowblock','lowblock','direct','lowblock',
  'lowblock','direct','lowblock','lowblock','lowblock'];

const out=[];
TIERS.forEach(t=>{
  const n=t.clubs.length;
  t.clubs.forEach(([name,rank])=>{
    const z=zFor(rank,n);
    const ca=Math.round(t.mean + z*t.sd);
    const style=(rank<=10?STYLE_BY_RANK:STYLE_BY_RANK_WEAK)[rank-1]||'balanced';
    out.push({tier:t.tier, league:t.name, name, rank, ca, style});
  });
});

require('fs').writeFileSync(__dirname+'/clubs.json', JSON.stringify(out,null,1));

/* 打印：每级别的 CA 分布 + 一段可直接替换的 JS 表 */
TIERS.forEach(t=>{
  const rows=out.filter(c=>c.tier===t.tier);
  const cas=rows.map(c=>c.ca);
  console.log(`${t.name}（均值设定 ${t.mean}±${t.sd}）`);
  console.log(`  CA 范围 ${Math.min(...cas)} ~ ${Math.max(...cas)}，实算均值 ${(cas.reduce((a,b)=>a+b,0)/cas.length).toFixed(1)}`);
});

console.log('\n// ---- 可直接粘进 data.js 的 CA 表 ----');
console.log('const CLUB_CA = {');
TIERS.forEach(t=>{
  const rows=out.filter(c=>c.tier===t.tier).map(c=>`    ['${c.name}', ${c.ca}, '${c.style}']`);
  console.log(`  ${t.tier}: [   // ${t.name}`);
  console.log(rows.join(',\n'));
  console.log('  ],');
});
console.log('};');
