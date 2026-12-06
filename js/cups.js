/* ============================================================
   杯赛内核 · 通用单场淘汰赛（1203 Phase C）
   ------------------------------------------------------------
   职责：签表、AI 半区模拟、加时/点球、双赛周日历、杯赛结算。
   本文件不操作 DOM；UI 只读 cupView* 系列与调用 cupChooseAppearance。

   ---- 为什么独立成文件 ----
   淘汰赛与联赛是两套完全不同的赛制：联赛是「固定 20 队 × 38 轮循环」，
   杯赛是「一次性签表 + 逐轮减半 + 跨级别混抽」。把杯赛塞进 league.js
   会让 roundRobin / leaguePlayRound 长出一堆 if(cup) 分支。
   这里的接口（pool + entry + rounds + survivors）是通用的 ——
   未来欧冠/欧联只需再写一份 CUP_DEFS 条目（带 groupStage 字段），
   复用同一套 drawPairs / simAITie / playRound。

   ---- 随机流 ----
   全部走 engine.js 的 rnd()（同一条种子流），与联赛/比赛仿真共享，
   保证「同一存档同一操作永远同一结果」。AI 半区只在「该轮真正结算」
   时才掷骰，不预生成 —— 否则玩家的杯赛选择会污染后续联赛序列。

   ---- 加载顺序 ----
   leagues.js → data.js → league.js → cups.js → engine.js → ui.js
   本文件在运行期调用 engine.js 的 rnd/clamp/leagueMean 等（调用时已存在）。
   ============================================================ */

/* ---------- AI 半区的独立随机流 ----------
   杯赛 AI 半区（其他 99 支队的对局）不能走主流 G.rngState。
   原因：AI 半区的推进时机取决于「玩家什么时候出局」「读档时补了多少进度」，
   这些是玩家行为的函数。若它消耗主流，那么「读档后续踢」与「不读档续踢」
   就会因为补跑轮数不同而产生分歧 —— 整条可复现性断掉（回归第 4 项守这条）。

   做法：每个杯赛签表带一条自己的流 st.aiRng，初值由开档种子 + 杯赛 id 派生。
   AI 对局期间临时把 G.rngState 换成它，跑完存回并恢复主流。
   这样 AI 半区仍然完全可复现（同 seed 同签表 → 同结果），
   但与玩家的比赛/训练序列彻底解耦。
   玩家自己那场仍走主流（那是玩家真正参与的比赛，必须进主流）。 */
function cupAIRngSeed(seed,id){
  let h=(seed>>>0)||1;
  for(let i=0;i<id.length;i++){ h=(Math.imul(h,31)+id.charCodeAt(i))>>>0; }
  return (h^0x9E3779B9)>>>0||1;
}
function cupWithAIRng(st,fn){
  const saved=G.rngState;
  if(typeof st.aiRng!=='number') st.aiRng=cupAIRngSeed(G.seed||1,st.id);
  G.rngState=st.aiRng;
  let out;
  try{ out=fn(); }finally{
    st.aiRng=G.rngState;
    G.rngState=saved;
  }
  return out;
}

/* ---------- 参赛资格 ---------- */
function cupEligible(def, tier){
  return !!def && def.tiers.indexOf(+tier)>=0;
}
/* 该级别在这项杯赛里从第几轮进场（rounds 索引）；-1 = 不参赛 */
function cupEntryRound(def, tier){
  if(!cupEligible(def,tier)) return -1;
  const e=def.entry[+tier];
  return (typeof e==='number')?e:-1;
}

/* ---------- 球队强度池 ----------
   跨级别对局必须用「带级别基准」的攻防（TIER_BASE_STRENGTH），
   否则英超队打全国联赛队会被当成均势 —— 巨人杀手就没有土壤了。
   leagueStrength(tier) 已经含级别基准与集团台阶，直接取用。
   玩家自己那一队用运行时联赛表（含「玩家存在感」加成）。 */
function cupTierStrength(tier){
  const arr=leagueStrength(tier, null, null, null);
  return arr.map((t,i)=>({
    name:t.name, tier:+tier, idx:i,
    /* 1203.19：队徽权威键随池对象走（AI 队 = 池位） */
    crestKey:t.crestKey||(tier+'-'+i),
    atk:t.atk, def:t.def, style:t.style, ca:t.ca
  }));
}
/* ---------- 1205.19 C1 欧洲冠军杯资格 ----------
   现实口径：上季本国顶级联赛前 EURO_QUALIFY_POS 名（前 4）进欧冠。
   三条硬门：
     ① narrative 开关 euroCup —— stable 恒 false，整段跳过（零 RNG、
        零周历占用，stable 逐比特基线不变）；
     ② 当前仍在英超（clubTier===1）—— 降级了就没了；
     ③ 上季**也在英超**且名次 ≤4（hist.tier===1）——
        升班马首季没有上季顶级联赛名次，不能凭空发资格。
   首季（history 为空）恒无资格：生涯第一年从低级别打起，
   欧洲赛场是「打上去才有」的回报，不是开局赠品。
   纯函数，零 RNG（读 history + narrativeCfg，不掷骰）。 */
function cupEuroQualified(g){
  const gg=g||G;
  if(!gg) return false;
  if(!narrativeCfg(gg).euroCup) return false;
  if(+gg.clubTier!==1) return false;
  const hist=(gg.history&&gg.history.length)?gg.history[gg.history.length-1]:null;
  if(!hist||typeof hist.tier!=='number'||hist.tier!==1) return false;
  const pos=hist.standing;
  return typeof pos==='number'&&pos>=1&&pos<=EURO_QUALIFY_POS;
}
/* 欧洲豪门签表池：英超名册按 **CA 降序** 取前 EURO_POOL_SIZE 支，
   攻防**同时** ×EURO_STRENGTH_MUL（净强度 ×M²，见 data.js 常量注释）。
   ------------------------------------------------------------
   为什么不用 cupTierStrength(1) 直接取前 16：那个数组是**池位顺序**
   （名册顺序），不是强度顺序。名册本身大致按强弱排，但玩家队会顶掉
   一个池位、班底漂移也会改排序，所以必须显式按 CA 排。
   为什么不按 atk*def 排：那是「攻强守弱」偏置，会选到狼队/伯恩利这类
   中游队，净强度反而低于争冠档（探针首轮实测教训）。
   ------------------------------------------------------------
   玩家队处理：沿用 cupBuildPool 的同名同级别替换（含 clubBoost 补强
   与「玩家存在感」加成，练强了真的能带动球队赢欧战）。
   玩家不在前 16（资格=上季前 4，但当季班底可能掉出前 16）→
   顶掉最弱的一席，保证 16 队签表数学不崩。
   全程零 rnd()：leagueStrength 是纯函数，排序与缩放都是确定性运算。 */
function cupEuroPool(g){
  const gg=g||G;
  const base=cupBuildPool(CUP_DEFS.fa,gg).filter(t=>t.tier===1);
  base.sort((a,b)=>(b.ca||0)-(a.ca||0));
  const pool=base.slice(0,EURO_POOL_SIZE).map(t=>Object.assign({},t,{
    atk:t.atk*EURO_STRENGTH_MUL,
    def:t.def*EURO_STRENGTH_MUL,
    entry:0, euro:true
  }));
  if(!pool.some(t=>t.isPlayer)){
    const me=gg.league&&gg.league.teams?gg.league.teams[gg.clubIdx]:null;
    if(me){
      pool[EURO_POOL_SIZE-1]={name:me.name,tier:1,idx:+gg.clubIdx,
        crestKey:me.crestKey||gg.clubCrestKey||('1-'+gg.clubIdx),
        atk:me.atk,def:me.def,style:me.style,ca:me.ca,
        entry:0,isPlayer:true,euro:true};
    }
  }
  return pool;
}
/* 构建签表池：所有有资格级别的球队，各带 entry（进场轮次）。
   玩家那一队替换成运行时数据，保证「练强了真的能带动球队赢杯赛」。 */
function cupBuildPool(def, G_){
  /* 1205.19 C1：欧洲冠军杯走独立对手池（欧洲豪门，见 cupEuroPool）。
     必须放在函数最前 —— cupEuroPool 内部会反过来调本函数取 fa 池，
     若放在后面会无限递归。 */
  if(def&&def.continental) return cupEuroPool(G_);
  const pool=[];
  def.tiers.forEach(tier=>{
    const entry=cupEntryRound(def,tier);
    if(entry<0) return;
    cupTierStrength(tier).forEach(t=>{
      pool.push(Object.assign({}, t, {entry, isPlayer:false}));
    });
  });
  /* 玩家队：同名同级别替换（名字可能已被玩家改名/随队升降级） */
  const myTier=+G_.clubTier, myIdx=+G_.clubIdx;
  const me=G_.league&&G_.league.teams?G_.league.teams[myIdx]:null;
  const hit=pool.find(t=>t.tier===myTier&&t.idx===myIdx);
  if(hit&&me){
    hit.name=me.name; hit.atk=me.atk; hit.def=me.def; hit.style=me.style;
    /* 1203.19：玩家队徽用身份键（升级后还是出身队的徽，不是新池位的） */
    hit.crestKey=me.crestKey||G_.clubCrestKey||(myTier+'-'+myIdx);
    hit.isPlayer=true;
  }else if(me){
    /* 兜底：级别不在池里（理论上不会，资格已过滤） */
    const entry=cupEntryRound(def,myTier);
    if(entry>=0) pool.push({name:me.name,tier:myTier,idx:myIdx,
      crestKey:me.crestKey||G_.clubCrestKey||(myTier+'-'+myIdx),
      atk:me.atk,def:me.def,style:me.style,ca:me.ca,entry,isPlayer:true});
  }
  return pool;
}

