/* 1203.17 角色体系重构回归：13→11 角色 + 助攻供给调整
   A 章：结构锁（角色表/权重融合/助攻供给/事件偏置/老档迁移/UI 归类）
   B 章：分布断言（前腰/后腰/边后卫助攻加强；拖后中锋球助双修；边锋主助次球）
   用法：node tools/role-rework-1203.js */
'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
const load=f=>fs.readFileSync(path.join(ROOT,'js',f),'utf8');
const dataSrc=load('data.js'),engSrc=load('engine.js'),uiSrc=load('ui.js');
const ctx=vm.createContext({console,Math,JSON,Date,Array,Object,Number,String,Boolean,isFinite,isNaN,parseInt,parseFloat,Set,Map});
vm.runInContext(['leagues.js','data.js','league.js','cups.js','engine.js'].map(load).join('\n'),ctx);
ctx.localStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
const run=s=>vm.runInContext(s,ctx);
let pass=0,fail=0;
const ok=(name,cond,extra)=>{ if(cond){pass++;console.log('  PASS '+name);} else {fail++;console.log('  FAIL '+name+(extra!=null?'  ['+extra+']':''));} };

console.log('== A. 结构锁 ==');

/* A1. 角色总数 11，前锋/边锋各 2 */
const roleCount=run(`(function(){
  const n=Object.keys(ROLES_BY_POS).reduce((s,p)=>s+ROLES_BY_POS[p].length,0);
  return JSON.stringify({n, fw:ROLES_BY_POS['前锋'].length, wf:ROLES_BY_POS['边锋'].length,
    ids:Object.keys(ROLES_BY_POS).reduce((a,p)=>a.concat(ROLES_BY_POS[p].map(r=>r.id)),[])});
})()`);
const rc=JSON.parse(roleCount);
ok('角色总数 11（前锋2/边锋2/中场3/边后卫2/后卫2）', rc.n===11&&rc.fw===2&&rc.wf===2, roleCount);
ok('false9/wideAM 已从角色表删除', rc.ids.indexOf('false9')<0&&rc.ids.indexOf('wideAM')<0, roleCount);

/* A2. 改名锁 */
const names=run(`(function(){
  const f=ROLES_BY_POS['前锋'];
  return JSON.stringify({poacher:f.find(r=>r.id==='poacher').name, target:f.find(r=>r.id==='target').name});
})()`);
const nm=JSON.parse(names);
ok('抢点型→突前前锋（id 保持 poacher）', nm.poacher==='突前前锋', names);
ok('支点型→拖后中锋（id 保持 target）', nm.target==='拖后中锋', names);

/* A3. 权重融合：target 保留对抗轴+并入组织属性，射门不再削 */
const tw=run(`JSON.stringify(ROLE_WEIGHT_ADJ.target)`);
const t=JSON.parse(tw);
ok('target 权重：力量/头球正偏置保留', t.strength>0&&t.heading>0, tw);
ok('target 权重：并入伪九组织属性（传球/技术/决断/才华）', t.passing>0&&t.technique>0&&t.decisions>0&&t.flair>0, tw);
/* 1203.18：关键属性收敛为力量/传球（与描述、绿色高亮同口径），
   射门让位到优势档（-0.04 微削）——「双修」由事件偏置 keypass 2.0 +
   助攻供给 1.00 保证，B 章产量断言（≥11 球）仍然锁底 */
