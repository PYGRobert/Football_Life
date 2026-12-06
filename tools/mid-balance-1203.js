/* ============================================================
   1203.16 中场双角色平衡回归
   ------------------------------------------------------------
   玩家反馈：「全能中场和后腰的数据一般，赛季也很难拿到 S。」
   探针定位（tools/_probe-mid.js，12 seed × 38 场英超）：
     · box2box 三条产出路全堵：助攻供给 0.55、不在零封白名单、
       事件偏置无 keypass —— 4.5★ impact 39 / 评级分 0.55 / A 率 8%
     · DM impact 不低（57）但评分天花板 6.83，高光只有 +0.24/+0.32
       小杠杆，没有对标帽子戏法的跳分通道 —— 5★ 零 S
     · 中场满额 52 三角色共用：对 DM 是地板、对 box2box 是天花板
   修复四件套：
     ① DEF_CS_ROLES 加 box2box（零封加成/贡献/本职压分判定）
     ② 助攻供给 box2box 0.55→0.75 + 事件偏置 keypass 1.2
     ③ 防守统治：关键防守 ≥4 次 +0.45（对标帽子戏法通道）
     ④ GRADE_TARGET_ROLE 角色细分 AM52/box2box62/DM58 +
        评分分满额 7.6→7.4（ui/engine 同口径）
   运行：node tools/mid-balance-1203.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(name,cond,detail)=>{
  if(cond){pass++;console.log('PASS',name,detail||'');}
  else{fail++;console.log('FAIL',name,detail||'');}
};
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const data=load('data.js'),eng=load('engine.js'),ui=load('ui.js');

/* ---------- A. 结构锁 ---------- */
console.log('== A. 结构锁 ==');
ok('box2box 进零封白名单', /DEF_CS_ROLES=\['DM','box2box'\]/.test(data));
ok('防守统治常量存在（≥3 次 +0.45）',
  /DEF_DOMINATE_COUNT=3/.test(data)&&/DEF_DOMINATE_BONUS=0\.45/.test(data));
ok('engine 真的发放防守统治加成',
  /if\(tackles>=DEF_DOMINATE_COUNT\) addBonus\(DEF_DOMINATE_BONUS,'防守统治'\)/.test(eng));
/* 1203.17：AM 1.00→1.15 / DM 0.30→0.45（助攻供给加强），box2box 0.75 不变 */
ok('助攻供给 box2box 0.75（AM 1.15 / DM 0.45，1203.17 加强后）', /AM:1\.15, box2box:0\.75, DM:0\.45/.test(eng));
ok('事件偏置 box2box 补 keypass 与 shot（后插上产出）',
  /box2box:\{tackle:1\.3,shot:[\d.]+,keypass:[\d.]+\}/.test(eng));
ok('事件偏置 AM 抬 shot（前腰后插上得分）',
  /AM:\{keypass:[\d.]+,shot:[\d.]+,pass:[\d.]+,tackle:0\.6\}/.test(eng));
