/* 1205.6 全量复跑（一次性汇总，不新增断言） */
const {execFileSync}=require('child_process');
const path=require('path');
const ROOT=path.resolve(__dirname,'..');
const SUITES=[
  'regression.js','fixes-12052.js','interest-1204.js','mid-balance-1203.js',
  'voice-1204.js','rating-balance-1203.js','phase-d-1203.js','offseason-review-1203.js',
  'narrative-1204.js','drama-1205.js','cup-career-1203.js','role-rework-1203.js',
  'sim-controls-1203.js','week-model-1203.js','balance-audit-1203.js','grade-pay-12053.js',
  'honors-1205.js','coach-1205.js','injury-1205.js',
  'p0b-12054.js','p1a-12055.js','p1b-12055.js','p1c-12056.js','p1d-12056.js',
  'p2a-12057.js','p2b-12058.js','p2c-12059.js','p2d-120510.js','p3-120511.js',
  'p4-120512.js','p5-120513.js','p6-120514.js','p7-120515.js','p8-120516.js',
  'p9-120517.js','p10-120518.js','p11-120519.js',
];
let totalP=0,totalF=0,bad=[];
for(const s of SUITES){
  let out='',code=0;
  try{ out=execFileSync(process.execPath,[path.join(ROOT,'tools',s)],{cwd:ROOT,encoding:'utf8',maxBuffer:1<<28}); }
  catch(e){ out=(e.stdout||'')+(e.stderr||''); code=e.status===undefined?-1:e.status; }
  const m=out.match(/(\d+)\s*PASS\s*\/\s*(\d+)\s*FAIL/)
        ||out.match(/(\d+)\s*passed,\s*(\d+)\s*failed/);
  const allPass=/all passed/i.test(out);
  let p=m?+m[1]:(allPass?(out.match(/^PASS/gm)||[]).length:0);
  let f=m?+m[2]:(out.match(/^FAIL/gm)||[]).length;
  if(!m&&!allPass&&code!==0) f=Math.max(f,1);
  totalP+=p; totalF+=f;
  const tag=(f===0&&code===0)?'OK  ':'BAD ';
  if(tag==='BAD ') bad.push(s);
  console.log(`${tag}${s.padEnd(26)} ${String(p).padStart(4)} PASS / ${f} FAIL  exit=${code}`);
  if(f>0){
    const lines=out.split('\n').filter(l=>/^FAIL/.test(l));
    lines.slice(0,6).forEach(l=>console.log('      '+l.slice(0,180)));
  }
}
console.log(`\n==== 全量 ${SUITES.length} 套件：${totalP} PASS / ${totalF} FAIL ====`);
if(bad.length) console.log('未通过：'+bad.join(', '));
else console.log('全部通过');