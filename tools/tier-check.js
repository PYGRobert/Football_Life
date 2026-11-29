/* 用 js/leagues.js 的真实 CA 表跑每个级别，检查积分形态是否一致 */
const fs=require('fs'),vm=require('vm');
const ctx=vm.createContext({console});
vm.runInContext(fs.readFileSync('js/leagues.js','utf8'),ctx);
const run=c=>vm.runInContext(c,ctx);
const SA={
  control:{control:1,press:.94,direct:1.06,lowblock:.93,balanced:1},
  press:{control:1.06,press:1,direct:.94,lowblock:1,balanced:1},
  direct:{control:.94,press:1.06,direct:1,lowblock:1.06,balanced:1},
  lowblock:{control:.96,press:.98,direct:.94,lowblock:1,balanced:1},
  balanced:{control:1,press:1,direct:1,lowblock:1,balanced:1}};
const poisson=l=>{const L=Math.exp(-l);let k=0,p=1;do{k++;p*=Math.random();}while(p>L);return k-1;};
const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;

for(const tier of [1,2,3,4,5]){
  const T=run('leagueStrength('+tier+')');
  const pos=Array.from({length:20},()=>[]);
  let goals=0,n=0;
  for(let s=0;s<400;s++){
    const t=T.map(()=>({pts:0,gf:0,ga:0}));
    for(let h=0;h<20;h++)for(let a=0;a<20;a++){
      if(h===a)continue;
      const lh=1.52*T[h].atk*T[a].def*(SA[T[h].style][T[a].style]||1);
      const la=1.14*T[a].atk*T[h].def*(SA[T[a].style][T[h].style]||1);
      const gh=poisson(lh),ga=poisson(la); goals+=gh+ga;n++;
      if(gh>ga)t[h].pts+=3;else if(gh<ga)t[a].pts+=3;else{t[h].pts++;t[a].pts++;}
      t[h].gf+=gh;t[h].ga+=ga;t[a].gf+=ga;t[a].ga+=gh;
    }
    t.sort((x,y)=>y.pts-x.pts||(y.gf-y.ga)-(x.gf-x.ga));
    t.forEach((r,p)=>pos[p].push(r.pts));
  }
  console.log(`L${tier}  冠军 ${mean(pos[0]).toFixed(1)}  第4 ${mean(pos[3]).toFixed(1)}  第10 ${mean(pos[9]).toFixed(1)}  第17 ${mean(pos[16]).toFixed(1)}  垫底 ${mean(pos[19]).toFixed(1)}  | 场均 ${(goals/n).toFixed(2)}`);
}