/* ---------- 社区盾资格 ----------
   现实规则：上季联赛冠军 vs 上季足总杯冠军。
   同一队包揽双冠时，对手换成联赛亚军。
   首季（无上季数据）：用当前联赛的 CA 榜首 vs 次席近似「上季冠军」。 */
function cupShieldTeams(G_){
  const pl=LEAGUE_TIERS.find(t=>t.id===1);
  if(!pl) return null;
  const hist=(G_.history&&G_.history.length)?G_.history[G_.history.length-1]:null;
  const prevFa=(G_.cupHistory&&G_.cupHistory.fa)?G_.cupHistory.fa:null;
  /* 上季英超冠军名 */
  let champ=null, runner=null;
  if(hist&&hist.tier===1&&hist.standing===1) champ=hist.club;
  /* 上季足总杯冠军名 */
  let faChamp=prevFa&&prevFa.champion?prevFa.champion:null;
  const byCA=pl.clubs.slice().sort((a,b)=>b.ca-a.ca);
  if(!champ) champ=byCA[0].name;
  if(!faChamp) faChamp=byCA[1].name;
  if(faChamp===champ){
    /* 双冠：联赛亚军顶上 */
    runner=byCA.find(c=>c.name!==champ);
    faChamp=runner?runner.name:byCA[1].name;
  }
  return [champ,faChamp];
}

/* ---------- 初始化：每季开赛时重建三项杯赛 ---------- */
function initCups(G_){
  const g=G_||G;
  if(!g) return null;
  const cups={};
  CUP_ORDER.forEach(id=>{
    const def=CUP_DEFS[id];
    if(!def) return;
    if(!cupEligible(def,g.clubTier)){ cups[id]=null; return; }
    /* 1205.19 C1：欧洲冠军杯 —— 上季英超前 4 才有资格，且只在
       drama/brutal 开放（stable 的 euroCup:false → 恒 null）。
       无资格时置 null：不占周历、不构成双赛周、零 RNG。
       放在社区盾分支之前：两者都是「资格另行判定」，但欧战是 16 队签表，
       走 cupNewState 的通用路径（对手池由 cupBuildPool 的 continental 分支给）。 */
    if(def.continental){
      if(!cupEuroQualified(g)){ cups[id]=null; return; }
      cups[id]=cupNewState(def,g);
      return;
    }
    /* 社区盾是邀请赛：只有「上季英超冠军 / 上季足总杯冠军」才参加。
       玩家不是这两家 → 本届社区盾与玩家无关，置 null（不占周历）。 */
    if(def.invitational){
      const names=cupShieldTeams(g);
      const myName=g.clubName||clubName(g.clubTier,g.clubIdx);
      if(!names||names.indexOf(myName)<0){ cups[id]=null; return; }
      const st=cupNewState(def,g);
      const strength=cupTierStrength(1);
      /* 只留这两支队。
         1204.8c 修队徽错位（用户：「社区盾面对非同一级别球队时球徽会出错」）：
         旧实现 idx 取的是 base.idx，而 base 来自 cupTierStrength(1) 的
         **CA 排序无关的池位**；找不到同名时又回落成数组下标 i（0/1），
         于是「阿森纳」被拼成 1-1、冠军被拼成 1-0 —— 徽与队名对不上。
         更关键的是**根本没写 crestKey**：UI 的 crestKeyOf 优先级是
         crestKey > tier+idx > 队名反查，缺了权威键就退化成现拼索引，
         跨级别（玩家身份键仍是低级别出身键）时错位最明显。
         现在：idx 一律按**队名在英超名册里的真实下标**取，
         crestKey 显式锁定（玩家=身份键，AI=1-真实下标）。 */
      const pl=LEAGUE_TIERS.find(t=>t.id===1);
      const idxOfName=nm=>{
        const i=pl?pl.clubs.findIndex(c=>c.name===nm):-1;
        return i>=0?i:0;
      };
      st.pool=names.map((nm,i)=>{
        const base=strength.find(t=>t.name===nm)||strength[i];
        const isMe=(nm===myName);
        const me=g.league&&g.league.teams?g.league.teams[g.clubIdx]:null;
        const idx=idxOfName(nm);
        return {name:nm,tier:1,idx,
          crestKey:isMe?(g.clubCrestKey||(g.clubTier+'-'+g.clubIdx)):('1-'+idx),
          atk:isMe&&me?me.atk:(base?base.atk:1),
          def:isMe&&me?me.def:(base?base.def:1),
          style:isMe&&me?me.style:(base?base.style:'balanced'),
          ca:base?base.ca:200, entry:0, isPlayer:isMe};
      });
      st.alive=true;
      cups[id]=st;
      return;
    }
    cups[id]=cupNewState(def,g);
  });
  g.cups=cups;
  return cups;
}
function cupNewState(def,g){
  const pool=cupBuildPool(def,g);
  const myEntry=cupEntryRound(def,g.clubTier);
  const st={
    id:def.id,
    involved:true,
    alive:myEntry>=0,          /* 玩家队是否还在签表里 */
    roundIdx:0,                /* 下一个待结算的轮次（全体赛事口径） */
    pool,                      /* 全部参赛队（带 entry） */
    survivors:[],              /* 上一轮的晋级者（含轮空） */
    pending:null,              /* 玩家本场的对阵 {roundIdx,opp,home,appearance} */
    eliminated:null,           /* 被淘汰的轮次名 */
    won:false,
    champion:null,
    log:[],                    /* 玩家逐轮战绩 */
    myEntry,
    /* AI 半区独立随机流（见 cupWithAIRng）：与玩家比赛序列彻底解耦 */
    aiRng:cupAIRngSeed(g.seed||1,def.id)
  };
  /* ---- 玩家进场前的轮次：建签表时就纯 AI 预跑 ----
     不能只是把 roundIdx 跳到 myEntry。进场轮的人数依赖前面几轮的晋级者：
     足总杯第一轮 50 队 = 40 支新进场（英甲/英乙）+ 10 支资格赛晋级者。
     跳过资格赛 → survivors 为空 → 只有 40 队，签表数学当场崩。
     这些轮次里没有玩家队（entry 还没到），全部走 cupWithAIRng，
     只消耗 st.aiRng，不动主流 —— 开档/读档的可复现性不受影响。 */
  for(let r=0;r<myEntry;r++) cupPlayRound(st,r,null);
  st.roundIdx=Math.max(0,myEntry);
  st.pending=null;
  return st;
}
function cupState(id,g){
  const gg=g||G;
  return (gg&&gg.cups&&gg.cups[id])?gg.cups[id]:null;
}

/* ---------- 轮次参赛者 ---------- */
function cupParticipants(st, rIdx){
  const fresh=st.pool.filter(t=>t.entry===rIdx);
  return fresh.concat(st.survivors||[]);
}
/* 抽签：Fisher-Yates 真洗牌后两两配对；奇数队最后一支轮空（现实足总杯同样有轮空）。
   跨级别混抽不做保护 —— 巨人杀手正是杯赛的魅力所在。

   注意：必须用 rnd() 洗牌，不能用 Array.sort(()=>rnd()-0.5)：
   比较器不满足传递性，V8 的 TimSort 对「近乎有序」的输入几乎不移动元素。
   签表池是按级别顺序构建的（1→5），用 sort 洗牌的结果是相邻配对变成
   「英超 vs 英冠」「英甲 vs 英乙」—— 第 5 级玩家永远抽到轮空、一场都踢不到。
   实测过这个坑：整季只打了 1 场杯赛。 */
function cupDrawPairs(list){
  const a=list.slice();
  for(let i=a.length-1;i>0;i--){
    const j=ri(0,i);
    const t=a[i]; a[i]=a[j]; a[j]=t;
  }
  const pairs=[];
  let bye=null;
  for(let i=0;i+1<a.length;i+=2) pairs.push({h:a[i],a:a[i+1]});
  if(a.length%2===1) bye=a[a.length-1];
  return {pairs,bye};
}

/* ---------- AI 对局：泊松 + 加时 + 点球 ----------
   与 league.js 同一套 leagueMatchLambda，跨级别差距由 atk/def 台阶体现。 */
