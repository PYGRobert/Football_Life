/* ============================================================
   联赛内核 · 校准工具（node tools/league-sim.js）
   ------------------------------------------------------------
   用「攻防强度比 × 泊松」模拟一整个联赛，输出：
   · 积分分布（是否像真实联赛）
   · 赛果结构（主胜/平/客胜、场均进球）
   · 分层对阵（强队打弱队到底几成胜率）
   · 打法相克矩阵（同强度、不同风格）
   · 实力与名次的相关系数
   改参数后重跑即可验证，不依赖游戏本体。
   ============================================================ */
const SEASONS = 2000;
const K = 1.4, BASE_H = 1.52, BASE_A = 1.14;

const RAW = [
  { name:'Manchester City',   ca:193, atk:1.62, def:0.86, style:'control'  },
  { name:'Arsenal',           ca:191, atk:1.52, def:0.84, style:'control'  },
  { name:'Liverpool',         ca:190, atk:1.58, def:0.95, style:'press'    },
  { name:'Chelsea',           ca:182, atk:1.30, def:1.00, style:'control'  },
  { name:'Tottenham',         ca:180, atk:1.34, def:1.12, style:'press'    },
  { name:'Manchester United', ca:179, atk:1.18, def:1.10, style:'direct'   },
  { name:'Aston Villa',       ca:178, atk:1.28, def:1.02, style:'direct'   },
  { name:'Newcastle',         ca:177, atk:1.24, def:1.04, style:'press'    },
  { name:'Brighton',          ca:170, atk:1.12, def:1.08, style:'control'  },
  { name:'West Ham',          ca:168, atk:1.06, def:1.16, style:'lowblock' },
  { name:'Fulham',            ca:164, atk:1.00, def:1.12, style:'balanced' },
  { name:'Bournemouth',       ca:163, atk:1.04, def:1.14, style:'press'    },
  { name:'Crystal Palace',    ca:163, atk:0.96, def:1.06, style:'lowblock' },
  { name:'Brentford',         ca:160, atk:1.02, def:1.18, style:'direct'   },
  { name:'Everton',           ca:158, atk:0.88, def:1.08, style:'lowblock' },
  { name:'Wolves',            ca:157, atk:0.90, def:1.14, style:'lowblock' },
  { name:'Nottingham Forest', ca:156, atk:0.88, def:1.16, style:'direct'   },
  { name:'Luton Town',        ca:146, atk:0.80, def:1.30, style:'lowblock' },
  { name:'Burnley',           ca:145, atk:0.78, def:1.28, style:'control'  },
  { name:'Sheffield United',  ca:142, atk:0.72, def:1.38, style:'lowblock' }
];

const STYLE_ATK = {
  control : { control:1.00, press:0.94, direct:1.06, lowblock:0.93, balanced:1.00 },
  press   : { control:1.06, press:1.00, direct:0.94, lowblock:1.00, balanced:1.00 },
  direct  : { control:0.94, press:1.06, direct:1.00, lowblock:1.06, balanced:1.00 },
  lowblock: { control:0.96, press:0.98, direct:0.94, lowblock:1.00, balanced:1.00 },
  balanced: { control:1.00, press:1.00, direct:1.00, lowblock:1.00, balanced:1.00 }
};

const mean = a => a.reduce((x,y)=>x+y,0)/a.length;
const median = a => { const b=[...a].sort((x,y)=>x-y); return b[Math.floor(b.length/2)]; };

/* 归一化：平均攻=1、平均防=1，再按 K 放大强弱差距 */
const ATK0 = RAW.map(c=>1+(c.atk-1)*K), DEF0 = RAW.map(c=>1+(c.def-1)*K);
const ma = mean(ATK0), md = mean(DEF0);
const TEAMS = RAW.map((c,i)=>({
  ...c, A: ATK0[i]/ma, D: DEF0[i]/md, strength: (ATK0[i]/ma)/(DEF0[i]/md)
}));

function poisson(l){ const L=Math.exp(-l); let k=0,p=1; do{k++;p*=Math.random();}while(p>L); return k-1; }

function lambda(home, away, homeAdv){
  const H = homeAdv ? BASE_H : BASE_A;
  return H * home.A * away.D * (STYLE_ATK[home.style][away.style] || 1);
}
function play(home, away){ return [poisson(lambda(home,away,true)), poisson(lambda(away,home,false))]; }

/* ---------- 1. 跑 2000 季 ---------- */
const posPts = Array.from({length:20},()=>[]);
const rankMap = {};
let goals=0, hm=0, dr=0, aw=0, games=0;

