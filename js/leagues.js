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
   德比表（1203.1 关键战设计）
   ------------------------------------------------------------
   真实同城/同地区死敌：只有两队同处一个级别时才会碰面，
   碰面即「德比战」—— 赛程打标、模拟赛季可在此停下。
   用队名（中文）配对，跨级别不生效（低级别碰不到英超队）。
   ============================================================ */
const DERBY_PAIRS=[
  ['利物浦','埃弗顿'],            /* 默西塞德德比 */
  ['曼联','曼城'],                /* 曼彻斯特德比 */
  ['阿森纳','托特纳姆热刺'],      /* 北伦敦德比 */
  ['切尔西','富勒姆'],            /* 西伦敦德比 */
  ['切尔西','布伦特福德'],        /* 西伦敦德比 */
  ['富勒姆','布伦特福德'],        /* 西伦敦德比 */
  ['西汉姆联','托特纳姆热刺'],    /* 伦敦德比 */
  ['纽卡斯尔','桑德兰'],          /* 泰恩-威尔德比 */
  ['阿斯顿维拉','伯明翰'],        /* 西米德兰兹德比（跨级别时不生效） */
  ['利兹联','曼联'],              /* 玫瑰德比 */
  ['诺丁汉森林','德比郡'],        /* 东米德兰兹德比 */
  ['莱斯特城','诺丁汉森林'],      /* 东米德兰兹德比 */
  ['谢菲尔德联','德比郡'],        /* 南约克郡德比 */
  ['南安普顿','朴茨茅斯'],        /* 南海岸德比 */
  ['布里斯托尔城','卡迪夫城'],    /* 塞文德比 */
  ['诺维奇','伊普斯维奇'],        /* 东盎格利亚德比 */
  ['女王公园巡游者','布伦特福德'],/* 西伦敦德比 */
  ['米尔沃尔','西汉姆联'],        /* 伦敦码头德比（跨级别时不生效） */
  ['博尔顿','维冈竞技'],          /* 大曼彻斯特德比 */
  ['斯托克城','维尔港'],          /* 斯塔福德郡德比 */
  ['诺茨郡','诺丁汉森林'],        /* 诺丁汉德比（跨级别时不生效） */
];
const DERBY_SET=(function(){
  const s={};
  DERBY_PAIRS.forEach(p=>{ s[p[0]+'|'+p[1]]=true; s[p[1]+'|'+p[0]]=true; });
  return s;
})();
function isDerby(a,b){ return !!(a&&b&&a!==b&&DERBY_SET[a+'|'+b]); }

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

/* ============================================================
   1203.6 · 球队与球员的「加权混合」实力模型
   ------------------------------------------------------------
   旧模型：atk = 集团基数 × (1 + PRESENCE_ATK × pres)
     结构性缺陷 —— 球员贡献是**乘在球队基数上**的。保级队基数低，
     乘数再大也翻不了身（0.84 × 1.38 = 1.16，刚够中游），于是
     「一个人把保级队带到争冠」在数学上不可能，玩家只能进球不能赢。

   新模型（用户设计）：一支有玩家的球队 = 两份加权混合
     effAtk = W_TEAM × 球队定位份额 + W_PLAYER × 球员发挥份额
   · 球队那份（W_TEAM≈0.62）：完全由集团定位决定（保级/中游/争冠），
     代表「其余 10 个人 + 教练 + 体系」的基本盘。
   · 球员那份（W_PLAYER≈0.38）：由**球员自身绝对质量**决定，
     与球队定位**无关** —— 这是关键。同一个 CA 240 的球员，
     放在保级队和放在争冠队，贡献的绝对值一样大。
     于是保级队 = 0.62×弱 + 0.38×强 → 真能被抬进争冠区。
   · 球员那份还带**每场波动**（见 playerFormRoll）：
     0.38 的权重可能只发挥出 0.20（强队也会输弱队），
     也可能发挥出 0.55（保级队被带到中游甚至争冠）。
     波动是「战绩不可预测」的来源，而不是靠给比分加噪声。

   量纲统一：球员份额必须换算到「与集团 atk 同一量纲」，
   且**跨级别可比** —— 不能用相对本联赛的标准分（那样全国联赛的
   5★ 会和英超 5★ 一样强，跨级杯赛立刻崩）。做法是把 CA 映射到
   「英超尺度上的等效集团强度」：CA 205（英超均值）→ 1.0 附近，
   CA 240 → 争冠级，CA 150 → 保级级。低级别球员 CA 天然低，
   所以其在高级别联赛里的球员份额自然就小。 */