function cupSimAITie(home,away,def){
  const lam=leagueMatchLambda(home,away);
  let gh=leaguePoisson(lam.h), ga=leaguePoisson(lam.a);
  const reg=[gh,ga];
  let et=null, pens=null;
  if(gh===ga){
    if(!def.noExtraTime){
      /* 加时 30 分钟：期望进球按 1/3 场计 */
      const eh=leaguePoisson(lam.h*CUP_ET_COST_RATIO);
      const ea=leaguePoisson(lam.a*CUP_ET_COST_RATIO);
      gh+=eh; ga+=ea; et=[eh,ea];
    }
    if(gh===ga){
      pens=cupShootoutAI(home,away);
    }
  }
  const homeWin=gh>ga||(gh===ga&&pens&&pens[0]>pens[1]);
  return {gh,ga,reg,et,pens,winner:homeWin?home:away,loser:homeWin?away:home};
}
/* AI 点球大战：五轮 + 突然死亡。强度略高的一方有微弱优势（真实点球接近抛硬币） */
function cupShootoutAI(home,away){
  const edge=clamp(((home.atk||1)-(away.atk||1))*0.10,-0.06,0.06);
  const pH=clamp(0.75+edge,0.60,0.88), pA=clamp(0.75-edge,0.60,0.88);
  let h=0,a=0;
  for(let i=0;i<CUP_PEN_ROUNDS;i++){
    if(rnd()<pH) h++;
    if(rnd()<pA) a++;
  }
  let guard=0;
  while(h===a&&guard<20){
    if(rnd()<pH) h++;
    if(rnd()<pA) a++;
    guard++;
  }
  if(h===a){ if(rnd()<0.5) h++; else a++; }
  return [h,a];
}

/* ---------- 结算一整轮（AI 半区） ----------
   playerOutcome（可选）= 玩家那场的已知结果：
     {win:bool, score:[my,opp], et:[h,a]|null, pens:[h,a]|null}
   不传则玩家那场也按 AI 模拟（用于「玩家已出局」或追平进度）。 */
function cupPlayRound(st, rIdx, playerOutcome){
  const def=CUP_DEFS[st.id];
  const rd=def.rounds[rIdx];
  if(!rd) return null;
  const parts=cupParticipants(st,rIdx);
  if(!parts.length){ st.roundIdx=rIdx+1; st.survivors=[]; return null; }

  /* ---- 对阵必须用「已公布的签表」 ----
     1203.9：开赛前一周的抽签动画已把整轮对阵抽出（st.drawnRound），
     这里直接沿用 —— 动画里看到的配对就是真正要踢的配对。
     旧档/异常路径没有 drawnRound 时退回旧逻辑：先固定 pending 那场，
     其余队再抽签（同样走独立流）。 */
  const pend=(st.pending&&st.pending.roundIdx===rIdx)?st.pending:null;
  const published=(st.drawnRound&&st.drawnRound.rIdx===rIdx)?st.drawnRound:null;
  let pairs, bye;
  if(published){
    pairs=published.pairs;
    bye=published.bye;
  }else{
    let myPair=null, rest=parts;
    if(pend&&!pend.bye&&pend.opp){
      const me=parts.find(t=>t.isPlayer);
      const opp=parts.find(t=>t===pend.opp)||parts.find(t=>!t.isPlayer&&t.name===pend.opp.name&&t.tier===pend.opp.tier);
      if(me&&opp){
        myPair=pend.home?{h:me,a:opp}:{h:opp,a:me};
        rest=parts.filter(t=>t!==me&&t!==opp);
      }
    }
    const drawn=cupWithAIRng(st,()=>cupDrawPairs(rest));
    pairs=myPair?[myPair,...drawn.pairs]:drawn.pairs;
    /* 轮空：pending 已公布轮空时沿用；否则取抽签结果的轮空 */
    bye=drawn.bye;
    if(pend&&pend.bye){
      const me=parts.find(t=>t.isPlayer);
      if(me){ bye=me; }
    }
  }
  const survivors=[];
  if(bye) survivors.push(bye);
  let myTie=null, myResult=null;
  pairs.forEach(pr=>{
    const hasMe=pr.h.isPlayer||pr.a.isPlayer;
    if(hasMe&&playerOutcome){
      const me=pr.h.isPlayer?pr.h:pr.a;
      const opp=pr.h.isPlayer?pr.a:pr.h;
      const myHome=pr.h.isPlayer;
      const gh=myHome?playerOutcome.score[0]:playerOutcome.score[1];
      const ga=myHome?playerOutcome.score[1]:playerOutcome.score[0];
      const win=!!playerOutcome.win;
      myTie={opp,home:myHome,gh,ga};
      myResult={win,score:playerOutcome.score,et:playerOutcome.et||null,pens:playerOutcome.pens||null};
      survivors.push(win?me:opp);
      if(!win){ st.alive=false; st.eliminated=rd.name; }
      return;
    }
    const r=cupWithAIRng(st,()=>cupSimAITie(pr.h,pr.a,def));
    survivors.push(r.winner);
    if(hasMe){
      const me=pr.h.isPlayer?pr.h:pr.a;
      const myHome=pr.h.isPlayer;
      const myGoals=myHome?r.gh:r.ga, oppGoals=myHome?r.ga:r.gh;
      const win=r.winner===me;
      myTie={opp:pr.h.isPlayer?pr.a:pr.h,home:myHome,gh:myGoals,ga:oppGoals};
      myResult={win,score:[myGoals,oppGoals],et:r.et,pens:r.pens};
      if(!win){ st.alive=false; st.eliminated=rd.name; }
    }
  });
  st.survivors=survivors;
  st.roundIdx=rIdx+1;
  st.pending=null;
  st.drawnRound=null;      /* 本轮已结算，公布的签表作废 */
  /* 决赛：产生冠军 */
  if(rIdx===def.rounds.length-1){
    const champ=survivors[0]||null;
    st.champion=champ?champ.name:null;
    st.won=!!(champ&&champ.isPlayer);
    st.alive=false;
    if(!st.won&&!st.eliminated) st.eliminated=rd.name;
  }
  return {round:rd.name,rIdx,myTie,myResult,bye:bye?bye.name:null,
    fieldSize:parts.length, survivors:survivors.map(t=>t.name)};
}

/* ---------- 双赛周日历 ---------- */
/* 某联赛轮（1-based）有哪些杯赛轮次落在这一周。

   从「玩家视角的下一轮」= max(roundIdx, myEntry) 起按 schedule 匹配周次，
   而不是只比对 roundIdx 那一轮。原因：roundIdx 是「全体赛事的结算指针」，
   玩家出局后它才会被 cupAdvanceAI 推着走；玩家还 alive 时它长期停在
   当前待打轮。若只看 roundIdx 那一轮，整季日历扫描就只能看到每杯的
   第一轮（实测整季只剩 1 个双赛周）。

   同一杯赛各轮 week 严格递增，因此「当前周」最多命中一轮，
   不会把未来轮次提前塞进本周。

   1203.11：week=0 是揭幕周（社区盾），在联赛第 1 轮之前。
   传 0 只可能命中社区盾，传 >=1 绝不会命中它 —— 两者天然分开。 */
function cupRoundsAtWeek(week,g){
  const gg=g||G;
  const out=[];
  if(!gg||!gg.cups) return out;
  CUP_ORDER.forEach(id=>{
    const st=gg.cups[id];
    if(!st||!st.involved) return;
    const def=CUP_DEFS[id];
    /* 玩家已出局 → 该杯赛不再占用玩家的周历（AI 半区在后台推进） */
    if(!st.alive) return;
    const from=Math.max(st.roundIdx,st.myEntry);
    for(let r=from;r<def.rounds.length;r++){
      const rd=def.rounds[r];
      if(rd.week<week) continue;        /* 已过去的轮次：由追平逻辑处理 */
      if(rd.week===week){ out.push({id,def,st,rIdx:r,rd}); }
      break;                            /* week 递增，后面的只会更晚 */
    }
  });
  return out;
}
/* 这一周是不是双赛周（玩家视角）。
   1203.11：揭幕周（week 0）只有一场社区盾、没有联赛，**不是双赛周**。
   双赛的定义是「周中杯赛 + 周末联赛」，揭幕周不符合，训练照常 5 天。 */
function isDoubleWeek(week,g){
  if(week<=SHIELD_WEEK) return false;
  return cupRoundsAtWeek(week,g).length>0;
}
/* 1203.11：揭幕周（社区盾）是否还没踢。
   独立于 viewRound —— 揭幕周发生在联赛第 1 轮之前，此时 viewRound 仍是 0，
   不能用 viewRound 区分「揭幕周」与「联赛第 1 周」。
   标记 G.shieldDone：开档 false，社区盾结算后 true。 */
function shieldPending(g){
  const gg=g||G;
  if(!gg||!gg.cups) return false;
  if(gg.shieldDone) return false;
  const st=gg.cups.shield;
  if(!st||!st.involved||!st.alive) return false;
  return st.roundIdx<=0;                /* 社区盾只有一轮（决赛） */
}
/* 当前所处的「杯赛周编号」：揭幕周未踢 → 0，否则联赛周 viewRound+1。
   所有问「本周有哪些杯赛」的地方都走它，保证揭幕周与联赛周不串。 */
function cupWeekNow(g){
  return shieldPending(g)?SHIELD_WEEK:(viewRound+1);
}
/* ---------- 1203.9 周日历模型 ----------
   默认赛后是固定休息日，所以普通周训练上限 5 天（TRAIN_DAYS_MAX）。
   遇到杯赛（一周双赛）：上限自动缩到 3 天 —— 周一/周二/周四各一天，
   恢复日固定排在杯赛之后（周五），杯赛与联赛之间不再是「练了会拖慢
   恢复」的模糊取舍，而是日历上明明白白的休息日。
   不再用 ×1.6 消耗惩罚（weekTrainCostMul 恒等 1）。 */
