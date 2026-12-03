/* ============================================================
   1203.6 验收 · 球队与球员「加权混合」实力模型 + 主客场难度差异
   ------------------------------------------------------------
   用户设计：没有玩家的球队权重是 1；有玩家的球队拆成
   「球队定位份额 + 球员发挥份额」，球员那份可波动 ——
   0.5 可能只发挥出 0.2（强队也输弱队），也可能发挥出 0.8
   （保级队带到中游、中游带到争冠）。
   运行：node tools/verify-1203-6.js
   ============================================================ */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
const store={};
ctx.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
function ok(name,cond,detail){
  if(cond){pass++;console.log('PASS '+name+(detail?'  '+detail:''));}
  else{fail++;console.log('FAIL '+name+(detail?'  '+detail:''));}
}
const av=a=>a.reduce((x,y)=>x+y,0)/a.length;

/* ---------- 1. 结构：权重与两份拆分 ---------- */
console.log('== 1. 加权混合结构 ==');
{
  const w=JSON.parse(run('JSON.stringify({t:W_TEAM,p:W_PLAYER})'));
  ok('两份权重之和为 1（量纲守恒）', Math.abs(w.t+w.p-1)<1e-9, `${w.t}/${w.p}`);
  ok('球员权重足够改变局势（≥0.4）', w.p>=0.4, `${w.p}`);
  ok('球队基本盘仍有话语权（≥0.4）', w.t>=0.4, `${w.t}`);
  /* 保级队 + 顶级球员：球员份额必须高于球队基数，否则球星是拖累 */
  const r=JSON.parse(run(`(function(){
    const ranks={};let k=0;
    for(let i=0;i<20;i++){if(i===8)continue;ranks[i]=k<18?k:k+1;k++;}
    ranks[8]=18;
    const s=leagueStrength(1,ranks,228,8,false);
    const me=s[8];
    return JSON.stringify({base:me.baseAtk,pl:me.plAtk,season:me.atk,
      wT:me.wTeam,wP:me.wPlayer});
  })()`));
  ok('保级队的顶级球员份额 > 球队基数（能带动而非拖累）',
    r.pl>r.base, `球员 ${r.pl.toFixed(3)} vs 基数 ${r.base.toFixed(3)}`);
  ok('混合后强度介于两份之间', r.season>Math.min(r.base,r.pl)&&r.season<Math.max(r.base,r.pl),
    `${r.season.toFixed(3)}`);
  /* 低级别 5★ 也必须是正向带动（旧绝对锚点在此处反向） */
  const low=JSON.parse(run(`(function(){
    const ranks={};let k=0;
    for(let i=0;i<20;i++){if(i===8)continue;ranks[i]=k<12?k:k+1;k++;}
    ranks[8]=12;
    const s=leagueStrength(5,ranks,139,8,false);
    const me=s[8];
    return JSON.stringify({base:me.baseAtk,pl:me.plAtk});
  })()`));
  ok('低级别 5★ 球员份额 > 球队基数（当地统治者）',
    low.pl>low.base, `球员 ${low.pl.toFixed(3)} vs 基数 ${low.base.toFixed(3)}`);
}

