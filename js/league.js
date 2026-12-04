/* ============================================================
   联赛内核 · 运行时
   ------------------------------------------------------------
   · 双循环赛程（n 队 → (n-1)*2 轮，20 队 = 38 轮）
   · 每轮：玩家那场用游戏内的 simMatch 结算，其余 9 场用泊松模型模拟
   · 积分榜实时维护，赛季末按排名决定冠军 / 升级 / 降级
   · v1131：球队按集团决定强度；赛季末按真实排名重新分集团（洗牌）
   ============================================================ */

/* 主客场基准（1203.7 加大）：旧值 1.52/1.14（差 33%）。
   玩家要求「加大主客场的明显程度」。新值 1.66/1.04（差 60%）：
   · 总期望 2.70 与旧值 2.66 基本持平 → 场均进球不漂移；
   · 主场优势从「略占便宜」变成「真实存在的第 12 人」。
   真实英超主场胜率约 46%、客场约 29%，60% 的期望差正好
   落在这个区间。球员发挥侧不再另加主客系数（1203.6 已回退），
   主客场差异全部由这里承担，口径单一。 */
const LEAGUE_BASE_H = 1.66, LEAGUE_BASE_A = 1.04;

const LEAGUE_STYLE_ATK = {
  control : { control:1.00, press:0.94, direct:1.06, lowblock:0.93, balanced:1.00 },
  press   : { control:1.06, press:1.00, direct:0.94, lowblock:1.00, balanced:1.00 },
  direct  : { control:0.94, press:1.06, direct:1.00, lowblock:1.06, balanced:1.00 },
  lowblock: { control:0.96, press:0.98, direct:0.94, lowblock:1.00, balanced:1.00 },
  balanced: { control:1.00, press:1.00, direct:1.00, lowblock:1.00, balanced:1.00 }
};

/* 泊松采样走 engine.js 的种子随机流 rnd()（后加载，调用时已存在），
   与比赛仿真共用同一条流，整季结果可复现。 */
function leaguePoisson(l){
  const L=Math.exp(-l); let k=0,p=1;
  do{ k++; p*=rnd(); }while(p>L);
  return k-1;
}

/* 圆桌法：n 队（偶数）→ n-1 轮，再镜像成双循环 */
function roundRobin(n){
  const idx=[]; for(let i=0;i<n;i++) idx.push(i);
  const rounds=[];
  const half=n-1;
  for(let r=0;r<half;r++){
    const pairs=[];
    for(let i=0;i<n/2;i++){
      const a=idx[i], b=idx[n-1-i];
      /* 交替主客，避免同一队总在主场 */
      pairs.push(r%2===0?{h:a,a:b}:{h:b,a:a});
    }
    rounds.push(pairs);
    /* 固定第一个，其余轮转 */
    idx.splice(1,0,idx.pop());
  }
  const second=rounds.map(rd=>rd.map(m=>({h:m.a,a:m.h})));
  return rounds.concat(second);
}

/* 创建联赛。groupRanks（可选）= 上季真实排名 { idx: rank0 }，
   用于赛季末洗牌：排名靠前的球队下季进更强集团。
   不传则按 CA 排名分集团（新档 / 首次进入该级别）。
   playerCA（可选）= 玩家综合能力。传入后玩家那一队会按「玩家带动球队」
   的做法增强攻防，否则练到多强都带不动球队升级。 */