function weekTrainCap(week,g){
  return isDoubleWeek(week,g||G)?CUP_WEEK_TRAIN_CAP:TRAIN_DAYS_MAX;
}
function currentTrainCap(g){
  const gg=g||G;
  return isDoubleWeekNow(gg)?CUP_WEEK_TRAIN_CAP:TRAIN_DAYS_MAX;
}
/* 本周是否双赛周（按周缓存）：杯赛结算会推进 roundIdx，
   踢完杯赛后「本周是不是双赛周」就变 false 了。训练上限、
   日历、面板提示都必须在整周内保持一致，所以第一次问到就定下来。 */
function isDoubleWeekNow(g){
  const gg=g||G;
  if(!gg) return false;
  /* 1203.11：揭幕周只有社区盾一场，不是双赛周（训练照常 5 天）。
     缓存键也要区分揭幕周与联赛第 1 周 —— 两者 viewRound 都是 0，
     只用 week 当键会把揭幕周的 false 带到联赛第 1 周去。 */
  const shield=shieldPending(gg);
  const week=shield?SHIELD_WEEK:(viewRound+1);
  const key=shield?'shield':week;
  if(gg.doubleWeekCache!==key){
    gg.doubleWeekCache=key;
    gg.doubleWeekValue=isDoubleWeek(week,gg);
  }
  return !!gg.doubleWeekValue;
}
/* 本周训练消耗倍率：1203.9 起恒等 1（取舍改由天数上限承担）。
   接口保留，weekFitnessPreview / 旧测试仍引用。 */
function weekTrainCostMul(g){ return 1; }

/* ---------- 周日历（本周逐日安排） ----------
   一周 7 天：周一~周日。周六固定联赛日，周日固定休息（赛后恢复）。
   1203.10：训练日必须避开杯赛之后的一天 ——
   双赛周：周一/周二/周五可练（最多 3 天），周三杯赛，
   周四（杯赛后一天）固定恢复，周六联赛，周日休息。
   普通周：周一~周五训练/恢复穿插（最多 5 天），周六联赛，周日休息。
   返回 7 天数组，每天 {day,label,kind,note}：
     kind: train 训练 / rest 恢复 / cup 杯赛 / league 联赛 / off 休息 */
function weekCalendar(g,trainDays,forceDouble,forceShield){
  const gg=g||G;
  /* forceDouble：续播时 viewRound 已经推进到下一轮，不能再问
     isDoubleWeekNow —— 必须沿用开播那一周的双赛状态，否则
     杯赛周踢完联赛回来续播，日历会退化成普通周（杯赛日消失）。 */
  const dbl=(typeof forceDouble==='boolean')?forceDouble:isDoubleWeekNow(gg);
  /* 1203.11：揭幕周（社区盾）—— 周六踢社区盾，没有联赛。
     它不是双赛周，训练照常最多 5 天（周一~周五），周六杯赛、周日休息。
     forceShield 同理用于续播：结算后 shieldDone 已置 true，
     不能再问 shieldPending，必须沿用开播那一刻的状态。 */
  const shield=(typeof forceShield==='boolean')?forceShield:shieldPending(gg);
  const cap=dbl?CUP_WEEK_TRAIN_CAP:TRAIN_DAYS_MAX;
  const days=clamp(Math.round(typeof trainDays==='number'?trainDays:3),0,cap);
  const out=[];
  /* 可练日（0-based）：双赛周避开周四（杯赛后一天），
     普通周与揭幕周都是周一~周五（周六比赛、周日休息）。 */
  const slots=dbl?[0,1,4]:[0,1,2,3,4];
  const trainSet={};
  for(let i=0;i<Math.min(days,slots.length);i++) trainSet[slots[i]]=true;
  for(let d=0;d<7;d++){
    let kind,note;
    if(shield&&d===SHIELD_MATCH_DAY){ kind='cup'; note='揭幕战'; }
    else if(dbl&&d===CUP_MATCH_DAY){ kind='cup'; note='杯赛日'; }
    else if(!shield&&d===LEAGUE_MATCH_DAY){ kind='league'; note='联赛日'; }
    else if(d===6){ kind='off'; note='休息'; }
    else if(trainSet[d]){ kind='train'; note='训练'; }
    else { kind='rest'; note='恢复'; }
    out.push({day:d,label:WEEK_DAY_LABELS[d],kind,note});
  }
  /* 杯赛后的恢复天数：周四（杯赛后一天，固定不训练）+ 周五（未安排训练时） */
  out.recoverDays=dbl?(trainSet[4]?1:2):0;
  out.double=dbl;
  out.shield=shield;
  return out;
}
/* 杯赛与联赛之间的真实恢复（1203.10：按日走，不再固定补 2 天）
   ------------------------------------------------------------
   旧版：max × FIT_RECOVER_REST × 2 —— 不管周五是不是训练日都补两天，
   与周日历对不上（练满 3 天时周五是训练日，只有周四一天恢复）。

   新版：从周四（CUP_MATCH_DAY+1）起沿用本周同一份训练安排逐日推进，
   走到周六联赛开场前为止。周四固定恢复；周五练了就按训练日收支
   （+9% 基础恢复 − 消耗），没练就按休息日 +11%。
   轮休（rest）已经把体能补满，这里不再叠加。 */
function cupLeagueRecovery(g){
  const gg=g||G;
  if(!gg) return 0;
  const max=fitMax(gg);
  const before=gg.fitness;
  const plan=gg.weekFitPlan;
  /* 1203.11：揭幕周（社区盾）踢完就是周日休息，本周没有联赛了 ——
     只补周日一天恢复，不能按「周四→周六」那套双赛周日历走。
     判定用 plan.shield（开播时锁定的口径）：结算已把 shieldDone 置 true，
     此刻再问 shieldPending 会得到 false。 */
  if(plan&&plan.shield){
    gg.fitness=clamp(before+max*fitRecoverRest(gg)/100,0,max);
    return Math.round(gg.fitness-before);
  }
  const days=(plan&&plan.round===viewRound)?plan.days:(gg.trainDays||TRAIN_DAYS_DEFAULT);
  const module=findTrainModule(plan?plan.line:(gg.trainLine||'tech'),
                               plan?plan.nature:(gg.trainNature||'basic'))
               ||findTrainModule('tech','basic');
  const w=weekFitWalk(gg,module,days,true,before,CUP_MATCH_DAY+1,'league');
  gg.fitness=clamp(w.fit,0,max);
  return Math.round(gg.fitness-before);
}

/* ---------- 整轮抽签（1203.9 抽签动画用） ----------
   开赛前一周，把这一轮的全部对阵一次性抽出来：Fisher-Yates 洗牌后
   两两配对，玩家那场也在其中。结果缓存在 st.drawnRound，结算时
   （cupPlayRound）直接沿用 —— 动画里看到的对阵就是真正要踢的对阵，
   不能动画抽一套、开打又抽一套。

   抽签走独立流（cupWithAIRng），不走主流：动画播几次、面板开几次，
   都不改变玩家比赛/训练的随机序列。同 seed 同签表 → 同对阵。 */
function cupDrawRound(st,rIdx){
  const def=CUP_DEFS[st.id];
  const rd=def.rounds[rIdx];
  if(!rd) return null;
  if(st.drawnRound&&st.drawnRound.rIdx===rIdx) return st.drawnRound;
  const parts=cupParticipants(st,rIdx);
  if(!parts.length) return null;
  const drawn=cupWithAIRng(st,()=>cupDrawPairs(parts));
  const me=parts.find(t=>t.isPlayer);
  let myPair=null;
  if(me){
    myPair=drawn.pairs.find(pr=>pr.h===me||pr.a===me)||null;
    if(!myPair&&drawn.bye===me) myPair={bye:true};
  }
  st.drawnRound={rIdx,week:rd.week,roundName:rd.name,
    pairs:drawn.pairs,bye:drawn.bye,myPair};
  return st.drawnRound;
}
/* ---------- 玩家本场对阵：生成 pending ----------
   只生成对阵，不掷 AI 半区 —— AI 半区在玩家那场结算时才跑。

   1203.9：对阵必须与「开赛前一周抽签动画」公布的整轮签表一致 ——
   先取 cupDrawRound 的缓存（动画已抽过），没有才现场抽整轮。
   玩家那场从整轮配对里找，不再单独 pick 对手：否则动画说踢 A、
   开打变 B，决策依据被抽掉。抽签仍走独立流，不污染主流。 */