ok('target 权重：射门微削让位关键前二（1203.18 描述对齐）', (t.finishing||0)>=-0.05, tw);
const ww=run(`JSON.stringify(ROLE_WEIGHT_ADJ.winger)`);
const w=JSON.parse(ww);
ok('winger 权重：速度/盘带保留', w.pace>0&&w.dribbling>0, ww);
ok('winger 权重：并入边前腰组织属性（传球/技术/决断/团队合作）', w.passing>0&&w.technique>0&&w.decisions>0&&w.teamwork>0, ww);
ok('winger 权重：射门微削（主助次球）', (w.finishing||0)<0, ww);
ok('ROLE_WEIGHT_ADJ 无 false9/wideAM', run(`!ROLE_WEIGHT_ADJ.false9&&!ROLE_WEIGHT_ADJ.wideAM`)===true);
const wsum=run(`(function(){
  const s1=Object.values(roleWeights('前锋','target')).reduce((a,b)=>a+b,0);
  const s2=Object.values(roleWeights('边锋','winger')).reduce((a,b)=>a+b,0);
  return JSON.stringify({s1,s2});
})()`);
const ws=JSON.parse(wsum);
ok('融合后权重归一化仍为 1.0', Math.abs(ws.s1-1)<1e-6&&Math.abs(ws.s2-1)<1e-6, wsum);

/* A4. 助攻供给加强（用户点名：前腰/后腰/边后卫） */
const sup=run(`JSON.stringify(ASSIST_SUPPLY_ROLE)`);
const sp=JSON.parse(sup);
ok('AM 助攻供给 1.15（加强）', sp.AM===1.15, sup);
ok('DM 助攻供给 0.45（略加强）', sp.DM===0.45, sup);
ok('wingback 0.85 / fullback 0.55（略加强）', sp.wingback===0.85&&sp.fullback===0.55, sup);
ok('target 1.00（做球本职）/ winger 1.10（主助）', sp.target===1.00&&sp.winger===1.10, sup);
ok('ASSIST_SUPPLY_ROLE 无 false9/wideAM', sp.false9==null&&sp.wideAM==null, sup);

/* A5. 事件偏置：target 球助双修 / winger 主助次球
   注意：ROLE_RENAME 迁移表里合法保留 false9:'target' 等映射，
   只检查事件偏置段（role:{...}）内无死角色条目 */