function createLeague(tierId, playerIdx, groupRanks, playerCA, promoted, playerName, playerCrestKey, clubBoost, squadShift){
  const strength=leagueStrength(tierId, groupRanks||null, playerCA, playerIdx, promoted, playerName, playerCrestKey, clubBoost||0, squadShift||null);
  const teams=strength.map((t,i)=>({
    idx:i, name:t.name, ca:t.ca, style:t.style, atk:t.atk, def:t.def, strength:t.strength,
    /* 1203.19：队徽权威键随队对象走（玩家队=出身队徽，AI 队=池位） */
    crestKey:t.crestKey||((+tierId)+'-'+i),
    group:t.group, groupName:t.groupName, groupRank:t.groupRank,
    /* 1203.6 加权混合：把「球队定位份额」与「球员质量份额」拆开带上，
       每场结算时按当场状态重新混合（见 playerFormRoll / matchAtkDef）。 */
    baseAtk:t.baseAtk, baseDef:t.baseDef,
    /* 1204.4：未含补强的原始基本盘（存档迁移的幂等锚点） */
    baseAtkRaw:t.baseAtkRaw, baseDefRaw:t.baseDefRaw,
    plAtk:t.plAtk, plDef:t.plDef, wTeam:t.wTeam, wPlayer:t.wPlayer,
    pForm:null,
    pl:0, w:0, d:0, l:0, gf:0, ga:0, pts:0, form:[]
  }));
  /* playerIdx 是主索引，clubIdx 作为同义字段方便 UI 读取 */
  return { tier:+tierId, playerIdx, clubIdx:playerIdx,
    teams, schedule:roundRobin(teams.length), round:0,
    groupRanks:groupRanks||null };
}

/* 赛季末洗牌：按本赛季真实排名重排集团。
   返回 { idx: rank0 } 供下季 createLeague 使用。
   新升上来的球队没有上季排名，按「集团边缘」处理——升班马通常先挤在中下游/保级队。 */
function leagueGroupShuffle(L){
  const sorted=[...L.teams].sort((a,b)=>b.pts-a.pts || (b.gf-b.ga)-(a.gf-a.ga) || b.gf-a.gf);
  const ranks={};
  sorted.forEach((t,rank)=>{ ranks[t.idx]=rank; });
  return ranks;
}

/* ============================================================
   1203.6 · 球员每场发挥波动 + 当场混合
   ------------------------------------------------------------
   用户设计的核心：那 W_PLAYER 份权重不是恒定兑现的。
   「0.4 可能只发挥出 0.2，也可能发挥出 0.6」。

   实现：给球员份额乘一个**均值为 1** 的随机因子 form。
   · 均值必须为 1 —— 否则长期期望漂移，整季平衡失控。
   · form 服从截断正态（sd≈0.42，截断 0.15~2.10）：
       form=0.5 → 0.38 权重只兑现 0.19（球星哑火，强队也会输弱队）
       form=1.6 → 0.38 权重兑现 0.61（超神，保级队能被带进争冠）
     约 10% 的场次 form<0.5、约 10% 的场次 form>1.5，
     对应真实世界里「球星一个月总有几场消失、也总有几场一个人解决比赛」。
   · 状态连续性：用 G.playerForm 做轻微惯性（上一场影响下一场 25%），
     形成「连续几场低迷 / 连续几场火热」的手感，而不是每场独立抛硬币。

   注意：消耗 RNG —— 只能在**真正结算比赛**时调用。
   预览（报价/强度展示/积分榜）必须走 form=1 的确定性路径。 */
const PLAYER_FORM_SD   = 0.42;
const PLAYER_FORM_MIN  = 0.15;
const PLAYER_FORM_MAX  = 2.10;
const PLAYER_FORM_CARRY= 0.25;   /* 上一场状态的惯性权重 */

/* Box-Muller：engine.js 没有现成高斯抽样，这里自建（走同一条种子流） */
function formGauss(){
  let u=0,v=0;
  while(u<=1e-9) u=rnd();
  while(v<=1e-9) v=rnd();
  return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);
}
/* 抽一场的球员状态因子（均值 1）。prev = 上一场因子，用于惯性。 */
function playerFormRoll(prev){
  const raw=1+formGauss()*PLAYER_FORM_SD;
  const f=Math.max(PLAYER_FORM_MIN,Math.min(PLAYER_FORM_MAX,raw));
  if(typeof prev==='number' && prev>0){
    /* 惯性：向上一场靠拢一点，但整体均值仍锚在 1 */
    const mixed=f*(1-PLAYER_FORM_CARRY)+prev*PLAYER_FORM_CARRY;
    return Math.max(PLAYER_FORM_MIN,Math.min(PLAYER_FORM_MAX,mixed));
  }
  return f;
}