function cupPreparePending(week,g){
  const gg=g||G;
  const list=cupRoundsAtWeek(week,gg);
  if(!list.length) return null;
  const {id,st,rIdx,rd}=list[0];
  if(st.pending&&st.pending.roundIdx===rIdx) return st.pending;
  const parts=cupParticipants(st,rIdx);
  const me=parts.find(t=>t.isPlayer);
  if(!me){
    /* 玩家队不在这一轮（数据异常兜底）：标记出局，交由 AI 推进 */
    st.alive=false;
    return null;
  }
  const drawn=cupDrawRound(st,rIdx);
  const mp=drawn&&drawn.myPair;
  if(!mp||mp.bye){
    /* 轮空（整轮抽签抽到 bye，或只剩玩家一队）：直接晋级 */
    st.pending={roundIdx:rIdx,opp:null,home:true,appearance:null,bye:true,
      cupId:id,roundName:rd.name};
    return st.pending;
  }
  const opp=mp.h===me?mp.a:mp.h;
  st.pending={roundIdx:rIdx,opp,home:mp.h===me,appearance:null,bye:false,
    cupId:id,roundName:rd.name};
  return st.pending;
}
/* 本周待打的杯赛（已生成对阵则直接返回）。
   1203.11：走 cupWeekNow —— 揭幕周未踢时问的是 week 0（社区盾），
   而不是联赛第 1 周。这样社区盾天然排在联赛第一场之前。 */
function cupPendingThisWeek(g){
  const gg=g||G;
  if(!gg||!gg.cups) return null;
  const week=cupWeekNow(gg);
  const list=cupRoundsAtWeek(week,gg);
  if(!list.length) return null;
  const st=list[0].st;
  if(st.pending&&st.pending.roundIdx===list[0].rIdx) return st.pending;
  return cupPreparePending(week,gg);
}
/* ---------- 下周抽签（1203.9 抽签动画） ----------
   开赛前一周：查下一周有哪些杯赛轮次，把整轮对阵抽出来。
   返回 [{id,def,st,rIdx,rd,draw}]；draw 即 cupDrawRound 的缓存。
   抽签走独立流 —— 动画播几次都不动主流。 */
function cupDrawsNextWeek(g){
  const gg=g||G;
  if(!gg||!gg.cups) return [];
  /* 1203.11：揭幕周（社区盾）没有「上一周」——它就是赛季第一场，
     抽签在开档后第一次点「继续」时播。此时要抽的是 week 0 本身，
     而不是 viewRound+2（那会跳到联赛第 2 周，把社区盾漏掉）。 */
  const week=shieldPending(gg)?SHIELD_WEEK:(viewRound+2);
  const list=cupRoundsAtWeek(week,gg);
  const out=[];
  list.forEach(({id,def,st,rIdx,rd})=>{
    const draw=cupDrawRound(st,rIdx);
    if(draw) out.push({id,def,st,rIdx,rd,draw});
  });
  return out;
}
/* 抽签展示数据：把 draw 里的球队对象转成 {name,tier,idx,isPlayer}，
   供动画/面板渲染。主对阵（玩家那场）单独标出。
   Phase D：idx 必须透传 —— 队徽按 <tier>-<idx>.png 命名，
   只留 name 会让杯赛/抽签处找不到徽（底层 cupTierStrength 本来就带 idx）。 */
function cupDrawView(entry){
  const d=entry.draw;
  const slim=t=>t?{name:t.name,tier:t.tier,idx:t.idx,crestKey:t.crestKey,isPlayer:!!t.isPlayer}:null;
  const pairs=d.pairs.map(pr=>({h:slim(pr.h),a:slim(pr.a),
    mine:!!(pr.h.isPlayer||pr.a.isPlayer)}));
  return {cupId:entry.id,cupName:entry.def.name,roundName:d.roundName,
    week:d.week,pairs,bye:slim(d.bye),
    myPair:d.myPair&&!d.myPair.bye?{
      opp:slim(d.myPair.h.isPlayer?d.myPair.a:d.myPair.h),
      home:d.myPair.h.isPlayer
    }:null,
    myBye:!!(d.myPair&&d.myPair.bye)};
}

/* ---------- 出场方式 ---------- */
function cupNormalizeAppearance(a){
  return (a==='rotate'||a==='rest')?a:'play';
}
/* 1203.9：杯赛出场由教练决定，一视同仁按球员定位 ——
   与联赛同一套出场计划（appearancePlan）：核心首发踢到体能见底、
   常规先发首发到点换下、有用一员替补登场。没体能就在场上被换下，
   不再让玩家手选「出场/轮换/轮休」。此函数保留接口（旧测试引用），
   语义改为恒等 play。 */
function cupAutoAppearance(g){ return 'play'; }

/* ---------- 加时赛 ----------
   30 分钟：球队进球按 1/3 期望的泊松；玩家个人有 1~2 个关键点。
   直接改写传入的 m（追加 beats / 统计 / 体能），不重跑 simMatch ——
   重跑会把 90 分钟的数据再算一遍。 */
function cupExtraTime(m,oppTeam,g){
  const gg=g||G;
  if(!m||!m.played) return m;
  const xg=m.xg||{my:1.3,opp:1.1};
  const lamMy=xg.my*CUP_ET_COST_RATIO, lamOpp=xg.opp*CUP_ET_COST_RATIO;
  let myAdd=leaguePoisson(lamMy), oppAdd=leaguePoisson(lamOpp);
  /* 个人加时产出：按「关键处理比例 × 转化率 × 1.5 个关键点」估一份期望，
     再掷骰决定是否真的由他完成。体能已在 90 分钟见底的人几乎不可能再进球。 */
  const fitPct=fitPctOf(gg,m.fitAfter);
  const persMul=clamp(fitPct/60,0,1);
  let etGoals=0, etAssists=0;
  const nodes=ri(1,2);
  for(let i=0;i<nodes;i++){
    const pGoal=clamp(0.16*persMul*(m.goals>=0?1:1),0,0.30);
    if(myAdd>0&&rnd()<pGoal){ etGoals++; myAdd=Math.max(0,myAdd); }
    else if(myAdd>0&&rnd()<0.10*persMul){ etAssists++; }
  }
  /* 个人进球不能超过球队加时进球 */
  if(etGoals+etAssists>myAdd){ etAssists=Math.max(0,myAdd-etGoals); }
  if(etGoals>myAdd) etGoals=myAdd;
  const etCost=Math.round(matchCostPt(gg.clubTier,gg)*CUP_ET_COST_RATIO);
  const fitAfterET=clamp(m.fitAfter-etCost,0,fitMax(gg));
  const startScore=[m.score[0],m.score[1]];
  m.score=[startScore[0]+myAdd,startScore[1]+oppAdd];
  m.goals+=etGoals; m.assists+=etAssists;
  m.minutes+=CUP_ET_MINUTES;
  m.fitAfter=fitAfterET;
  m.fitCost=(m.fitCost||0)+etCost;
  m.extraTime={goals:[myAdd,oppAdd],myGoals:etGoals,myAssists:etAssists,
    cost:etCost,minutes:CUP_ET_MINUTES};
  /* 评分：加时进球/助攻按正常杠杆加分；踢满 120 分钟本身是负担 */
  let adj=etGoals*0.45+etAssists*0.30;
  if(m.score[0]>m.score[1]&&startScore[0]===startScore[1]) adj+=0.35;  /* 加时绝杀 */
  m.rating=clamp(Math.round((m.rating+adj)*10)/10,4.2,9.9);
  m.win=m.score[0]>m.score[1]; m.draw=m.score[0]===m.score[1];
  if(m.contribution){
    m.contribution.atk=Math.round((m.contribution.atk+etGoals*1.0)*10)/10;
    m.contribution.org=Math.round((m.contribution.org+etAssists*0.8)*10)/10;
  }
  /* 追加转播拍：加时开始 / 加时进球 / 加时结束 */
  if(Array.isArray(m.beats)){
    m.beats.push({type:'etStart',minute:91,
      text:'九十分钟没能分出胜负。加时赛——谁的腿还剩力气，谁就带走这场比赛。'});
    if(myAdd>0||oppAdd>0){
      m.beats.push({type:'etGoal',minute:105,side:myAdd>0?0:1,
        score:[m.score[0],m.score[1]],rating:m.rating,
        text:myAdd>0
          ?(etGoals>0?'加时赛里你站了出来——皮球入网的那一刻，全身的疲惫都值了。'
                     :'加时赛里队友咬下了关键一口，替补席全都跳了起来。')
          :'对手在加时赛里抓住了机会。腿像灌了铅，你只能看着皮球滚进网窝。'});
    }
    m.beats.push({type:'etEnd',minute:120,score:[m.score[0],m.score[1]],rating:m.rating,
      text:m.score[0]===m.score[1]
        ?'一百二十分钟还是平局。点球大战——现在比的是心脏。'
        :(m.score[0]>m.score[1]?'加时终场哨响，你们熬到了最后。有人直接躺倒在草皮上。'
                              :'加时终场哨响，差的那一口气，终究没能补上。')});
    /* 终场拍同步到 120 分钟口径 */
    const ft=m.beats.find(b=>b.type==='fulltime');
    if(ft){
      ft.minute=120; ft.score=[m.score[0],m.score[1]]; ft.rating=m.rating;
      ft.goals=m.goals; ft.assists=m.assists; ft.minutes=m.minutes;
      ft.win=m.win; ft.draw=m.draw;
    }
  }
  return m;
}

/* ---------- 点球大战 ----------
   玩家参与：主罚手必罚，其他位置按概率被安排一罚。
   罚进概率由射门/镇定决定（现实点球命中率约 75%）。
   球队整体命中率略受双方强度影响，但接近抛硬币 —— 点球是运气与心理。 */