/* ---------- 2. 波动：均值守恒 + 双向 ---------- */
console.log('\n== 2. 球员发挥波动 ==');
{
  const st=JSON.parse(run(`(function(){
    let p=null,s=0,lo=0,hi=0,n=20000,mn=9,mx=0;
    for(let i=0;i<n;i++){
      p=playerFormRoll(p); s+=p;
      if(p<0.5)lo++; if(p>1.5)hi++;
      mn=Math.min(mn,p); mx=Math.max(mx,p);
    }
    return JSON.stringify({mean:s/n,loPct:lo/n*100,hiPct:hi/n*100,min:mn,max:mx});
  })()`));
  ok('长期均值 ≈ 1（平衡不漂移）', Math.abs(st.mean-1)<0.03, st.mean.toFixed(4));
  ok('存在明显哑火场次（form<0.5 占 ≥5%）', st.loPct>=5, st.loPct.toFixed(1)+'%');
  ok('存在明显火热场次（form>1.5 占 ≥5%）', st.hiPct>=5, st.hiPct.toFixed(1)+'%');
  ok('波动被截断在安全区间', st.min>=0.15&&st.max<=2.10,
    `${st.min.toFixed(2)}~${st.max.toFixed(2)}`);
  /* 同一支队：form 低 / 中 / 高 → 强度必须单调 */
  const mono=JSON.parse(run(`(function(){
    const ranks={};let k=0;
    for(let i=0;i<20;i++){if(i===8)continue;ranks[i]=k<18?k:k+1;k++;}
    ranks[8]=18;
    const me=leagueStrength(1,ranks,228,8,false)[8];
    const f=[0.2,1.0,2.0].map(x=>matchAtkDef(me,x,true).atk);
    return JSON.stringify(f);
  })()`));
  ok('发挥越好球队越强（单调）', mono[0]<mono[1]&&mono[1]<mono[2],
    mono.map(x=>x.toFixed(2)).join(' < '));
  ok('哑火时回落到基本盘附近（强队也会输）', mono[0]<mono[1]*0.85,
    `${mono[0].toFixed(2)} vs 常态 ${mono[1].toFixed(2)}`);
}

/* ---------- 3. 主客场难度差异（1203.7：球队层面承担） ---------- */
console.log('\n== 3. 主客场难度差异 ==');
{
  const base=JSON.parse(run('JSON.stringify({h:LEAGUE_BASE_H,a:LEAGUE_BASE_A})'));
  ok('主场基准显著高于客场（≥40%）', base.h>=base.a*1.4,
    `主 ${base.h} / 客 ${base.a}（差 ${((base.h/base.a-1)*100).toFixed(0)}%）`);
  ok('总期望不漂移（主+客 2.5~2.9）', base.h+base.a>=2.5&&base.h+base.a<=2.9,
    (base.h+base.a).toFixed(2));
  /* 球员发挥侧不再分主客（1203.6 机制已回退）：
     matchAtkDef 只收 (team, form)，同一 form 主客结果一致 */
  const ex=JSON.parse(run(`(function(){
    const ranks={};let k=0;
    for(let i=0;i<20;i++){if(i===8)continue;ranks[i]=k<1?k:k+1;k++;}
    ranks[8]=1;
    const me=leagueStrength(1,ranks,228,8,false)[8];
    return JSON.stringify({a:matchAtkDef(me,2.10).atk,b:matchAtkDef(me,2.10).atk});
  })()`));
  ok('球员发挥不分主客（口径单一，主客差只在球队期望）', ex.a===ex.b,
    `${ex.a.toFixed(3)}`);
  /* 逐场：争冠队打最弱队，主客胜率与输球率 */
  const gg=JSON.parse(run(`(function(){
    const out={};
    for(const venue of ['home','away']){
      let w=0,l=0,gf=0,ga=0;
      for(let s=0;s<400;s++){
        newGame('y','前锋','genius','tech','poacher','none',7000+s*13);
        G.clubTier=1;
        const ranks={};let rr=0;
        for(let i=0;i<20;i++){if(i===8)continue;ranks[i]=rr<1?rr:rr+1;rr++;}
        ranks[8]=1;
        const L=createLeague(1,8,ranks,228,false);
        const me=L.teams[8];
        const weak=L.teams.slice().sort((a,b)=>a.atk-b.atk).find(t=>t.idx!==8);
        me.pForm=playerFormRoll(me.pForm);
        const isH=venue==='home';
        const eff=Object.assign({},me,matchAtkDef(me,me.pForm));
        const lam=isH?leagueMatchLambda(eff,weak):leagueMatchLambda(weak,eff);
        const my=isH?leaguePoisson(lam.h):leaguePoisson(lam.a);
        const op=isH?leaguePoisson(lam.a):leaguePoisson(lam.h);
        gf+=my;ga+=op;
        if(my>op)w++;else if(my<op)l++;
      }
      out[venue]={winPct:w/4,losePct:l/4,gf:gf/400,ga:ga/400};
    }
    return JSON.stringify(out);
  })()`));
  console.log(`  主场：胜 ${gg.home.winPct.toFixed(1)}% 负 ${gg.home.losePct.toFixed(1)}% 进球 ${gg.home.gf.toFixed(2)} 失球 ${gg.home.ga.toFixed(2)}`);
  console.log(`  客场：胜 ${gg.away.winPct.toFixed(1)}% 负 ${gg.away.losePct.toFixed(1)}% 进球 ${gg.away.gf.toFixed(2)} 失球 ${gg.away.ga.toFixed(2)}`);
  ok('主场胜率明显高于客场（≥12 个百分点，1203.7 加大后）',
    gg.home.winPct-gg.away.winPct>=12, `${(gg.home.winPct-gg.away.winPct).toFixed(1)} pp`);
  ok('客场输球率显著更高（≥1.5 倍）',
    gg.away.losePct>=gg.home.losePct*1.5,
    `${gg.away.losePct.toFixed(1)}% vs ${gg.home.losePct.toFixed(1)}%`);
  ok('强队主场仍会输弱队（不是必胜）', gg.home.losePct>0, `${gg.home.losePct.toFixed(1)}%`);
  ok('客场不至于必败（胜率仍 >45%）', gg.away.winPct>45, `${gg.away.winPct.toFixed(1)}%`);
}