/* ============================================================
   主客场差异说明（1203.7 回退）
   ------------------------------------------------------------
   球队层面的主客场差距一直存在：leagueMatchLambda 的
   LEAGUE_BASE_H / LEAGUE_BASE_A（见文件头）。1203.6 曾额外给
   球员发挥加主客场系数（VENUE_FORM/VENUE_EVENT），用户确认
   球队层面已有差异后要求回退 —— 主客场只由球队期望承担，
   球员发挥波动不分主客。幅度加大与 5 级难度见 ui.js fixtureDifficulty。 */

/* 当场进攻强度硬上限。旧乘法模型时代设的 1.95 在「混合+波动」下
   会把争冠队的火热场次顶住，放宽到 2.20 让极端爆发真正体现。
   （球队常态 atk ≈ 0.7~1.6，2.20 只在 form>1.8 的罕见场次触及） */
const MATCH_ATK_CAP = 2.20;
const MATCH_DEF_FLOOR = 0.48;

/* 按当场状态因子混合出该队本场的 atk/def。
   form=1 → 与赛季表里的 atk/def 完全一致（预览路径）。
   非玩家队（plAtk==null）直接返回基数，不吃波动。
   1203.7：球员发挥不分主客场（主客差由球队期望 BASE_H/A 承担）。 */
function matchAtkDef(team, form){
  if(!team) return {atk:1,def:1};
  if(team.plAtk==null || !team.wPlayer){
    return {atk:team.atk, def:team.def};
  }
  const f=(typeof form==='number'&&form>0)?form:1;
  /* 球队份额**固定**（基本盘不受球员状态影响），球员份额按当场状态兑现：
       effAtk = wTeam × baseAtk + (wPlayer × f) × plAtk
     这正是用户描述的「0.4 那份可能只发挥出 0.2，也可能发挥出 0.6」。

     为什么不给球队份额做反向补偿：
     · 全额补偿（wT+wP≡1）代数上会把波动完全抵消，等于没做；
     · 而「不补偿」并不会凭空造出强度 —— 球员份额本来就是
       这支球队实力的组成部分，兑现多少就是多少。
       f=0.15 时球星几乎消失，球队回落到基本盘（≈保级/中游水平）；
       f=2.10 时球员份额 0.80，一个人真的把球队扛起来。
     · E[f]=1 保证长期期望与赛季表一致，平衡不漂移。

     幅度校验（保级队 base 0.714 + 顶级球员 1.309，wP=0.38）：
       f=0.15 → atk 0.79（保级）  f=1 → 1.09（中游）  f=2.1 → 1.50（争冠）
     跨度足够让「同一个人、同一支队」在不同场次呈现完全不同的档位。 */
  const wP=team.wPlayer*f;
  return {
    atk:Math.min(team.wTeam*team.baseAtk + wP*team.plAtk, MATCH_ATK_CAP),
    def:Math.max(team.wTeam*team.baseDef + wP*team.plDef, MATCH_DEF_FLOOR)
  };
}

function leagueMatchLambda(home, away){
  /* 实力差由集团决定（见 leagues.js）：组内对局中性，
     跨集团按 atk/def 台阶拉开。指数保留 1.5/1.4 让台阶更硬。 */
  const hs=LEAGUE_STYLE_ATK[home.style]||LEAGUE_STYLE_ATK.balanced;
  const as=LEAGUE_STYLE_ATK[away.style]||LEAGUE_STYLE_ATK.balanced;
  const hAtk=home.atk||1, hDef=home.def||1;
  const aAtk=away.atk||1, aDef=away.def||1;
  return {
    h: LEAGUE_BASE_H * Math.pow(hAtk,1.5) * Math.pow(aDef,1.4) * (hs[away.style]||1),
    a: LEAGUE_BASE_A * Math.pow(aAtk,1.5) * Math.pow(hDef,1.4) * (as[home.style]||1)
  };
}

/* 记录一场结果到积分表 */
function leagueApply(team, gf, ga){
  team.pl++; team.gf+=gf; team.ga+=ga;
  if(gf>ga){ team.w++; team.pts+=3; team.form.push('W'); }
  else if(gf===ga){ team.d++; team.pts++; team.form.push('D'); }
  else { team.l++; team.form.push('L'); }
  if(team.form.length>5) team.form.shift();
}

