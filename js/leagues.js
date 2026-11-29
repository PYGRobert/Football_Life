/* ============================================================
   五级联赛数据（英格兰）
   ------------------------------------------------------------
   每支球队只需要 CA：攻防强度由 CA 推导（见 docs/league-model.md）
     攻 = 1 + z×0.26 ，防 = 1 − z×0.20 ，z = (CA − 联赛均值) / 标准差
   CA 为按现实强弱的估值（FM 风格 1~200），并非官方数据；
   将来若拿到真实 CA 表，直接替换本文件的 ca 字段即可。
   ============================================================ */
const LEAGUE_TIERS = [
  { id:1, name:'Premier League', mean:205, sd:16, clubs:[
    { name:'Liverpool', ca:233, style:'press' },
    { name:'Arsenal', ca:231, style:'control' },
    { name:'Manchester City', ca:230, style:'control' },
    { name:'Chelsea', ca:223, style:'control' },
    { name:'Newcastle', ca:220, style:'press' },
    { name:'Aston Villa', ca:219, style:'direct' },
    { name:'Tottenham', ca:217, style:'press' },
    { name:'Manchester United', ca:215, style:'direct' },
    { name:'Brighton', ca:210, style:'control' },
    { name:'Bournemouth', ca:207, style:'press' },
    { name:'Crystal Palace', ca:205, style:'lowblock' },
    { name:'Brentford', ca:203, style:'direct' },
    { name:'Fulham', ca:200, style:'balanced' },
    { name:'Everton', ca:198, style:'lowblock' },
    { name:'West Ham', ca:196, style:'lowblock' },
    { name:'Nottingham Forest', ca:194, style:'direct' },
    { name:'Wolves', ca:191, style:'lowblock' },
    { name:'Leeds', ca:188, style:'press' },
    { name:'Burnley', ca:185, style:'control' },
    { name:'Sunderland', ca:182, style:'lowblock' },
  ]},
  { id:2, name:'Championship', mean:180, sd:14, clubs:[
    { name:'Leicester City', ca:202, style:'control' },
    { name:'Ipswich Town', ca:199, style:'direct' },
    { name:'Southampton', ca:198, style:'control' },
    { name:'Sheffield United', ca:195, style:'direct' },
    { name:'Middlesbrough', ca:192, style:'control' },
    { name:'Coventry City', ca:190, style:'press' },
    { name:'West Bromwich', ca:188, style:'balanced' },
    { name:'Norwich City', ca:186, style:'control' },
    { name:'Watford', ca:184, style:'direct' },
    { name:'Bristol City', ca:181, style:'press' },
    { name:'Millwall', ca:179, style:'lowblock' },
    { name:'Preston', ca:178, style:'lowblock' },
    { name:'Queens Park Rangers', ca:176, style:'balanced' },
    { name:'Swansea City', ca:174, style:'control' },
    { name:'Stoke City', ca:172, style:'direct' },
    { name:'Cardiff City', ca:171, style:'lowblock' },
    { name:'Hull City', ca:169, style:'balanced' },
    { name:'Oxford United', ca:167, style:'press' },
    { name:'Portsmouth', ca:164, style:'direct' },
    { name:'Derby County', ca:161, style:'lowblock' },
  ]},
  { id:3, name:'League One', mean:155, sd:12, clubs:[
    { name:'Birmingham City', ca:174, style:'direct' },
    { name:'Wrexham', ca:171, style:'direct' },
    { name:'Huddersfield', ca:168, style:'balanced' },
    { name:'Bolton Wanderers', ca:166, style:'control' },
    { name:'Stockport County', ca:163, style:'press' },
    { name:'Charlton Athletic', ca:162, style:'balanced' },
    { name:'Leyton Orient', ca:160, style:'control' },
    { name:'Reading', ca:158, style:'control' },
    { name:'Barnsley', ca:156, style:'press' },
    { name:'Lincoln City', ca:154, style:'direct' },
    { name:'Blackpool', ca:153, style:'balanced' },
    { name:'Stevenage', ca:151, style:'lowblock' },
    { name:'Wycombe Wanderers', ca:150, style:'lowblock' },
    { name:'Peterborough', ca:148, style:'control' },
    { name:'Burton Albion', ca:147, style:'lowblock' },
    { name:'Rotherham United', ca:145, style:'direct' },
    { name:'Wigan Athletic', ca:144, style:'balanced' },
    { name:'Northampton', ca:142, style:'lowblock' },
    { name:'Mansfield Town', ca:139, style:'direct' },
    { name:'Exeter City', ca:137, style:'control' },
  ]},
  { id:4, name:'League Two', mean:132, sd:10, clubs:[
    { name:'Chesterfield', ca:148, style:'control' },
    { name:'Walsall', ca:146, style:'press' },
    { name:'Port Vale', ca:143, style:'direct' },
    { name:'Doncaster Rovers', ca:141, style:'balanced' },
    { name:'Notts County', ca:139, style:'control' },
    { name:'Bradford City', ca:138, style:'direct' },
    { name:'AFC Wimbledon', ca:136, style:'lowblock' },
    { name:'Salford City', ca:134, style:'balanced' },
    { name:'Grimsby Town', ca:132, style:'direct' },
    { name:'Crewe Alexandra', ca:131, style:'control' },
    { name:'Colchester United', ca:130, style:'balanced' },
    { name:'Swindon Town', ca:128, style:'control' },
    { name:'Tranmere Rovers', ca:127, style:'lowblock' },
    { name:'Accrington Stanley', ca:126, style:'lowblock' },
    { name:'Harrogate Town', ca:124, style:'balanced' },
    { name:'Morecambe', ca:122, style:'lowblock' },
    { name:'Newport County', ca:121, style:'direct' },
    { name:'Cheltenham Town', ca:120, style:'balanced' },
    { name:'Barrow', ca:118, style:'lowblock' },
    { name:'Gillingham', ca:116, style:'lowblock' },
  ]},
  { id:5, name:'National League', mean:112, sd:8, clubs:[
    { name:'Barnet', ca:124, style:'direct' },
    { name:'York City', ca:122, style:'press' },
    { name:'Forest Green', ca:120, style:'control' },
    { name:'Oldham Athletic', ca:119, style:'direct' },
    { name:'Southend United', ca:117, style:'balanced' },
    { name:'Rochdale', ca:116, style:'control' },
    { name:'Gateshead', ca:114, style:'press' },
    { name:'Altrincham', ca:113, style:'control' },
    { name:'FC Halifax Town', ca:112, style:'lowblock' },
    { name:'Solihull Moors', ca:110, style:'direct' },
    { name:'Eastleigh', ca:109, style:'lowblock' },
    { name:'Boreham Wood', ca:108, style:'lowblock' },
    { name:'Wealdstone', ca:107, style:'balanced' },
    { name:'Dagenham & Redbridge', ca:106, style:'direct' },
    { name:'Braintree Town', ca:104, style:'lowblock' },
    { name:'Maidenhead United', ca:103, style:'balanced' },
    { name:'Woking', ca:102, style:'lowblock' },
    { name:'Sutton United', ca:101, style:'direct' },
    { name:'Tamworth', ca:100, style:'lowblock' },
    { name:'Truro City', ca:98, style:'balanced' },
  ]},
];

/* CA → 攻防强度（联赛内归一化，保证平均攻/防 = 1） */
const CA_ATK_RATE = 0.26, CA_DEF_RATE = 0.20;

function leagueStrength(tierId){
  const t = LEAGUE_TIERS.find(x => x.id === +tierId);
  if (!t) return [];
  const raw = t.clubs.map(c => {
    const z = (c.ca - t.mean) / t.sd;
    return { name: c.name, ca: c.ca, style: c.style,
      atk: 1 + z * CA_ATK_RATE, def: 1 - z * CA_DEF_RATE, z };
  });
  const ma = raw.reduce((s,x)=>s+x.atk,0)/raw.length;
  const md = raw.reduce((s,x)=>s+x.def,0)/raw.length;
  return raw.map(x => ({ ...x, atk: x.atk/ma, def: x.def/md, strength: (x.atk/ma)/(x.def/md) }));
}