/* 权重标定（1203.6，200 季扫描选定）：
   wp=0.38 → 5★ 只带动 3.0 名（够不到「中游→争冠」）
   wp=0.50 → 带动 3.8 名，全国联赛 5★ 从 6.8 名升到 5.4 名，
             且升班马仍稳在 11.7 名（现实感不破）
   wp=0.55 → 带动 4.3 名但收益递减，开始侵蚀球队基本盘
   取 0.50/0.50：一半靠球队定位，一半靠球员发挥。 */
const W_TEAM   = 0.50;   /* 球队定位权重（基本盘） */
const W_PLAYER = 0.50;   /* 球员发挥权重（可波动） */

/* 球员质量 → 等效进攻强度（与 GROUP_TIERS.atk 同量纲）。
   ------------------------------------------------------------
   关键：**相对所在联赛**衡量，而不是绝对 CA 锚点。
   踩过的坑（1203.6 初版）：用单一英超锚点（CA205→1.06）时，
     · 英超 5★ 只有 CA228 → 质量 1.218， barely 高于中游基数 1.174，带不动；
     · 全国联赛 5★ CA139 → 质量 0.680，**低于**球队基数 0.833，
       球星反而成了拖累 —— 完全反了。
   原因：CA 的绝对值在不同级别含义完全不同。全国联赛的 CA139
   就是当地的梅西，就该有争冠级贡献。

   正确做法：用「超出本联赛均值多少个标准差」定位球员在**当地**的档位，
   再映射到集团 atk 尺度。这样：
     · 任何级别的 5★ 都拿到争冠级球员份额（当地的统治者在当地就该统治）；
     · 跨级别可比性由**外层的级别基准 T** 保证 ——
       全国联赛的争冠份额 1.28 要乘 T=0.85，英超的乘 1.19，
       所以低级别球星去英超依然带不动（杯赛强弱不崩）。
   z 锚点对齐集团划分：releg z≈-1.05 / mid z≈-0.10 / europe z≈+0.55 / title z≈+1.55 */
const PLAYER_Q_ANCHORS = [
  {z:-2.5, atk:0.70},   /* 远低于联赛均值：占着核心位置反而拖累 */
  {z:-1.05,atk:0.84},   /* 保级队水准 */
  {z:-0.10,atk:0.98},   /* 中下游水准 */
  {z:+0.55,atk:1.10},   /* 欧战区水准 */
  {z:+1.55,atk:1.28},   /* 争冠集团水准 */
  {z:+3.0, atk:1.52}    /* 远超联赛（低级别天才）：一个人就是体系 */
];
function playerQualityAtkZ(z){
  const A=PLAYER_Q_ANCHORS;
  const v=(typeof z==='number')?z:0;
  if(v<=A[0].z) return A[0].atk;
  if(v>=A[A.length-1].z) return A[A.length-1].atk;
  for(let i=1;i<A.length;i++){
    if(v<=A[i].z){
      const t=(v-A[i-1].z)/(A[i].z-A[i-1].z);
      return A[i-1].atk+(A[i].atk-A[i-1].atk)*t;
    }
  }
  return A[A.length-1].atk;
}
/* 兼容旧签名：给绝对 CA + 级别，内部换算成当地 z */
function playerQualityAtk(ca,tierId){
  const t=LEAGUE_TIERS.find(x=>x.id===+(tierId||1));
  if(!t) return playerQualityAtkZ(0);
  return playerQualityAtkZ(((ca||0)-t.mean)/t.sd);
}
/* 防守侧：def 越小越硬。沿用集团口径 def = atk^(-1.5/1.4)，保持对局中性 */
function playerQualityDefZ(z){
  const q=playerQualityAtkZ(z);
  return Math.pow(1/Math.pow(q,1.5),1/1.4);
}
function playerQualityDef(ca,tierId){
  const t=LEAGUE_TIERS.find(x=>x.id===+(tierId||1));
  if(!t) return playerQualityDefZ(0);
  return playerQualityDefZ(((ca||0)-t.mean)/t.sd);
}

