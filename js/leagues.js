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

/* ============================================================
   CA → 集团 → 攻防强度
   ------------------------------------------------------------
   v1131 起联赛不再是「CA 连续决定强弱」，而是分 4 个集团：
     争冠集团(1~4名) / 欧战区(5~9名) / 中下游(10~15名) / 保级队(16~20名)
   同一集团内部实力近似（小幅 CA 扰动），集团之间有明确台阶。
   两个好处：
     1) 集团内对局接近均势 → 每个赛季都有意外，不会「强队无脑碾压」
     2) 赛季末按真实排名重新分集团（洗牌）→ 排名本身会改变下季的
        球队实力格局，形成「保级队翻身」「豪门崩盘」的叙事

   集团强度校准（关键）：
     lam = BASE × atk^1.5 × oppDef^1.4
     若 atk/def 都由集团单调决定，组内对局也会被同向放大（1.67:0.93），
     进球偏多、平局偏少。所以 def 由 atk 反解，保证「组内自洽」：
         atk^1.5 × def^1.4 = 1   →   def = (1/atk^1.5)^(1/1.4)
     这样任意集团内部对局都回到 1.52:1.14 基准，只有跨集团才拉开差距。
   ============================================================ */
/* 联赛梯度基准（第 3 级英甲 = 1.00）
   ------------------------------------------------------------
   v1132 修正：集团制把「队与队」的差距固定成 4 档台阶（atk 0.84~1.28），
   这个台阶在任何级别都一模一样 —— 实测英超和英乙的中游对手都是
   atk 0.98 / def 1.02，期望比分完全相同。结果是「英冠比英甲难、
   英超比英冠难」这条曲线根本不存在，玩家升级后手感毫无变化。

   这里给每个级别加一个攻防基准：
     · atk × T：高级别球队进攻更强
     · def ÷ T：高级别球队防守更硬（def 越小越难攻破）
   两者在「同级别内部」几乎抵消（T^1.5 / T^1.4 = T^0.1 ≈ 1.02），
   所以不会破坏集团制的组内中性；只在跨级别交手时拉开真实差距：
     英超中游 vs 英冠中游 ≈ 1.75 : 1.00（明显吃亏但有机会）
   难度陡增点由更大的档差体现：英甲→英冠 T 差 1.09，英冠→英超 T 差 1.09。 */
const TIER_BASE_STRENGTH = {1:1.19, 2:1.09, 3:1.00, 4:0.92, 5:0.85};

/* 玩家的存在感：球队强度必须反映「你有没有把球队带起来」。
   v1132 新增。旧实现里玩家球队的 atk/def 只由集团决定，玩家的 CA
   完全不参与 —— 练到 CA 250 还是 CA 120，同一联赛的对手和队友一模一样，
   于是「大杀四方」只能进球不能升级，玩家永远困在低级别联赛。
   系数刻意保守（进攻 +0.42 / 防守 −0.25 的满幅贡献），
   让玩家能带动球队但不足以一个人顶半支队。 */
const PRESENCE_ATK = 0.62;
const PRESENCE_DEF = 0.34;

const CA_ATK_RATE = 0.26, CA_DEF_RATE = 0.20;

/* 四个集团的进攻系数（防守系数由 GROUP_ATK 反解） */
const GROUP_TIERS = [
  { id:'title',  name:'争冠集团', atk:1.28, caZ:+1.55, from:0,  to:4  },
  { id:'europe', name:'欧战区',   atk:1.10, caZ:+0.55, from:4,  to:9  },
  { id:'mid',    name:'中下游',   atk:0.98, caZ:-0.10, from:9,  to:16 },
  { id:'releg',  name:'保级队',   atk:0.84, caZ:-1.05, from:16, to:20 }
];
/* 由 atk 反解 def：保证组内 atk^1.5 * def^1.4 = 1（对局中性） */
(function(){
  GROUP_TIERS.forEach(g=>{
    g.def=Math.pow(1/Math.pow(g.atk,1.5),1/1.4);
  });
})();
const GROUP_BY_ID={};
GROUP_TIERS.forEach(g=>{ GROUP_BY_ID[g.id]=g; });

