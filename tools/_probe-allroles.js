/* 1203.17 全角色平衡总表：11 个场上角色 × 3 档星级（英超）
   （伪九号并入拖后中锋、边前腰并入边锋，13→11）
   每格 12 seed × 38 场 = 456 场。输出均分/产量/impact/评级分布，
   供人工审视「所有角色的模拟均值是否合理」。只读，不改游戏代码。 */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
ctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
const run=s=>vm.runInContext(s,ctx);
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const src=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8');
const SEASON=src.match(/const SEASON=`([\s\S]*?)`;/)[1];

const ROLES=[
  ['前锋','poacher','突前前锋'],
  ['前锋','target','拖后中锋'],
  ['边锋','insidef','内锋'],
  ['边锋','winger','边锋'],
  ['中场','AM','组织核心(前腰)'],
  ['中场','box2box','全能中场'],
  ['中场','DM','后腰'],
  ['边后卫','wingback','边翼卫'],
  ['边后卫','fullback','边后卫'],
  ['后卫','stopper','上抢后卫'],
  ['后卫','ballplaying','拖后后卫']
];
const N=12;
for(const st of [3.5,4.5,5]){
  console.log(`\n========== ${st}★ 英超 · ${N} seed × 38 场 ==========`);
  console.log('角色              均分   球/季  助/季  关键传  抢断  零封率  impact   评级分   S  A  B  C  D');
  for(const [pos,role,cn] of ROLES){
    const rows=[],scores=[],grades=[];
    let imp=0;
    for(let i=0;i<N;i++){
      const r=JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${20000+i*131})`));
      rows.push(...r.rows);scores.push(r.score);
      grades.push(r.score>=0.82?'S':r.score>=0.64?'A':r.score>=0.45?'B':r.score>=0.26?'C':'D');
      imp+=r.summary.impact;
    }
    const gc={S:0,A:0,B:0,C:0,D:0};grades.forEach(g=>gc[g]++);
    console.log(
      (cn+'('+role+')').padEnd(18)+
      avg(rows.map(r=>r.fin)).toFixed(2).padStart(5)+
      (avg(rows.map(r=>r.goals))*38).toFixed(1).padStart(7)+
      (avg(rows.map(r=>r.assists))*38).toFixed(1).padStart(7)+
      (avg(rows.map(r=>r.kp))*38).toFixed(0).padStart(7)+
      (avg(rows.map(r=>r.tackles))*38).toFixed(0).padStart(6)+
      (avg(rows.map(r=>r.cs))*100).toFixed(0).padStart(6)+'%'+
      (imp/N).toFixed(1).padStart(8)+
      avg(scores).toFixed(2).padStart(8)+
      String(gc.S).padStart(3)+String(gc.A).padStart(3)+String(gc.B).padStart(3)+String(gc.C).padStart(3)+String(gc.D).padStart(3));
  }
}