function cupPenalties(m,oppTeam,g){
  const gg=g||G;
  const myAtk=(m.xg&&m.xg.my)||1.3, oppAtk=(m.xg&&m.xg.opp)||1.1;
  const edge=clamp((myAtk-oppAtk)*0.05,-0.05,0.05);
  /* 个人罚球质量：射门 + 镇定（精神线在点球里真的有用） */
  const fin=(gg.attr.finishing!=null?gg.attr.finishing:(gg.attr.technique||10));
  const comp=(gg.attr.composure!=null?gg.attr.composure:10);
  const lm=leagueMean('composure',gg.clubTier);
  const mySkill=clamp(0.75+((fin+comp)/2-lm)*0.020,0.55,0.92);
  const pTeamH=clamp(0.75+edge,0.62,0.86);
  const pTeamA=clamp(0.75-edge,0.62,0.86);
  /* 玩家是否主罚：定位球主罚手必罚；否则 55% 概率安排一罚 */
  const isTaker=(gg.spTask==='taker');
  const takes=m.played&&(isTaker||rnd()<0.55);
  let h=0,a=0, myKick=null, decisive=false;
  const kicks=[];
  for(let i=0;i<CUP_PEN_ROUNDS;i++){
    let scored;
    if(takes&&i===CUP_PEN_ROUNDS-1){
      scored=rnd()<mySkill;
      myKick={round:i+1,scored};
    }else{
      scored=rnd()<pTeamH;
    }
    if(scored) h++;
    kicks.push({side:0,round:i+1,scored,mine:takes&&i===CUP_PEN_ROUNDS-1});
    const aScored=rnd()<pTeamA;
    if(aScored) a++;
    kicks.push({side:1,round:i+1,scored:aScored,mine:false});
  }
  let guard=0;
  while(h===a&&guard<20){
    const hs=rnd()<pTeamH, as=rnd()<pTeamA;
    if(hs) h++;
    if(as) a++;
    kicks.push({side:0,round:CUP_PEN_ROUNDS+guard+1,scored:hs,mine:false});
    kicks.push({side:1,round:CUP_PEN_ROUNDS+guard+1,scored:as,mine:false});
    guard++;
  }
  if(h===a){ if(rnd()<0.5){h++;} else {a++;} }
  const win=h>a;
  /* 制胜点球：玩家那一罚之后直接分出胜负 */
  if(myKick&&myKick.scored&&win){
    decisive=true;
    m.rating=clamp(Math.round((m.rating+0.40)*10)/10,4.2,9.9);
  }
  m.penalties={score:[h,a],win,kicks,myKick,decisive};
  m.penWin=win;
  if(Array.isArray(m.beats)){
    m.beats.push({type:'pens',minute:120,score:[m.score[0],m.score[1]],
      pens:[h,a],win,rating:m.rating,myKick,decisive,
      text:myKick
        ?(myKick.scored
          ?'你走上点球点，深吸一口气。助跑，推射——网窝颤动，你顶住了！'
          :'你走上点球点，全场安静得可怕。射门被扑出的那一刻，你不敢看记分牌。')
        :(win?'最后一罚落定，你们赢了！所有人冲进场内抱成一团。'
             :'最后一罚落定，差了那么一点。有人蹲在草皮上，久久没有起身。')});
    const ft=m.beats.find(b=>b.type==='fulltime');
    if(ft){ ft.penalties=[h,a]; ft.penWin=win; ft.rating=m.rating; }
  }
  return m;
}

/* ---------- 杯赛结算（与联赛周结算分离） ----------
   关键：杯赛绝不能调用 leaguePlayRound —— 否则杯赛比分会被记进积分榜。
   数据计入赛季/生涯总账（现实里杯赛进球算赛季进球），
   同时单独记 cupApps/cupGoals/cupAssists 供报告拆分。 */
function settleCupMatch(m,cupId,appearance,g){
  const gg=g||G;
  const st=cupState(cupId,gg);
  if(!st) return null;
  const def=CUP_DEFS[cupId];
  const pend=st.pending;
  const roundName=pend?pend.roundName:(def.rounds[st.roundIdx]||{}).name||'—';
  /* 轮空：直接晋级，不产生比赛数据 */
  if(pend&&pend.bye){
    const res=cupPlayRound(st,pend.roundIdx,null);
    st.log.push({round:roundName,opp:null,home:true,bye:true,
      score:null,result:'bye',appearance:'rest',rating:null});
    return {bye:true,round:roundName,unl:[]};
  }
  const oppName=pend&&pend.opp?pend.opp.name:'—';
  const home=pend?pend.home:true;
  /* 数据入账 */
  if(m.played){
    recordMatch(m);
    const S=gg.seasonStats;
    S.cupApps=(S.cupApps||0)+1;
    S.cupGoals=(S.cupGoals||0)+m.goals;
    S.cupAssists=(S.cupAssists||0)+m.assists;
    /* 1203.1：每项杯赛独立统计（数据面板分赛事入口） */
    if(!S.cupByComp||typeof S.cupByComp!=='object') S.cupByComp={};
    const cb=S.cupByComp[cupId]||(S.cupByComp[cupId]={apps:0,goals:0,assists:0,minutes:0,ratings:[],motm:0});
    cb.apps++; cb.goals+=m.goals; cb.assists+=m.assists;
    cb.minutes=(cb.minutes||0)+(m.minutes||0);
    cb.ratings.push(m.rating);
    if(m.motm) cb.motm=(cb.motm||0)+1;
    if(m.contribution){
      const c=m.contribution;
      S.impactAtk=Math.round(((S.impactAtk||0)+c.atk)*10)/10;
      S.impactOrg=Math.round(((S.impactOrg||0)+c.org)*10)/10;
      S.impactDef=Math.round(((S.impactDef||0)+c.def)*10)/10;
      S.impact=Math.round((S.impactAtk+S.impactOrg+S.impactDef)*10)/10;
      m.impact=Math.round((c.atk+c.org+c.def)*10)/10;
    }
    gg.perfAvg=(gg.perfAvg>0)?perfAvgOf(gg)*0.6+m.rating*0.4:m.rating;
  }
  gg.fitness=clamp(m.fitAfter,0,fitMax(gg));
  /* 比赛成长：杯赛同样给经验，但对手级别决定学习量
     （英超队打全国联赛的杯赛，学不到东西 —— 与 matchGrowth 的级别逻辑一致） */
  const growthUps=m.played?matchGrowth(m):[];
  /* 胜负判定：常规赛 → 加时 → 点球 */
  let win=m.score[0]>m.score[1];
  const et=m.extraTime?m.extraTime.goals:null;
  const pens=m.penalties?m.penalties.score:null;
  if(m.score[0]===m.score[1]&&pens) win=!!m.penWin;
  /* 推进签表（AI 半区在此刻才掷骰） */
  const res=cupPlayRound(st,pend?pend.roundIdx:st.roundIdx,
    {win,score:[m.score[0],m.score[1]],et,pens});
  /* 战绩记录 */
  st.log.push({round:roundName,opp:oppName,home,
    score:[m.score[0],m.score[1]],result:win?'win':'out',
    appearance,rating:m.played?m.rating:null,
    goals:m.goals||0,assists:m.assists||0,minutes:m.minutes||0,
    played:!!m.played,injured:!!m.injured,et,pens,impact:m.impact||0});
  /* 巨人杀手：淘汰高两级别以上的对手 */
  let giantKill=false;
  if(win&&pend&&pend.opp&&pend.opp.tier>=gg.clubTier+2) giantKill=true;
  /* 夺冠 / 进决赛：声望 + 奖杯 */
  const unl=[];
  const isFinal=(pend&&pend.roundIdx===def.rounds.length-1);
  if(isFinal){
    if(win){
      /* 1205.0b：kind:'cup' 是冠军室的分组键（联赛为 kind:'league'）。
         cup 字段本来就有，这里只补 kind，让两类奖杯走同一套聚合口径。 */
      gg.trophies.push({year:2026+gg.season-1,name:def.name+'冠军',kind:'cup',cup:cupId});
      gg.rep=clamp(gg.rep+def.repWin,0,100);
      /* 双冠：同季联赛也夺冠（联赛冠军在 advanceSeason 才判定，
         这里先记标记，季末统一补成就） */
      gg.cupDoublePending=true;
    }else if(def.repFinal){
      gg.rep=clamp(gg.rep+def.repFinal,0,100);
    }
  }
  /* 成就 */
  const A=gg.achievements;
  const add=id=>{
    if(A[id]) return;
    const d=ACHIEVEMENTS.find(a=>a.id===id);
    if(d){ A[id]=true; unl.push(d); }
  };
  if(isFinal&&win){
    add('cup_first');
    if(cupId==='fa') add('fa_win');
    if(cupId==='lc') add('lc_win');
    if(cupId==='shield') add('shield_win');
    if(cupId==='euro') add('euro_win');   /* 1205.19 C1 */
  }
  if(giantKill) add('giant_kill');
  if(m.penalties&&m.penalties.decisive) add('pen_hero');
  if(m.played&&m.goals>0){
    add('first_goal');
    if(m.goals>=3) add('hat_trick');
    if(m.goals>=5) add('five_goal');
  }
  if(m.played&&m.rating>=8.5) add('motm_10');
  if(m.played&&m.rating>=9.0) add('rating_9');
  /* 杯赛比赛日志（独立于联赛 matchLog，供杯赛面板展示）。
     1203.11：揭幕周（社区盾）记 week 0，与联赛第 1 周区分开。 */
  if(!Array.isArray(gg.cupLog)) gg.cupLog=[];
  gg.cupLog.push({cup:cupId,cupName:def.name,round:roundName,opp:oppName,home,
    score:[m.score[0],m.score[1]],rating:m.played?m.rating:null,
    goals:m.goals||0,assists:m.assists||0,minutes:m.minutes||0,
    played:!!m.played,win,appearance,et,pens,
    week:(cupId==='shield')?SHIELD_WEEK:(viewRound+1)});
  if(gg.cupLog.length>40) gg.cupLog.shift();
  /* 1203.11：社区盾结算 → 揭幕周结束，接下来才是联赛第 1 轮。
     标记必须在这里置（而不是 UI 层），模拟/自动/手动三条路径共用。 */
  if(cupId==='shield') gg.shieldDone=true;
  updateValue(gg);
  return {win,round:roundName,opp:oppName,growthUps,unl,giantKill,
    eliminated:!st.alive&&!st.won,won:st.won&&isFinal,
    et:m.extraTime||null,pens:m.penalties||null};
}

