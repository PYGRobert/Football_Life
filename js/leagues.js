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
    { name:'利物浦', en:'Liverpool', ca:233, style:'press' },
    { name:'阿森纳', en:'Arsenal', ca:231, style:'control' },
    { name:'曼城', en:'Manchester City', ca:230, style:'control' },
    { name:'切尔西', en:'Chelsea', ca:223, style:'control' },
    { name:'纽卡斯尔', en:'Newcastle', ca:220, style:'press' },
    { name:'阿斯顿维拉', en:'Aston Villa', ca:219, style:'direct' },
    { name:'托特纳姆热刺', en:'Tottenham', ca:217, style:'press' },
    { name:'曼联', en:'Manchester United', ca:215, style:'direct' },
    { name:'布莱顿', en:'Brighton', ca:210, style:'control' },
    { name:'伯恩茅斯', en:'Bournemouth', ca:207, style:'press' },
    { name:'水晶宫', en:'Crystal Palace', ca:205, style:'lowblock' },
    { name:'布伦特福德', en:'Brentford', ca:203, style:'direct' },
    { name:'富勒姆', en:'Fulham', ca:200, style:'balanced' },
    { name:'埃弗顿', en:'Everton', ca:198, style:'lowblock' },
    { name:'西汉姆联', en:'West Ham', ca:196, style:'lowblock' },
    { name:'诺丁汉森林', en:'Nottingham Forest', ca:194, style:'direct' },
    { name:'狼队', en:'Wolves', ca:191, style:'lowblock' },
    { name:'利兹联', en:'Leeds', ca:188, style:'press' },
    { name:'伯恩利', en:'Burnley', ca:185, style:'control' },
    { name:'桑德兰', en:'Sunderland', ca:182, style:'lowblock' },
  ]},
  { id:2, name:'Championship', mean:180, sd:14, clubs:[
    { name:'莱斯特城', en:'Leicester City', ca:202, style:'control' },
    { name:'伊普斯维奇', en:'Ipswich Town', ca:199, style:'direct' },
    { name:'南安普顿', en:'Southampton', ca:198, style:'control' },
    { name:'谢菲尔德联', en:'Sheffield United', ca:195, style:'direct' },
    { name:'米德尔斯堡', en:'Middlesbrough', ca:192, style:'control' },
    { name:'考文垂', en:'Coventry City', ca:190, style:'press' },
    { name:'西布罗姆维奇', en:'West Bromwich', ca:188, style:'balanced' },
    { name:'诺维奇', en:'Norwich City', ca:186, style:'control' },
    { name:'沃特福德', en:'Watford', ca:184, style:'direct' },
    { name:'布里斯托尔城', en:'Bristol City', ca:181, style:'press' },
    { name:'米尔沃尔', en:'Millwall', ca:179, style:'lowblock' },
    { name:'普雷斯顿', en:'Preston', ca:178, style:'lowblock' },
    { name:'女王公园巡游者', en:'Queens Park Rangers', ca:176, style:'balanced' },
    { name:'斯旺西', en:'Swansea City', ca:174, style:'control' },
    { name:'斯托克城', en:'Stoke City', ca:172, style:'direct' },
    { name:'卡迪夫城', en:'Cardiff City', ca:171, style:'lowblock' },
    { name:'赫尔城', en:'Hull City', ca:169, style:'balanced' },
    { name:'牛津联', en:'Oxford United', ca:167, style:'press' },
    { name:'朴茨茅斯', en:'Portsmouth', ca:164, style:'direct' },
    { name:'德比郡', en:'Derby County', ca:161, style:'lowblock' },
  ]},
  { id:3, name:'League One', mean:155, sd:12, clubs:[
    { name:'伯明翰', en:'Birmingham City', ca:174, style:'direct' },
    { name:'雷克瑟姆', en:'Wrexham', ca:171, style:'direct' },
    { name:'哈德斯菲尔德', en:'Huddersfield', ca:168, style:'balanced' },
    { name:'博尔顿', en:'Bolton Wanderers', ca:166, style:'control' },
    { name:'斯托克波特', en:'Stockport County', ca:163, style:'press' },
    { name:'查尔顿', en:'Charlton Athletic', ca:162, style:'balanced' },
    { name:'莱顿东方', en:'Leyton Orient', ca:160, style:'control' },
    { name:'雷丁', en:'Reading', ca:158, style:'control' },
    { name:'巴恩斯利', en:'Barnsley', ca:156, style:'press' },
    { name:'林肯城', en:'Lincoln City', ca:154, style:'direct' },
    { name:'布莱克浦', en:'Blackpool', ca:153, style:'balanced' },
    { name:'斯蒂夫尼奇', en:'Stevenage', ca:151, style:'lowblock' },
    { name:'威科姆', en:'Wycombe Wanderers', ca:150, style:'lowblock' },
    { name:'彼得堡联', en:'Peterborough', ca:148, style:'control' },
    { name:'伯顿', en:'Burton Albion', ca:147, style:'lowblock' },
    { name:'罗瑟汉姆', en:'Rotherham United', ca:145, style:'direct' },
    { name:'维冈竞技', en:'Wigan Athletic', ca:144, style:'balanced' },
    { name:'北安普顿', en:'Northampton', ca:142, style:'lowblock' },
    { name:'曼斯菲尔德', en:'Mansfield Town', ca:139, style:'direct' },
    { name:'埃克塞特城', en:'Exeter City', ca:137, style:'control' },
  ]},
  { id:4, name:'League Two', mean:132, sd:10, clubs:[
    { name:'切斯特菲尔德', en:'Chesterfield', ca:148, style:'control' },
    { name:'沃尔索尔', en:'Walsall', ca:146, style:'press' },
    { name:'维尔港', en:'Port Vale', ca:143, style:'direct' },
    { name:'唐卡斯特', en:'Doncaster Rovers', ca:141, style:'balanced' },
    { name:'诺茨郡', en:'Notts County', ca:139, style:'control' },
    { name:'布拉德福德', en:'Bradford City', ca:138, style:'direct' },
    { name:'AFC温布尔登', en:'AFC Wimbledon', ca:136, style:'lowblock' },
    { name:'索尔福德城', en:'Salford City', ca:134, style:'balanced' },
    { name:'格林斯比', en:'Grimsby Town', ca:132, style:'direct' },
    { name:'克鲁', en:'Crewe Alexandra', ca:131, style:'control' },
    { name:'科尔切斯特联', en:'Colchester United', ca:130, style:'balanced' },
    { name:'斯温登', en:'Swindon Town', ca:128, style:'control' },
    { name:'特兰米尔', en:'Tranmere Rovers', ca:127, style:'lowblock' },
    { name:'阿克灵顿', en:'Accrington Stanley', ca:126, style:'lowblock' },
    { name:'哈罗盖特', en:'Harrogate Town', ca:124, style:'balanced' },
    { name:'莫克姆', en:'Morecambe', ca:122, style:'lowblock' },
    { name:'纽波特', en:'Newport County', ca:121, style:'direct' },
    { name:'切尔滕纳姆', en:'Cheltenham Town', ca:120, style:'balanced' },
    { name:'巴罗', en:'Barrow', ca:118, style:'lowblock' },
    { name:'吉灵汉姆', en:'Gillingham', ca:116, style:'lowblock' },
  ]},
  { id:5, name:'National League', mean:112, sd:8, clubs:[
    { name:'巴尼特', en:'Barnet', ca:124, style:'direct' },
    { name:'约克城', en:'York City', ca:122, style:'press' },
    { name:'森林绿', en:'Forest Green', ca:120, style:'control' },
    { name:'奥尔德姆', en:'Oldham Athletic', ca:119, style:'direct' },
    { name:'绍森德联', en:'Southend United', ca:117, style:'balanced' },
    { name:'罗奇代尔', en:'Rochdale', ca:116, style:'control' },
    { name:'盖茨黑德', en:'Gateshead', ca:114, style:'press' },
    { name:'奥尔特灵厄姆', en:'Altrincham', ca:113, style:'control' },
    { name:'哈利法克斯', en:'FC Halifax Town', ca:112, style:'lowblock' },
    { name:'索利赫尔', en:'Solihull Moors', ca:110, style:'direct' },
    { name:'伊斯特利', en:'Eastleigh', ca:109, style:'lowblock' },
    { name:'博勒姆伍德', en:'Boreham Wood', ca:108, style:'lowblock' },
    { name:'韦尔德斯通', en:'Wealdstone', ca:107, style:'balanced' },
    { name:'达根汉姆', en:'Dagenham & Redbridge', ca:106, style:'direct' },
    { name:'布伦特里', en:'Braintree Town', ca:104, style:'lowblock' },
    { name:'梅登黑德', en:'Maidenhead United', ca:103, style:'balanced' },
    { name:'沃金', en:'Woking', ca:102, style:'lowblock' },
    { name:'萨顿联', en:'Sutton United', ca:101, style:'direct' },
    { name:'塔姆沃思', en:'Tamworth', ca:100, style:'lowblock' },
    { name:'特鲁罗城', en:'Truro City', ca:98, style:'balanced' },
  ]},
];

/* CA → 攻防强度（联赛内归一化，保证平均攻/防 = 1） */
const CA_ATK_RATE = 0.26, CA_DEF_RATE = 0.20;

function leagueStrength(tierId){
  const t = LEAGUE_TIERS.find(x => x.id === +tierId);
  if (!t) return [];
  const raw = t.clubs.map(c => {
    /* z 截断在 ±2.0：避免榜首以 2.3+ 个标准差的强度碾压全联赛
       （当前 100 队里最大 z 约 1.75，这层保险是为后续换 CA 表准备的） */
    const z = Math.max(-2, Math.min(2, (c.ca - t.mean) / t.sd));
    return { name: c.name, ca: c.ca, style: c.style,
      atk: 1 + z * CA_ATK_RATE, def: 1 - z * CA_DEF_RATE, z };
  });
  const ma = raw.reduce((s,x)=>s+x.atk,0)/raw.length;
  const md = raw.reduce((s,x)=>s+x.def,0)/raw.length;
  return raw.map(x => ({ ...x, atk: x.atk/ma, def: x.def/md, strength: (x.atk/ma)/(x.def/md) }));
}