/* 兼容旧常量名（部分工具脚本仍引用）：不再参与乘法加成 */
const PRESENCE_ATK = W_PLAYER;
const PRESENCE_DEF = W_PLAYER;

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

/* clubBoost（1204.4，可选）= 话语权「要求补强」累计的班底 CA 点数（0~24）。
   只作用于**玩家所在队**的球队份额（baseAtk/baseDef）——
   你要求俱乐部买人，买的是你自己这支队的中轴线，不是整个联赛。
   1204.6 校准（用户反馈「引援 2-4 太少」）：
   旧版每点 +0.4%、单次 +2~4 点 ≈ +1% 进攻，而集团台阶
   （保级 0.84 → 中下游 0.98）相差 17%，一次引援杯水车薪。
   新版对标真实转会窗：升超球队买人，买的是「下一级别冠军队
   到本级别保级队」水平的球员 —— 跨级差 ≈ T(tier)/T(tier+1) ≈ +9%，
   一次成功引援应能把班底从保级档抬进中下游。
   幅度：每点 +1% 进攻 / −1% 失球倾向，单次 +4~8 点（+4%~8%），
   满额 24 点 ≈ +24%（保级队 → 欧战区的班底，约 3~4 个窗口的持续投入）。
   护栏：① 上限 24 点；② 每季自然流失 3 点（人会老、会被卖）；
   ③ 不动 W_TEAM/W_PLAYER 权重，混合模型总量纲不漂移；
   ④ 球员份额 plAtk/plDef 完全不动 —— 买人买的不是你自己。
   预览路径（示好列表 / 杯赛对手池）不传此参 → 0，既有基线完全不变。 */
const REINFORCE_ATK_PER_PT = 0.01;

/* ============================================================
   1205.0 P2a · 班底漂移（squadDrift，仅 drama/brutal）
   ------------------------------------------------------------
   问题：AI 队的 CA 是写死在 LEAGUE_TIERS 里的常量，一个生涯踢 18 季，
   利物浦永远 233、桑德兰永远 182。集团洗牌只改「集团归属」，
   同集团内部的基本盘一动不动 —— 足坛没有这种世界。

   做法：给每支 AI 队一个**持久化的 CA 偏移量**（G.squadShift[20]），
   每季推进时做一次「均值回归 + 随机游走」：
       next = prev × (1 − 0.35) + ri(−6, +6)，钳制 ±14
   · 均值回归保证长期不会跑飞（稳态标准差 ≈ 4.6 CA）；
   · 随机游走制造「豪门卖人崩盘 / 小球会买对人了」的年份。

   量纲：CA 偏移 → 攻防倍率，每点 0.6%（±14 点 ≈ ±8.4%）。
   对照集团台阶（保级 0.84 → 中下游 0.98 = 17%），满幅漂移约半个集团档，
   典型年份 ±3% —— 能改变保级/欧战的归属，但不会把争冠队变成保级队。

   三条护栏：
     ① **玩家队永不漂移**（i===playerIdx 一律取 0）——
        你的班底只由 clubBoost（要求补强）驱动，努力必须有确定回报；
     ② 偏移是**持久状态**，不是每次调用现抽 —— leagueStrength 被
        示好面板/杯赛对手池反复调用，现抽会让预览消耗 RNG（铁律）；
     ③ 不传 squadShift 的调用（所有预览路径）行为逐比特不变。 */