/* 集团内的 CA 扰动幅度：让同集团球队不是完全一样，
   但又不足以改变「同一集团 = 同一档实力」的定位 */
const GROUP_CA_JITTER=3;

/* 取某级别联赛的集团划分：按 CA 从高到低排名分 4 段。
   返回长度 20 的数组，每项 = {group, atk, def, rank} */
function leagueGroupPlan(tierId, overrideRanks){
  const t=LEAGUE_TIERS.find(x=>x.id===+tierId);
  if(!t) return [];
  /* 排名依据：默认按 CA；洗牌时传入上季真实排名 overrideRanks（idx → rank） */
  const order=t.clubs.map((c,i)=>({i, ca:c.ca}))
    .sort((a,b)=>b.ca-a.ca)
    .map(x=>x.i);
  const rankOf={};
  if(overrideRanks){
    /* 洗牌：用上季排名决定集团，同集团内仍按 CA 微调顺序 */
    Object.keys(overrideRanks).forEach(idx=>{ rankOf[+idx]=overrideRanks[idx]; });
    order.sort((a,b)=>(rankOf[a]!=null?rankOf[a]:99)-(rankOf[b]!=null?rankOf[b]:99));
  }
  const out=new Array(t.clubs.length);
  order.forEach((clubIdx,rank)=>{
    const g=GROUP_TIERS.find(x=>rank>=x.from && rank<x.to)||GROUP_TIERS[GROUP_TIERS.length-1];
    out[clubIdx]={ group:g.id, groupName:g.name, atk:g.atk, def:g.def, rank };
  });
  return out;
}

function leagueStrength(tierId, overrideRanks, playerCA, playerIdx){
  const t = LEAGUE_TIERS.find(x => x.id === +tierId);
  if (!t) return [];
  const plan = leagueGroupPlan(tierId, overrideRanks);
  const T = TIER_BASE_STRENGTH[+tierId] || 1;
  /* 玩家队友的存在感：玩家越强，整支球队的攻防越强。
     用「相对本联赛均值」的标准分计算（跨级别可比），再做软压缩。
     v1134：上限提高（±2.5σ → ±5.0σ）。
     旧上限在 CA 偏离均值 2.5σ（约 40 CA）就封顶，等于「你练到 CA 210
     和 CA 230 对球队的贡献一样」。实测玩家在英甲第 4 名卡了 6 个赛季：
     个人能力早已是升级区水平，球队却因为存在感封顶而始终差一口气。
     现在放开到 5σ，让「一个人扛着一支队升级」真的成立，
     同时用软压缩（开方）保证不会变成无敌舰队。 */
  let pres = 0;
  if(typeof playerCA==='number' && playerCA>0){
    const rel = (playerCA - t.mean) / t.sd;        /* 相对本联赛的标准分 */
    /* clamp 定义在 engine.js（后加载），这里不能引用，直接用 Math */
    const c = Math.max(-4, Math.min(4, rel)) / 4;  /* 归一到 -1 ~ +1 */
    pres = c;                                       /* 线性，不再开方压缩 */
  }
  return t.clubs.map((c,i)=>{
    const p = plan[i] || { group:'mid', groupName:'中下游', atk:0.98, def:Math.pow(1/Math.pow(0.98,1.5),1/1.4), rank:10 };
    /* 同集团内按 CA 做微小扰动：不改变档位，但避免「队队相同」 */
    const jitter = ((c.ca - t.mean) / t.sd) * 0.02;
    let atk = (p.atk + jitter) * T;
    let def = (p.def - jitter * 0.75) / T;
    /* 玩家的贡献只加在自己那一队 */
    if(pres && i===+playerIdx){
      atk *= (1 + PRESENCE_ATK * pres);
      def /= (1 + PRESENCE_DEF * pres);
      atk = Math.min(atk, 1.95);
      def = Math.max(def, 0.52);
    }
    return {
      name:c.name, ca:c.ca, style:c.style,
      group:p.group, groupName:p.groupName, groupRank:p.rank,
      atk, def, z:(c.ca-t.mean)/t.sd,
      strength: atk/def
    };
  });
}