for (let s=0;s<SEASONS;s++){
  const t = TEAMS.map((c,i)=>({ i, pts:0, gf:0, ga:0 }));
  for (let h=0;h<20;h++) for (let a=0;a<20;a++){
    if (h===a) continue;
    const [gh,ga] = play(TEAMS[h],TEAMS[a]);
    goals += gh+ga; games++;
    if (gh>ga){ hm++; t[h].pts+=3; } else if (gh<ga){ aw++; t[a].pts+=3; }
    else { dr++; t[h].pts++; t[a].pts++; }
    t[h].gf+=gh; t[h].ga+=ga; t[a].gf+=ga; t[a].ga+=gh;
  }
  t.sort((x,y)=>y.pts-x.pts || (y.gf-y.ga)-(x.gf-x.ga) || y.gf-x.gf);
  t.forEach((r,p)=>posPts[p].push(r.pts));
  const order = TEAMS.map((c,i)=>({i,s:c.strength})).sort((x,y)=>y.s-x.s);
  order.forEach((o,r)=>{ (rankMap[r]=rankMap[r]||[]).push(t.findIndex(x=>x.i===o.i)+1); });
}

console.log(`=== 积分分布（${SEASONS} 季）===`);
console.log('名次   平均   中位   最低   最高');
[0,1,2,3,4,9,14,16,17,18,19].forEach(p=>{
  const a=posPts[p];
  console.log(`  ${String(p+1).padStart(2)}  ${mean(a).toFixed(1).padStart(5)}  ${String(median(a)).padStart(5)}  ${String(Math.min(...a)).padStart(5)}  ${String(Math.max(...a)).padStart(5)}`);
});

console.log('\n=== 赛果结构 ===');
console.log('场均总进球   ', (goals/games).toFixed(2));
console.log('主胜 / 平 / 客胜', (hm/games*100).toFixed(0)+'% / '+(dr/games*100).toFixed(0)+'% / '+(aw/games*100).toFixed(0)+'%');

/* ---------- 2. 分层胜率（实力差距是否被正确表达） ---------- */
const byStr = [...TEAMS].sort((a,b)=>b.strength-a.strength);
const top3 = byStr.slice(0,3), bottom3 = byStr.slice(17), mid = byStr.slice(8,12);
function h2h(A,B,label){
  let w=0,d=0,l=0,gf=0,ga=0,n=0;
  for(let k=0;k<3000;k++){
    for(const x of A) for(const y of B){
      const [g1,g2]=play(x,y); n++; gf+=g1; ga+=g2;
      if(g1>g2) w++; else if(g1===g2) d++; else l++;
    }
  }
  console.log(`${label}  胜 ${(w/n*100).toFixed(0)}%  平 ${(d/n*100).toFixed(0)}%  负 ${(l/n*100).toFixed(0)}%  |  期望进球 ${(gf/n).toFixed(2)} : ${(ga/n).toFixed(2)}`);
}
console.log('\n=== 分层对阵（主队 vs 客队，3000 场）===');
h2h(top3,bottom3,'前3 主场 vs 后3 ');
h2h(bottom3,top3,'后3 主场 vs 前3 ');
h2h(top3,mid,   '前3 主场 vs 中游');
h2h(mid,mid,    '中游主场 vs 中游');

/* ---------- 3. 打法相克（同强度，只改风格） ---------- */
console.log('\n=== 打法相克（两队强度完全相同，仅风格不同；主队视角 3000 场）===');
const base = { ca:165, A:1, D:1 };
const styles = ['control','press','direct','lowblock'];
console.log('主队\\客队   ' + styles.map(s=>s.padEnd(9)).join(''));
for (const a of styles){
  const row = [];
  for (const b of styles){
    const A={...base,style:a}, B={...base,style:b};
    let w=0,d=0,l=0,n=0;
    for(let k=0;k<2000;k++){
      const [g1,g2]=play(A,B); n++;
      if(g1>g2) w++; else if(g1===g2) d++; else l++;
    }
    row.push(`${(w/n*100).toFixed(0)}/${(d/n*100).toFixed(0)}/${(l/n*100).toFixed(0)}`.padEnd(9));
  }
  console.log(a.padEnd(11) + row.join(''));
}

/* ---------- 4. 实力与名次的相关性 ---------- */
const xs=[], ys=[];
Object.keys(rankMap).forEach(r=>{ rankMap[r].forEach(v=>{ xs.push(+r+1); ys.push(v); }); });
const mx=mean(xs), my=mean(ys);
const cov=xs.reduce((s,x,i)=>s+(x-mx)*(ys[i]-my),0);
const sx=Math.sqrt(xs.reduce((s,x)=>s+(x-mx)**2,0));
const sy=Math.sqrt(ys.reduce((s,y)=>s+(y-my)**2,0));
console.log('\n=== 实力 → 名次 ===');
console.log('相关系数 r =', (cov/(sx*sy)).toFixed(3), '（1 = 名次完全由实力决定，0 = 完全随机）');
[0,1,2,4,9,14,19].forEach(r=>{
  const a=rankMap[r];
  console.log(`  实力第 ${String(r+1).padStart(2)} → 平均第 ${mean(a).toFixed(1)}  区间 ${Math.min(...a)}~${Math.max(...a)}  夺冠率 ${(a.filter(x=>x===1).length/a.length*100).toFixed(0)}%`);
});
