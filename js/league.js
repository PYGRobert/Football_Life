/* ============================================================
   联赛内核 · 运行时
   ------------------------------------------------------------
   · 双循环赛程（n 队 → (n-1)*2 轮，20 队 = 38 轮）
   · 每轮：玩家那场用游戏内的 simMatch 结算，其余 9 场用泊松模型模拟
   · 积分榜实时维护，赛季末按排名决定冠军 / 升级 / 降级
   · v1131：球队按集团决定强度；赛季末按真实排名重新分集团（洗牌）
   ============================================================ */

const LEAGUE_BASE_H = 1.52, LEAGUE_BASE_A = 1.14;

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
function createLeague(tierId, playerIdx, groupRanks, playerCA){
  const strength=leagueStrength(tierId, groupRanks||null, playerCA, playerIdx);
  const teams=strength.map((t,i)=>({
    idx:i, name:t.name, ca:t.ca, style:t.style, atk:t.atk, def:t.def, strength:t.strength,
    group:t.group, groupName:t.groupName, groupRank:t.groupRank,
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
      const lam=leagueMatchLambda(home, away);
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