/* ---------- AI 半区后台推进 ----------
   玩家已出局的杯赛仍要踢完（产生冠军 → 下季社区盾资格 / 新闻）。
   在联赛周结算时调用：把「周次已到但还没结算」的轮次补跑。 */
function cupAdvanceAI(upToWeek,g){
  const gg=g||G;
  if(!gg||!gg.cups) return;
  CUP_ORDER.forEach(id=>{
    const st=gg.cups[id];
    if(!st||!st.involved) return;
    const def=CUP_DEFS[id];
    /* 玩家还在签表里 → 该轮由玩家路径结算，这里不碰 */
    if(st.alive) return;
    let guard=0;
    while(st.roundIdx<def.rounds.length&&guard<20){
      const rd=def.rounds[st.roundIdx];
      if(rd.week>upToWeek) break;
      cupPlayRound(st,st.roundIdx,null);
      guard++;
    }
  });
}
/* 追平进度：读档/换队后，把「周次已过但玩家还没打」的杯赛轮次自动补完。
   玩家仍 alive 的轮次用 AI 模拟，保证不卡住周历。

   ---- 随机流隔离（关键） ----
   补进度必须快照并恢复 G.rngState。否则「读档后续踢」会因为补跑了几轮
   AI 半区而推进随机流，与「不读档续踢」产生分歧 —— 整条可复现性就断了
   （回归第 4 项正是守这条）。与 playMatch 预生成战术分支同一套做法：
   补进度是「把账补上」，不该改变玩家接下来比赛的随机序列。 */
function cupCatchUp(g,uptoRound){
  const gg=g||G;
  if(!gg||!gg.cups) return;
  /* 当前轮必须显式可传：migrateSave 阶段全局 viewRound 还没恢复（仍是 0），
     若读全局就会认为「一场比赛都没踢」，一轮都不补 —— 旧档进度追平失效。 */
  const vr=(typeof uptoRound==='number')?uptoRound
          :(typeof gg.viewRound==='number'?gg.viewRound:viewRound);
  const snap=(typeof gg.rngState==='number')?gg.rngState:null;
  /* 1203.11：揭幕战还没踢时不能补 —— 社区盾 week 0 永远「小于当前周」，
     照旧逻辑会被当成「已过去的周」直接 AI 模拟掉，玩家一场没踢就没了。
     只有确实进了联赛周（shieldDone）才允许把它补上。 */
  const keepShield=shieldPending(gg);
  CUP_ORDER.forEach(id=>{
    const st=gg.cups[id];
    if(!st||!st.involved) return;
    if(id==='shield'&&keepShield) return;
    const def=CUP_DEFS[id];
    let guard=0;
    while(st.alive&&st.roundIdx<def.rounds.length&&guard<20){
      const rd=def.rounds[st.roundIdx];
      /* 只补「已经过去的周」（当前周留给玩家手动打） */
      if(rd.week>=vr+1) break;
      if(st.roundIdx<st.myEntry){ st.roundIdx++; guard++; continue; }
      cupPlayRound(st,st.roundIdx,null);
      guard++;
    }
    /* 玩家还没进场的轮次：把 roundIdx 推到进场轮（不占周历） */
    if(st.alive&&st.roundIdx<st.myEntry) st.roundIdx=st.myEntry;
  });
  if(snap!==null) gg.rngState=snap;
}

/* ---------- 玩家杯赛周：正式引擎接口 ----------
   UI 只用这两个函数，不要自己拼 simMatch + settleCupMatch。

   ---- 为什么预览必须零随机消耗 ----
   出场选择面板会被反复打开（玩家改主意、切出去看体能再回来）。
   若预览时真的 simMatch 三版，每开一次面板就推进一次主流 ——
   「只是看了一眼」就把整季后续序列改掉了。
   所以预览只给「确定性估算」：预计分钟由出场计划算，预计消耗由
   matchCostPt × 时长比例算，两者都不掷骰。真实比分在 cupPlayWeek
   结算时才产生，那时才消耗主流（这是玩家真正参与的比赛，必须进主流）。 */
function cupWeekPreview(g){
  const gg=g||G;
  if(!gg) return null;
  const pend=cupPendingThisWeek(gg);
  if(!pend) return null;
  const def=CUP_DEFS[pend.cupId];
  const fitPct=fitPctOf(gg,gg.fitness);
  const fullCost=matchCostPt(gg.clubTier,gg);
  /* 注意：不能调 appearancePlan()：它内部 ri(65,80) 会掷骰，
     预览每开一次就推进一次主流。这里直接读 ROLE_PLAN 取确定值。 */
  const rp=ROLE_PLAN[gg.roleId]||ROLE_PLAN.squad;
  const playMin=rp.start?(rp.subAt?72:90):(rp.from?90-rp.from:45);
  /* 1203.9：出场按定位自动安排，预览只给「按定位出战」这一种的体能账。
     options 三档保留（旧测试/内部兜底引用），chosen 恒为 play。 */
  /* 1203.11：揭幕周（社区盾）踢完只有周日一天休息，本周没有联赛。
     预览里的「下一场开场体能」按真实恢复天数算，不能一律当 2 天。 */
  const shieldWk=shieldPending(gg);
  const recDays=shieldWk?1:2;
  const opts=['play','rotate','rest'].map(id=>{
    const d=CUP_APPEARANCE[id];
    let minutes=0, cost=0;
    if(id==='play'){ minutes=playMin; cost=Math.round(fullCost*minutes/90); }
    else if(id==='rotate'){ minutes=45; cost=Math.round(fullCost*0.5); }
    const after=clamp(gg.fitness-cost,0,fitMax(gg));
    /* 杯赛（周三）与联赛（周六）之间隔 2 天恢复；揭幕周只有周日 1 天。
       下一场开场体能 = 本场赛后 + recDays 个休息日回血（轮休已补满，不再叠加）。 */
    const leagueFit=id==='rest'?fitMax(gg)
      :clamp(after+fitMax(gg)*fitRecoverRest(gg)/100*recDays,0,fitMax(gg));
    return {id,name:d.name,desc:d.desc,minutes,cost,
      fitAfterPct:fitPctOf(gg,after),
      leagueFitPct:fitPctOf(gg,leagueFit),
      /* 联赛那场开场还剩多少体能 */
      leagueReady:fitPctOf(gg,leagueFit)>=60};
  });
  return {
    cupId:pend.cupId, cupName:def.name, roundName:pend.roundName,
    opp:pend.opp?pend.opp.name:null, oppTier:pend.opp?pend.opp.tier:null,
    oppIdx:pend.opp&&pend.opp.idx!=null?pend.opp.idx:null,
    oppCrestKey:pend.opp&&pend.opp.crestKey?pend.opp.crestKey:null,
    home:pend.home, bye:!!pend.bye,
    /* 跨级别提示：巨人杀手 / 硬仗 */
    tierGap:pend.opp?(pend.opp.tier-gg.clubTier):0,
    isFinal:pend.roundIdx===def.rounds.length-1,
    fitPct, options:opts,
    chosen:'play',
    recommend:'play',
    roleName:rp.name,
    trainCostMul:weekTrainCostMul(gg),
    /* 1203.11：揭幕周踢完就是周日休息（1 天），不是双赛周的周四→周六。 */
    recoverDays:recDays,
    shield:shieldWk,
    week:cupWeekNow(gg)
  };
}
/* 选定出场方式（只写 pending，不结算）。1203.9 起手动流程不再调用，
   接口保留兼容旧档/旧测试。 */
function cupChooseAppearance(id,g){
  const gg=g||G;
  const pend=cupPendingThisWeek(gg);
  if(!pend) return null;
  pend.appearance=cupNormalizeAppearance(id);
  return pend.appearance;
}
/* 结算本周杯赛：模拟 → 加时/点球 → 入账 → 推进签表。
   1203.9：出场一视同仁按球员定位（appearance 省略即 play，
   走联赛同一套 appearancePlan，没体能就在场上被换下）。
   显式传 rotate/rest 仅供内部兜底与旧测试。
   返回 {m,res,pend}；res 为 settleCupMatch 的结果（含成就/成长/淘汰）。 */