const biasSeg=engSrc.slice(engSrc.indexOf('/* 角色偏置'),engSrc.indexOf('const posBias'));
ok('EVENT_BIAS.role 段无 false9/wideAM 条目', !/false9:|wideAM:/.test(biasSeg));
const mTarget=engSrc.match(/target:\{duel:([\d.]+),shot:([\d.]+),keypass:([\d.]+)/);
ok('target 事件偏置：keypass > shot（做球戏份多于旧支点）', !!mTarget&&parseFloat(mTarget[3])>parseFloat(mTarget[2]), mTarget&&mTarget[0]);
/* 1203.23：winger shot 改为星级门控表达式 0.8+2.1*starGate(G_)。
   结构锁改验「基础权重 keypass > shot」：低星（gate≈0）主助次球定位不变，
   5★ 巅峰才放开射门（用户定标边锋 20+15）。 */
const mWinger=engSrc.match(/winger:\{dribble:([\d.]+),shot:([\d.]+)\+([\d.]+)\*starGate\(G_\),keypass:([\d.]+)/);
ok('winger 事件偏置：基础 keypass > shot（主助次球；巅峰门控放开射门）',
  !!mWinger&&parseFloat(mWinger[4])>parseFloat(mWinger[2]), mWinger&&mWinger[0]);
ok('roleBigAdj 源码无 false9/wideAM', !/roleBigAdj=\{[^}]*false9/.test(engSrc));

/* A6. 老存档迁移：单级映射直达最终 id */
const mig=run(`(function(){
  const mk=(pos,rid)=>migrateSave({attrVersion:5,position:pos,clubTier:3,clubIdx:5,
    attr:{finishing:10,pace:10,stamina:10},xp:{},season:1,age:20,seed:12345,fieldRoleId:rid});
  return JSON.stringify({
    f9:mk('前锋','false9').fieldRoleId, wa:mk('边锋','wideAM').fieldRoleId,
    c9:mk('前锋','creator9').fieldRoleId, pm:mk('边锋','playmaker').fieldRoleId,
    dw:mk('边锋','defensiveW').fieldRoleId});
})()`);
const mg=JSON.parse(mig);
ok('老档 false9 → target', mg.f9==='target', mig);
ok('老档 wideAM → winger', mg.wa==='winger', mig);
ok('更老档 creator9 → target（单级直达）', mg.c9==='target', mig);
ok('更老档 playmaker → winger（单级直达）', mg.pm==='winger', mig);
ok('defensiveW → winger 不受影响', mg.dw==='winger', mig);

/* A7. GUESS 推断表指向存活角色 */
ok('GUESS 源码无 false9/wideAM', !/GUESS[\s\S]{0,900}false9/.test(engSrc.slice(engSrc.indexOf('const GUESS'))));
const guess=run(`(function(){
  /* GUESS 只在权重前三属性（finishing/pace/offball，权重并列按表序）里
     挑最高者查表。站桩画像 offball 压低、heading/strength 抬高 → 应落 target；
     射手画像 finishing 最高 → poacher。
     （passing/technique 权重低于前三，不参与推断 —— 与重构前行为一致） */
  const mk=a=>migrateSave({attrVersion:4,position:'前锋',clubTier:3,clubIdx:5,
    attr:Object.assign({finishing:8,pace:8,technique:8,passing:10,heading:8,strength:8,
      jumping:8,offball:8,decisions:8,composure:8,flair:8,stamina:8},a),
    xp:{},season:1,age:20,seed:999}).fieldRoleId;
  return JSON.stringify({tgt:mk({technique:16,passing:15,heading:14,finishing:9,pace:9}),
    pch:mk({finishing:16})});
})()`);
const gs=JSON.parse(guess);
ok('无角色老档（技术型前锋画像）推断为 target', gs.tgt==='target', guess);
ok('无角色老档（射手画像 finishing 最高）仍推断为 poacher', gs.pch==='poacher', guess);

/* A8. UI 职能配色归类 */
ok('roleInfoOf 无 false9/wideAM', !/atkRoles=\[[^\]]*false9/.test(uiSrc)&&!/orgRoles=\[[^\]]*wideAM/.test(uiSrc));
ok('target/winger 归策应黄（orgRoles）', /orgRoles=\['target','winger','box2box'\]/.test(uiSrc));
ok('atkRoles 保留 poacher/insidef/wingback/AM', /atkRoles=\['poacher','insidef','wingback','AM'\]/.test(uiSrc));

/* A9. 1203.18 描述-高亮对齐：每角色描述只写 2 个关键属性，
   且必须正好是 roleWeights 权重前二（确认页 keyAttrsOf 绿色高亮同口径） */
const descCheck=run(`(function(){
  const bad=[];
  Object.keys(ROLES_BY_POS).forEach(pos=>{
    ROLES_BY_POS[pos].forEach(r=>{
      const w=roleWeights(pos,r.id);
      const top=Object.keys(w).sort((a,b)=>w[b]-w[a]).slice(0,2).map(k=>ATTR_LABEL[k]);
      const m=r.desc.match(/<b>([^<]+)<\\/b>/);
      const d=m?m[1].split('、'):[];
      if(d.length!==2||d[0]!==top[0]||d[1]!==top[1]) bad.push(r.id+':'+d.join('/')+'≠'+top.join('/'));
    });
  });
  return JSON.stringify(bad);
})()`);
ok('11 角色描述关键属性 == 权重前二（2 个，顺序一致）', JSON.parse(descCheck).length===0, descCheck);

console.log('== B. 分布断言（5★ 英超 12 seed × 38 场） ==');
/* 复用 _probe-mid.js 的 SEASON 脚手架（星级二分命中 + impact 累积） */
const probeSrc=fs.readFileSync(path.join(ROOT,'tools/_probe-mid.js'),'utf8');
const SEASON=probeSrc.match(/const SEASON=`([\s\S]*?)`;/)[1];
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:0;
const N=12;
const sim=(pos,role,st)=>{
  const rows=[],scores=[];
  for(let i=0;i<N;i++){
    const r=JSON.parse(run(`${SEASON}('${pos}','${role}',${st},${20000+i*131})`));
    rows.push(...r.rows);scores.push(r.score);
  }
  return {goals:avg(rows.map(r=>r.goals))*38, assists:avg(rows.map(r=>r.assists))*38,
    fin:avg(rows.map(r=>r.fin)), score:avg(scores),
    sCount:scores.filter(s=>s>=0.82).length};
};
const pch=sim('前锋','poacher',5), tgt=sim('前锋','target',5);
const ins=sim('边锋','insidef',5), wgr=sim('边锋','winger',5);
const am=sim('中场','AM',5), dm=sim('中场','DM',5);
const wb=sim('边后卫','wingback',5), fb=sim('边后卫','fullback',5);
const f1=x=>x.toFixed(1);

/* B1. 用户点名加强：前腰/后腰/边后卫助攻（1203.16 基线 6.8/1.3/4.7/1.8） */
ok('AM 5★ 助攻 ≥7.0/季（加强后，实测 '+f1(am.assists)+'）', am.assists>=7.0);
ok('DM 5★ 助攻 ≥1.7/季（0.30→0.45，实测 '+f1(dm.assists)+'）', dm.assists>=1.7);
ok('wingback 5★ 助攻 ≥4.5/季（实测 '+f1(wb.assists)+'）', wb.assists>=4.5);
ok('fullback 5★ 助攻 ≥2.0/季（实测 '+f1(fb.assists)+'）', fb.assists>=2.0);

/* B2. 拖后中锋 = 球助双修（融合伪九后） */
ok('target 5★ 进球 ≥11/季（射门不再削，实测 '+f1(tgt.goals)+'）', tgt.goals>=11);
ok('target 5★ 助攻 ≥4.0/季（做球本职，实测 '+f1(tgt.assists)+'）', tgt.assists>=4.0);
ok('target 进球仍低于 poacher（终结 vs 双修差异化）', tgt.goals<pch.goals, f1(tgt.goals)+' vs '+f1(pch.goals));
ok('target 助攻高于 poacher（做球差异）', tgt.assists>pch.assists, f1(tgt.assists)+' vs '+f1(pch.assists));

/* B3. 边锋 = 主助次球（融合边前腰后） */
ok('winger 5★ 助攻 > 进球（主助次球）', wgr.assists>wgr.goals, f1(wgr.assists)+' vs '+f1(wgr.goals));
ok('winger 5★ 助攻 ≥6.5/季（实测 '+f1(wgr.assists)+'）', wgr.assists>=6.5);
ok('winger 助攻高于 insidef / 进球低于 insidef（爆点 vs 组织差异化）',
  wgr.assists>ins.assists&&wgr.goals<ins.goals, f1(wgr.goals)+'/'+f1(wgr.assists)+' vs '+f1(ins.goals)+'/'+f1(ins.assists));

/* B4. 突前前锋定位不变：进球是唯一使命 */
ok('poacher 5★ 进球 ≥16/季且远超助攻（实测 '+f1(pch.goals)+'/'+f1(pch.assists)+'）',
  pch.goals>=16&&pch.goals>pch.assists*3);

/* B5. 融合角色不吃评级亏 / 低星不冒 S */
ok('target 5★ 评级分 ≥0.68（实测 '+tgt.score.toFixed(2)+'）', tgt.score>=0.68);
ok('winger 5★ 评级分不低于 insidef−0.05（实测 '+wgr.score.toFixed(2)+' vs '+ins.score.toFixed(2)+'）',
  wgr.score>=ins.score-0.05);
const tgt35=sim('前锋','target',3.5), wgr35=sim('边锋','winger',3.5);
ok('3.5★ target/winger 无 S（努力一档才够得着）', tgt35.sCount===0&&wgr35.sCount===0);

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail?1:0);