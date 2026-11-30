/* ============================================================
   联赛内核 · 运行时
   ------------------------------------------------------------
   · 双循环赛程（n 队 → (n-1)*2 轮，20 队 = 38 轮）
   · 每轮：玩家那场用游戏内的 simMatch 结算，其余 9 场用泊松模型模拟
   · 积分榜实时维护，赛季末按排名决定冠军 / 升级 / 降级
   ============================================================ */

const LEAGUE_BASE_H = 1.52, LEAGUE_BASE_A = 1.14;

const LEAGUE_STYLE_ATK = {
  control : { control:1.00, press:0.94, direct:1.06, lowblock:0.93, balanced:1.00 },
  press   : { control:1.06, press:1.00, direct:0.94, lowblock:1.00, balanced:1.00 },
  direct  : { control:0.94, press:1.06, direct:1.00, lowblock:1.06, balanced:1.00 },
  lowblock: { control:0.96, press:0.98, direct:0.94, lowblock:1.00, balanced:1.00 },
  balanced: { control:1.00, press:1.00, direct:1.00, lowblock:1.00, balanced:1.00 }
};

function leaguePoisson(l){
  const L=Math.exp(-l); let k=0,p=1;
  do{ k++; p*=Math.random(); }while(p>L);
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

function createLeague(tierId, playerIdx){
  const strength=leagueStrength(tierId);
  const teams=strength.map((t,i)=>({
    idx:i, name:t.name, ca:t.ca, style:t.style, atk:t.atk, def:t.def, strength:t.strength,
    pl:0, w:0, d:0, l:0, gf:0, ga:0, pts:0, form:[]
  }));
  /* playerIdx 是主索引，clubIdx 作为同义字段方便 UI 读取 */
  return { tier:+tierId, playerIdx, clubIdx:playerIdx,
    teams, schedule:roundRobin(teams.length), round:0 };
}

function leagueMatchLambda(home, away){
  /* 实力差指数化：强队对弱队的压制更真实（攻/防指数 >1 放大实力差距，
     z 差 1.0 的两支队，进攻期望差从原来的 ~23% 拉到 ~35%） */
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

/* 档位（用于「球队定位」文案）：按 CA 在联赛里的排名分四档 */
function leagueBandOf(tierId, clubIdx){
  const s=leagueStrength(tierId);
  const rank=[...s].sort((a,b)=>b.strength-a.strength).findIndex(t=>t.name===s[clubIdx].name);
  if(rank<4) return 'title';
  if(rank<9) return 'upper';
  if(rank<16) return 'safe';
  return 'releg';
}