const SQUAD_DRIFT_PER_PT = 0.006;   /* CA 偏移 → 攻防倍率（每点 0.6%） */
const SQUAD_DRIFT_REVERT = 0.35;    /* 每季向联赛均值回归的比例 */
const SQUAD_DRIFT_STEP   = 6;       /* 每季随机游走幅度（CA 点） */
const SQUAD_DRIFT_CAP    = 14;      /* 偏移硬上限（±14 CA ≈ ±8.4%） */

function leagueStrength(tierId, overrideRanks, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost, squadShift, tierGapMul){
  const t = LEAGUE_TIERS.find(x => x.id === +tierId);
  if (!t) return [];
  const plan = leagueGroupPlan(tierId, overrideRanks);
  /* 1205.1 P3：brutal 的强弱压制倍率（tierGapMul:1.05）。
     集团系数围绕 1 放大偏离部分：争冠 1.28→1.294、保级 0.84→0.832，
     强队更强、弱队更弱，但**中性档（1.0）不动**，联赛总强度不漂移。
     def 由放大后的 atk 反解，保持组内 atk^1.5×def^1.4=1（对局中性）。
     不传或传 1 → 与 1204.x 逐比特一致（所有预览路径都不传）。 */
  const gap = (typeof tierGapMul==='number' && tierGapMul>0) ? tierGapMul : 1;
  const T = TIER_BASE_STRENGTH[+tierId] || 1;
  /* 1203.6：球员份额用**绝对质量**（跨级别可比），不再用相对本联赛的标准分。
     旧 pres=(CA-mean)/sd 的致命问题：全国联赛 CA 150 是 5★，
     英超 CA 240 也是 5★，两者 pres 相同 → 低级别球星在跨级杯赛里
     和英超球星一样强。改成绝对锚点后，CA 150 的球员份额就是保级级，
     放到英超自然带不动，放到全国联赛却能碾压。 */
  const hasPlayer = (typeof playerCA==='number' && playerCA>0);
  let pAtkQ = 0, pDefQ = 0;
  if(hasPlayer){
    pAtkQ = playerQualityAtk(playerCA, tierId);
    pDefQ = playerQualityDef(playerCA, tierId);
  }
  /* 升班马现实化（保留 1203.4 结论）：刚升级的球队阵容是低级别班底，
     球星再强也带不动整条中轴线。做法从「削存在感」改为
     「把球员权重压到 0.12 倍、其余权重还给球队」——
     混合模型下必须保持两份权重之和为 1，否则总量纲会漂移。 */
  let wTeam = W_TEAM, wPlayer = W_PLAYER;
  if(promoted && hasPlayer){
    wPlayer = W_PLAYER * 0.12;
    wTeam   = 1 - wPlayer;
  }
  return t.clubs.map((c,i)=>{
    const p = plan[i] || { group:'mid', groupName:'中下游', atk:0.98, def:Math.pow(1/Math.pow(0.98,1.5),1/1.4), rank:10 };
    /* 同集团内按 CA 做微小扰动：不改变档位，但避免「队队相同」 */
    const jitter = ((c.ca - t.mean) / t.sd) * 0.02;
    /* brutal 强弱压制：先把集团系数围绕 1 放大，再叠 CA 微扰。
       gap=1 时 pAtk===p.atk、pDef===p.def，逐比特不变。 */
    const pAtk = gap===1 ? p.atk : 1+(p.atk-1)*gap;
    const pDef = gap===1 ? p.def : Math.pow(1/Math.pow(pAtk,1.5),1/1.4);
    let teamAtk = (pAtk + jitter) * T;
    let teamDef = (pDef - jitter * 0.75) / T;
    /* 1205.0 P2a 班底漂移：AI 队的基本盘按持久偏移量缩放。
       玩家队一律 0（你的班底只由 clubBoost 驱动，见函数头护栏①）。
       不传 squadShift（预览路径）→ 全 0，行为与 1204.x 逐比特一致。 */
    const shiftPt = (squadShift && i!==+playerIdx)
      ? clamp(Math.round(squadShift[i]||0), -SQUAD_DRIFT_CAP, SQUAD_DRIFT_CAP) : 0;
    if(shiftPt){
      const dm = 1 + shiftPt*SQUAD_DRIFT_PER_PT;
      teamAtk *= dm; teamDef /= dm;
    }
    /* 1204.4：原始基本盘（未含话语权补强）。存档迁移用它做幂等锚点 ——
       反复读档时从 Raw 重算，不会把补强增量一次次叠乘上去。
       注意 Raw **含漂移**：漂移是这一季班底的真实基本盘，
       只有 clubBoost 是「额外叠上去的增量」，两者不能混。 */
    const rawAtk = teamAtk, rawDef = teamDef;
    let atk = teamAtk, def = teamDef;
    const isMyClub = hasPlayer && i===+playerIdx;
    /* 1204.4 话语权补强：只抬玩家队的**球队基本盘**（其余 10 人的质量），
       球员份额 plAtk/plDef 完全不动 —— 「买人」买的不是你自己。 */
    if(isMyClub && clubBoost>0){
      const rb = Math.min(24, Math.max(0, clubBoost)) * REINFORCE_ATK_PER_PT;
      teamAtk *= (1 + rb);
      teamDef /= (1 + rb);
      atk = teamAtk; def = teamDef;
    }
    if(isMyClub){
      /* 加权混合：球队定位份额 + 球员绝对质量份额。
         球员质量也要吃级别基准 T —— 否则低级别联赛里
         球员那份会显得过分巨大（分母小了）。 */
      atk = wTeam * teamAtk + wPlayer * (pAtkQ * T);
      def = wTeam * teamDef + wPlayer * (pDefQ / T);
      atk = Math.min(atk, 1.95);
      def = Math.max(def, 0.52);
    }
    return {
      /* 1203.19：玩家队用固定身份名（随队升降级名字跟着走）。
         池里被顶掉的那支队不再出现 —— 与球队身份连续性的既有设计一致。 */
      name:(isMyClub && playerName)?playerName:c.name,
      /* 1205.0 P2a：漂移后的真实班底 CA（玩家队不吃漂移，仍是池值） */
      ca:Math.round(c.ca+shiftPt), style:c.style,
      /* crestKey：队徽文件的权威键（<tier>-<idx>），在池内身份确立时锁定。
         玩家队 = 出身队的徽（升级后名字还是韦尔德斯通，徽也不能换成
         新级别随机索引那支队）；AI 队 = 自己的池位。
         UI 一律读这个键，不再拿「当前级别+当前索引」现拼 —— 那正是
         升级后队名与队徽错位的根因。 */
      crestKey:(isMyClub && playerCrestKey)?playerCrestKey:(tierId+'-'+i),
      group:p.group, groupName:p.groupName, groupRank:p.rank,
      atk, def, z:(c.ca+shiftPt-t.mean)/t.sd,
      strength: atk/def,
      /* 1203.6：把两份拆开挂在队上，供「每场波动」在结算时重新混合。
         baseAtk/baseDef = 球队定位份额（含 T）；
         plAtk/plDef     = 球员绝对质量份额（含 T，非玩家队为 null）；
         wTeam/wPlayer   = 该队当季的权重（升班马已被压缩）。 */
      baseAtk: teamAtk, baseDef: teamDef,
      baseAtkRaw: rawAtk, baseDefRaw: rawDef,
      plAtk: isMyClub ? pAtkQ*T : null,
      plDef: isMyClub ? pDefQ/T : null,
      wTeam: isMyClub ? wTeam : 1,
      wPlayer: isMyClub ? wPlayer : 0
    };
  });
}