/* 找出玩家本轮的那场 */
function leaguePlayerMatch(L, roundIdx){
  const rd=L.schedule[roundIdx]||[];
  const m=rd.find(x=>x.h===L.playerIdx||x.a===L.playerIdx);
  if(!m) return null;
  return { home:m.h===L.playerIdx, oppIdx:m.h===L.playerIdx?m.a:m.h };
}

/* 结算一轮：玩家那场用外部传入的比分，其余场次用模型模拟 */
function leaguePlayRound(L, roundIdx, playerScore){
  const rd=L.schedule[roundIdx]||[];
  const rows=[];
  for(const m of rd){
    const home=L.teams[m.h], away=L.teams[m.a];
    let gh, ga, isPlayer=false;
    if(playerScore && (m.h===L.playerIdx||m.a===L.playerIdx)){
      isPlayer=true;
      gh = m.h===L.playerIdx ? playerScore[0] : playerScore[1];
      ga = m.h===L.playerIdx ? playerScore[1] : playerScore[0];
    }else{
      /* 1203.6：玩家那队即使走 AI 泊松结算（模拟赛季/整季快进），
         也必须吃「球员当场发挥波动」—— 否则两条路径强度不一致，
         手动打的赛季和模拟的赛季平衡会分叉。
         状态存在球队对象上（pForm），与 simMatch 共用同一份惯性。
         注意 team.form 是 W/D/L 近5场记录，不能混用。 */
      let h=home, a=away;
      if(home.plAtk!=null && home.wPlayer){
        home.pForm=playerFormRoll(home.pForm);
        h=Object.assign({},home,matchAtkDef(home,home.pForm));
      }
      if(away.plAtk!=null && away.wPlayer){
        away.pForm=playerFormRoll(away.pForm);
        a=Object.assign({},away,matchAtkDef(away,away.pForm));
      }
      const lam=leagueMatchLambda(h, a);
      gh=leaguePoisson(lam.h); ga=leaguePoisson(lam.a);
    }
    leagueApply(home, gh, ga);
    leagueApply(away, ga, gh);
    m.gh=gh; m.ga=ga;              /* 记在赛程上，供「最近一轮」展示 */
    rows.push({home:home.name, away:away.name, gh, ga, isPlayer});
  }
  L.round=Math.max(L.round, roundIdx+1);
  return rows;
}

function leagueSort(teams){
  return [...teams].sort((x,y)=>y.pts-x.pts || (y.gf-y.ga)-(x.gf-x.ga) || y.gf-x.gf || x.name.localeCompare(y.name));
}
function leaguePos(L, teamIdx){
  return leagueSort(L.teams).findIndex(t=>t.idx===teamIdx)+1;
}

/* 档位（用于「球队定位」文案）：按球队在本联赛的集团归属分四档。
   修复：旧版每次用裸 leagueStrength(tierId) 重算 CA 排名——既忽略赛季末
   洗牌（groupRanks），也忽略玩家存在感加成，实测洗牌后 18/20 队标签错标。
   现在优先直读运行时联赛表里该队的实际集团（createLeague 时已确定）；
   没有运行时联赛（报价预览其他级别）时按该级别的集团划分取。
   集团 → 档位映射：争冠→title / 欧战→upper / 中下游→safe / 保级→releg */
const GROUP_TO_BAND={title:'title', europe:'upper', mid:'safe', releg:'releg'};
function leagueBandOf(tierId, clubIdx){
  if(typeof G!=='undefined' && G && G.league && +G.league.tier===+tierId
     && G.league.teams && G.league.teams[clubIdx]){
    const g=G.league.teams[clubIdx].group;
    if(GROUP_TO_BAND[g]) return GROUP_TO_BAND[g];
  }
  const plan=leagueGroupPlan(tierId);
  const p=plan[clubIdx];
  return (p && GROUP_TO_BAND[p.group]) || 'safe';
}