function cupPlayWeek(appearance,g){
  const gg=g||G;
  if(!gg) return null;
  const pend=cupPendingThisWeek(gg);
  if(!pend) return null;
  let app=cupNormalizeAppearance(appearance||'play');
  /* 1205.0c 伤缺观战：在伤 → 强制走「球队照常比赛、你不登场」分支
     （与轮休同一套 AI 对局），但强度剔除球员份额、体能不补满 ——
     伤缺不是轮休，没有「完整休息」的收益。杯赛不推进 viewRound，
     康复倒数只在联赛周结算（advancePlayerInjury）里走。 */
  const injured=playerInjured(gg);
  if(injured) app='rest';
  pend.appearance=app;
  const st=cupState(pend.cupId,gg);
  const def=CUP_DEFS[pend.cupId];
  /* 轮空：不产生比赛，直接晋级 */
  if(pend.bye){
    const m={played:false,score:[0,0],goals:0,assists:0,minutes:0,rating:6.0,
      fitAfter:gg.fitness,win:true,draw:false,beats:[]};
    const res=settleCupMatch(m,pend.cupId,'rest',gg);
    return {m,res,bye:true,recovered:0};
  }
  let me=st.pool.find(t=>t.isPlayer)||{atk:1.1,def:1.0,style:'balanced'};
  let m;
  if(app==='rest'){
    /* 伤缺：把「我」换成基本盘（剔除球员份额），对手照常 */
    if(injured){
      const b=teamBaseOnly(me);
      me=Object.assign({},me,{atk:b.atk,def:b.def});
    }
    /* 轮休：球队照常比赛，玩家不登场。零消耗、完整休息。
       球队胜负走 AI 对局（含加时/点球），但用主流 —— 这是本周真实赛程。 */
    const r=cupSimAITie(pend.home?me:pend.opp, pend.home?pend.opp:me, def);
    const myHome=pend.home;
    const myGoals=myHome?r.gh:r.ga, oppGoals=myHome?r.ga:r.gh;
    const win=r.winner===me;
    m={played:false,score:[myGoals,oppGoals],goals:0,assists:0,minutes:0,
      rating:6.0,fitAfter:fitMax(gg),win,draw:myGoals===oppGoals,beats:[],
      rested:true,et:r.et,pens:r.pens,penWin:r.pens?win:null};
    /* 轮休把体能补满：这是「完整休息」的实际收益。
       伤缺例外 —— 体能保持现状（伤期训练/恢复照常走自己的账）。 */
    if(injured){ m.rested=false; m.injured=true; m.fitAfter=gg.fitness; m.injuryWeeks=gg.playerInjury.weeks; }
    else m.fitAfter=fitMax(gg);
  }else{
    const plan=app==='rotate'?CUP_ROTATE_PLAN:null;
    m=simMatch(gg,pend.opp.name,pend.home,'normal',null,
      {oppTeam:pend.opp,planOverride:plan});
    if(!m||!Array.isArray(m.beats)){
      m=simMatch(gg,pend.opp.name,pend.home,'normal',null,
        {oppTeam:pend.opp,planOverride:plan});
    }
    /* 淘汰赛必须分胜负：平局 → 加时 → 点球 */
    if(m.score[0]===m.score[1]){
      if(!def.noExtraTime) cupExtraTime(m,pend.opp,gg);
      if(m.score[0]===m.score[1]) cupPenalties(m,pend.opp,gg);
    }
  }
  m.cupId=pend.cupId; m.cupName=def.name; m.cupRound=pend.roundName;
  const res=settleCupMatch(m,pend.cupId,app,gg);
  /* 1203.1：杯赛（周三）与联赛（周六）之间隔 2 天恢复。
     杯赛入账后立刻按休息日恢复率回血 —— 联赛开场时玩家看到的是
     「休了两天」的体能，而不是杯赛终场哨响时的残血。
     轮休已在 settleCupMatch 里补满，这里不再叠加。
     标记 cupRecoveredRound：prepareMatchFitness 看到它就不再按 6 天补，
     避免双赛周重复计恢复。 */
  /* 1203.11：揭幕周（社区盾）踢完补的是周日那一天，本周没有联赛 ——
     这个标记是给「同一周的联赛开场前别重复补」用的，揭幕周不适用。
     而且揭幕周与联赛第 1 周的 viewRound 都是 0，若照记 0，
     第 1 周没训练时 prepareMatchFitness 会误判「已补过」而跳过纯恢复。
     所以揭幕周记 -1（不属于任何联赛周）。 */
  const wasShield=!!(gg.weekFitPlan&&gg.weekFitPlan.shield);
  const recovered=(app==='rest')?0:cupLeagueRecovery(gg);
  gg.cupRecoveredRound=wasShield?-1:viewRound;
  return {m,res,pend:{cupId:pend.cupId,roundName:pend.roundName,
    /* 1203.19：opp 保留完整对象（含 crestKey）—— 旧版只留 name 字符串，
       模拟过场行拿不到对手队徽键，杯赛行徽加载不出来。
       读 pend.opp.name 的旧调用方不受影响（对象上仍有 name）。 */
    opp:pend.opp||null,home:pend.home},appearance:app,recovered};
}

/* ---------- 赛季末归档 ---------- */
function cupArchiveSeason(g){
  const gg=g||G;
  if(!gg) return;
  if(!gg.cupHistory) gg.cupHistory={};
  CUP_ORDER.forEach(id=>{
    const st=gg.cups?gg.cups[id]:null;
    const def=CUP_DEFS[id];
    gg.cupHistory[id]={
      season:gg.season,
      champion:st?st.champion:null,
      myResult:st?(st.won?'champion':(st.eliminated||'未参赛')):'未参赛',
      won:!!(st&&st.won),
      log:st?st.log.slice():[]
    };
    /* 决赛场地/冠军新闻：记一条事件 */
    if(st&&st.champion&&st.involved){
      if(!Array.isArray(gg.eventsLog)) gg.eventsLog=[];
      gg.eventsLog.push({season:gg.season,type:'cup',
        text:`${def.name}冠军：${st.champion}${st.won?'（你的球队）':''}`});
    }
  });
}

/* ---------- UI 只读视图 ---------- */
/* 杯赛总览：每项的进度/下一轮/状态 */
function cupViewAll(g){
  const gg=g||G;
  if(!gg) return [];
  return CUP_ORDER.map(id=>{
    const def=CUP_DEFS[id];
    const st=gg.cups?gg.cups[id]:null;
    if(!st||!st.involved){
      return {id,name:def.name,short:def.short,available:false,
        reason:cupEligible(def,gg.clubTier)?'本届无资格':'本级别无此赛事'};
    }
    const total=def.rounds.length;
    const nextRd=def.rounds[st.roundIdx]||null;
    const myNext=st.alive?def.rounds[Math.max(st.roundIdx,st.myEntry)]:null;
    return {
      id,name:def.name,short:def.short,available:true,
      alive:st.alive,won:st.won,champion:st.champion,
      eliminated:st.eliminated,
      roundIdx:st.roundIdx,total,
      nextRound:myNext?myNext.name:null,
      nextWeek:myNext?myNext.week:null,
      entered:st.roundIdx>=st.myEntry,
      log:st.log.slice(),
      pending:st.pending
    };
  });
}
/* 本周杯赛摘要（主界面格子用） */
function cupWeekSummary(g){
  const gg=g||G;
  if(!gg) return null;
  const pend=cupPendingThisWeek(gg);
  if(!pend) return null;
  const def=CUP_DEFS[pend.cupId];
  return {cupId:pend.cupId,cupName:def.name,roundName:pend.roundName,
    opp:pend.opp?pend.opp.name:null,oppTier:pend.opp?pend.opp.tier:null,
    oppIdx:pend.opp&&pend.opp.idx!=null?pend.opp.idx:null,
    oppCrestKey:pend.opp&&pend.opp.crestKey?pend.opp.crestKey:null,
    home:pend.home,bye:!!pend.bye,appearance:pend.appearance};
}
/* 赛季杯赛统计（报告用） */
function cupSeasonStats(g){
  const gg=g||G;
  const S=gg&&gg.seasonStats?gg.seasonStats:{};
  return {apps:S.cupApps||0,goals:S.cupGoals||0,assists:S.cupAssists||0};
}
/* 赛季杯赛战绩摘要（写进 seasonSummary，供成绩单展示）。
   每项：走到哪一轮 / 是否夺冠 / 是否参赛。 */
function cupSeasonSummary(g){
  const gg=g||G;
  const out={};
  CUP_ORDER.forEach(id=>{
    const st=gg&&gg.cups?gg.cups[id]:null;
    const def=CUP_DEFS[id];
    if(!st||!st.involved){ out[id]={name:def.name,joined:false}; return; }
    out[id]={
      name:def.name, joined:true,
      won:!!st.won,
      reached:st.won?'冠军':(st.eliminated||'进行中'),
      rounds:st.log.length
    };
  });
  return out;
}