ok('角色满额表存在且三档齐全',
  /GRADE_TARGET_ROLE=\{/.test(data)&&/AM:\{impact:52\}, box2box:\{impact:62\}, DM:\{impact:58\}/.test(data));
ok('gradeTargetOf 角色优先位置兜底',
  /function gradeTargetOf\(s\)\{/.test(data)&&/GRADE_TARGET_ROLE\[s\.role\]/.test(data));
ok('engine 评级走 gradeTargetOf', /const tgt=gradeTargetOf\(s\)\.impact/.test(eng));
ok('ui 评级走 gradeTargetOf', /const tgt=gradeTargetOf\(s\);/.test(ui));
ok('评分分满额 1.4（ui/engine 同口径，旧 1.6）',
  /clamp\(\(\(s\.avgRating\|\|5\.5\)-6\.0\)\/1\.4,0,1\)/.test(eng)
  && /clamp\(\(\(s\.avgRating\|\|5\.5\)-6\.0\)\/1\.4,0,1\)/.test(ui));
ok('seasonSummary 带 role 字段', /role:G_\.fieldRoleId\|\|null/.test(eng));
/* 1205.14 A1 改锚：retire 重定标后 sSeasons 先算进中间变量再赋给 legacy
   （公式输入与成就判据共用同一份计数）。本锁的语义不变 ——
   「S 季统计必须走 isSGradeSeason（与成绩单同口径），不得回退 seasonRating>=7.3」，
   只把逐字锚点跟进到新写法（同 p1c F5 改锚惯例）。 */
ok('传奇 S 季统计与成绩单同口径（不再用 seasonRating>=7.3）',
  /const sSeasons=G_\.history\.filter\(h=>isSGradeSeason\(h\)\)\.length/.test(eng)
  && /G_\.legacy\.sSeasons=sSeasons;/.test(eng)
  && !/h\.seasonRating>=7\.3/.test(eng));
ok('回顾面板 isDef 认角色（box2box/DM 显示零封卡）',
  (ui.match(/DEF_CS_POSITIONS\.indexOf\(s\.position\)>=0\|\|DEF_CS_ROLES\.indexOf\(s\.role\)>=0/g)||[]).length>=2);
/* 老存档兼容：summary 无 role → 回退位置满额 */
{
  const r=JSON.parse(run(`(function(){
    const old={apps:38,impact:52,avgRating:6.8,position:'中场'};
    const nw={apps:38,impact:52,avgRating:6.8,position:'中场',role:'box2box'};
    return JSON.stringify({old:gradeTargetOf(old).impact,nw:gradeTargetOf(nw).impact,
      fallback:gradeTargetOf({position:'前锋'}).impact});
  })()`));
  ok('老存档无 role 回退位置满额 52', r.old===52, JSON.stringify(r));
  ok('新档 box2box 用角色满额 62', r.nw===62);
  ok('非中场位置不受角色表影响', r.fallback===50);
}

/* ---------- B. 分布验证（8 seed × 38 场） ---------- */
const SEASON=`(function(pos,role,targetStars,seed){
  newGame('中场平衡',pos,'genius','tech',role,'none',seed);
  G.clubTier=1; G.clubIdx=8; G.roleId='key';
  ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=8;});
  const ca0=calcCA(G);
  const pct=(targetStars-3)/5+0.5;
  let zl=-4,zh=4;
  for(let i=0;i<50;i++){const zm=(zl+zh)/2;if(normCdf(zm)<pct)zl=zm;else zh=zm;}
  const targetCA=leagueCAMean(1)*STAR_BASE_RATIO+((zl+zh)/2)*PLAYER_SPREAD_CA;
  const base={}; ATTRS_BY_POS[pos].forEach(k=>{base[k]=G.attr[k];});
  const w=weightsOf(G);
  const sc=targetCA/ca0;
  const fl={};
  ATTRS_BY_POS[pos].forEach(k=>{fl[k]=base[k]*sc;});
  fl.stamina=Math.max(fl.stamina,16);
  const apply=()=>{ATTRS_BY_POS[pos].forEach(k=>{G.attr[k]=Math.max(1,Math.min(19,Math.round(fl[k])));});return calcCA(G);};
  const step=dir=>{
    let best=null,bd=-1,bv=0;
    ATTRS_BY_POS[pos].forEach(k=>{
      const cur=Math.round(fl[k]);
      if(dir>0&&cur>=19)return;
      if(dir<0&&(cur<=2||k==='stamina'))return;
      const nv=cur+dir;
      const d=Math.abs(nv-fl[k]);
      const gain=(w[k]||0)/20*300;
      const s2=gain/(d+0.05);
      if(s2>bd){bd=s2;best=k;bv=nv;}
    });
    if(!best)return false;
    fl[best]=bv;apply();return true;
  };
  apply();
  for(let guard=0;guard<60;guard++){
    const s=caStars(calcCA(G),1);
    if(s===targetStars)break;
    if(!step(s<targetStars?1:-1))break;
  }
  G.fitness=fitMax(G); G.potential=300;
  const realCA=calcCA(G);
  G.league=createLeague(1,8,null,realCA);
  fixtures=genFixture(G); viewRound=0;
  const rows=[];
  for(let r=0;r<38;r++){
    prepareMatchFitness();
    const fx=fixtures[viewRound];
    const m=simMatch(G,fx.opp,fx.home,'normal');
    m.round=viewRound;
    applyWeekResult(m,0);
    viewRound++;
    G.fitness=fitMax(G);
    rows.push({fin:m.rating,goals:m.goals,assists:m.assists,
      tackles:m.tackles,cs:m.cleanSheet?1:0});
  }
  const S=G.seasonStats;
  const summary={apps:S.apps,impact:S.impact,position:pos,role:role,
    avgRating:S.ratings.reduce((a,b)=>a+b,0)/S.ratings.length};
  return JSON.stringify({stars:caStars(realCA,1),rows,score:seasonGradeScore(summary),summary});
})`;
const N=24;   /* 1203.16：S 可达性是尾部事件，8 seed 会在边界抖动，24 seed 稳定 */
function batch(pos,role,st){
  const out=[];
  for(let i=0;i<N;i++) out.push(JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${16000+i*131})`)));
  return out;
}
console.log('\n== B. 中场三角色分布（8 seed × 38 场）==');
const mid45={},mid5={};
for(const role of ['AM','box2box','DM']){
  mid45[role]=batch('中场',role,4.5);
  mid5[role]=batch('中场',role,5);
  const a45=mid45[role],a5=mid5[role];
  const r45=avg(a45.map(r=>avg(r.rows.map(x=>x.fin))));
  const r5=avg(a5.map(r=>avg(r.rows.map(x=>x.fin))));
  const cs45=avg(a45.map(r=>avg(r.rows.map(x=>x.cs))));
  const s5=a5.filter(r=>r.score>=0.82).length;
  const a45n=a45.filter(r=>r.score>=0.64).length;
  console.log(`  ${role}: 4.5★均分 ${r45.toFixed(2)} 零封率 ${(cs45*100).toFixed(0)}% A率 ${a45n}/${N} | 5★均分 ${r5.toFixed(2)} S率 ${s5}/${N}`);
}
/* box2box 修复核心：零封产出 + 评级不再垫底 */
ok('box2box 4.5★ 有实质零封产出（≥15% 场次，旧版 0%）',
  avg(mid45.box2box.map(r=>avg(r.rows.map(x=>x.cs))))>=0.15);
/* 1203.23：差距容忍 0.10 → 0.15。用户定标前腰 10+20 后 AM 4.5★ 均分
   6.90（助攻 12.1），box2box 6.80 —— 差距 0.105 是「前腰是招牌助攻手」
   的合理体现，不是旧版「三条路全堵」的 0.3+ 失衡。 */
ok('box2box 4.5★ 均分不再低于 AM 0.15 以上（旧版三条路全堵）',
  avg(mid45.box2box.map(r=>avg(r.rows.map(x=>x.fin))))>=avg(mid45.AM.map(r=>avg(r.rows.map(x=>x.fin))))-0.15);
ok('box2box 4.5★ A 率 ≥50%（旧版 8%）',
  mid45.box2box.filter(r=>r.score>=0.64).length>=N/2);
ok('DM 4.5★ A 率 ≥50%（旧版 58% 保持）',
  mid45.DM.filter(r=>r.score>=0.64).length>=N/2);
/* S 可达性：5★ 传奇画像下中场双角色都要能拿 S */
ok('box2box 5★ S 可达（24 seed ≥2，旧版数学上不可达）',
  mid5.box2box.filter(r=>r.score>=0.82).length>=2);
ok('DM 5★ S 可达（24 seed ≥2，旧版 12 seed 零 S）',
  mid5.DM.filter(r=>r.score>=0.82).length>=2);
/* 不失控：S 不是批发 */
ok('box2box 5★ S 率 ≤75%（可达但不廉价）',
  mid5.box2box.filter(r=>r.score>=0.82).length<=N*0.75);
/* 1203.23：AM 上限 7.1 → 7.35（用户定标前腰 10+20，5★ AM 均分 7.27
   是定标的直接结果）；box2box/DM 仍守 7.1（他们的放宽已被角色权重打折）。
   「评分天花板未被抬穿」的立意保留：AM 7.35 仍低于前锋 7.43，
   且 S 率受满额门控约束（18/24，不是批发）。 */
ok('box2box/DM 5★ 均分 ≤7.1（评分天花板未被抬穿）',
  ['box2box','DM'].every(role=>avg(mid5[role].map(r=>avg(r.rows.map(x=>x.fin))))<=7.1));
ok('AM 5★ 均分 ≤7.35（1203.23 前腰 10+20 定标）',
  avg(mid5.AM.map(r=>avg(r.rows.map(x=>x.fin))))<=7.35);
/* 3.5★ 普通主力不该随便拿 A/S */
const b35=batch('中场','box2box',3.5);
ok('box2box 3.5★ 无 S（普通主力不批发评级）',
  b35.filter(r=>r.score>=0.82).length===0);
ok('box2box 3.5★ A 率 ≤50%（努力一季才够得着）',
  b35.filter(r=>r.score>=0.64).length<=N/2);
/* 防守统治高光真实触发（DM 4.5★ 关键防守 ≥3 的场次占比） */
{
  const dom=avg(mid45.DM.map(r=>r.rows.filter(x=>x.tackles>=3).length/38));
  ok('DM 防守统治场次占比 1.5%~15%（稀有高光，不是每场都发）', dom>=0.015&&dom<=0.15, (dom*100).toFixed(1)+'%');
}
/* 前锋对照：进球产量未被带偏 */
{
  const fw=batch('前锋','poacher',4.5);
  const g=avg(fw.map(r=>avg(r.rows.map(x=>x.goals))));
  ok('前锋 4.5★ 进球产量未被带偏（0.25~0.55 球/场）', g>=0.25&&g<=0.55, g.toFixed(2)+' 球/场');
}

console.log(`\n== mid-balance: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);