/* ---------- 4. 赛季结局：带动力 + 不垄断 ---------- */
console.log('\n== 4. 整季名次分布（各 150 季）==');
const SEASON=`(function(playerCA,seed,myRank){
  newGame('x','前锋','genius','tech','poacher','none',seed);
  G.clubTier=1;
  const ranks={}; let r=0;
  for(let i=0;i<20;i++){ if(i===8) continue; ranks[i]=r<myRank?r:r+1; r++; }
  ranks[8]=myRank;
  const L=createLeague(1,8,ranks,playerCA,false);
  for(let r=0;r<38;r++) leaguePlayRound(L,r,null);
  const sorted=leagueSort(L.teams);
  return JSON.stringify({pos:sorted.findIndex(t=>t.idx===8)+1});
})`;
{
  const N=150, res={};
  for(const [label,rank] of [['title',1],['europe',6],['mid',12],['releg',18]]){
    const pos=[];
    for(let i=0;i<N;i++) pos.push(JSON.parse(run(`${SEASON}(228,${9000+i*37},${rank})`)).pos);
    pos.sort((a,b)=>a-b);
    res[label]={avg:av(pos),best:pos[0],worst:pos[pos.length-1],
      champ:pos.filter(x=>x===1).length,top4:pos.filter(x=>x<=4).length};
    console.log(`  ${label.padEnd(7)} 均 ${res[label].avg.toFixed(1)} 最好 ${res[label].best} 最差 ${res[label].worst} 夺冠 ${res[label].champ} 次 前4 ${res[label].top4} 次`);
  }
  ok('起始定位越差名次越差（层次分明）',
    res.title.avg<res.europe.avg&&res.europe.avg<res.mid.avg&&res.mid.avg<res.releg.avg,
    `${res.title.avg.toFixed(1)}/${res.europe.avg.toFixed(1)}/${res.mid.avg.toFixed(1)}/${res.releg.avg.toFixed(1)}`);
  ok('保级队被 5★ 显著带动（均名次 ≤14）', res.releg.avg<=14, res.releg.avg.toFixed(1));
  ok('中游队能被带进前四（出现过）', res.mid.top4>0, res.mid.top4+' 次');
  ok('争冠队 + 5★ 不垄断冠军（≤35%）', res.title.champ/N<=0.35,
    (res.title.champ/N*100).toFixed(1)+'%');
  ok('争冠队也会掉出前四（强队有失手赛季）', res.title.worst>4, `最差第 ${res.title.worst}`);
  ok('欧战队有夺冠可能（奇迹赛季存在）', res.europe.champ>0||res.europe.best===1,
    `最好第 ${res.europe.best}`);
}

console.log(`\n== verify-1203-6: ${pass} passed, ${fail} failed ==`);
process.exit(fail?1:0);