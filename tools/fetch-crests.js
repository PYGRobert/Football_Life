/* Phase D 队徽批量下载：football-logos.cc（公开资源库，粉丝/非商业用途）
   流程：抓英格兰列表页 → slug 匹配 → 逐队抓详情页取 256px PNG 哈希 URL → 下载
   产物：assets/crests/<tier>-<idx>.png + assets/crests/manifest.json
   运行：node tools/fetch-crests.js [--force] */
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm'),https=require('https');
const ROOT=path.resolve(__dirname,'..');
const OUT=path.join(ROOT,'assets','crests');
const UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function get(url,referer){
  return new Promise((res,rej)=>{
    https.get(url,{headers:{'User-Agent':UA,'Referer':referer||'https://football-logos.cc/'}},r=>{
      if(r.statusCode>=300&&r.statusCode<400&&r.headers.location){
        r.resume();return res(get(r.headers.location,referer));
      }
      const chunks=[];
      r.on('data',c=>chunks.push(c));
      r.on('end',()=>res({code:r.statusCode,buf:Buffer.concat(chunks)}));
    }).on('error',rej);
  });
}
/* 人工核对的 slug 覆盖（自动匹配歧义/缩写） */
const OVERRIDE={
  'Preston':'preston-north-end','Crewe Alexandra':'crewe','Accrington Stanley':'accrington',
  'Newport County':'newport','FC Halifax Town':'halifax-town','Dagenham & Redbridge':'dagenham-and-redbridge',
  'Ipswich Town':'ipswich','York City':'york','Oldham Athletic':'oldham',
  'Leeds':'leeds-united','Tottenham':'tottenham','West Ham':'west-ham',
  'Wolves':'wolves','Brighton':'brighton','Nottingham Forest':'nottingham-forest'
};
(async()=>{
  fs.mkdirSync(OUT,{recursive:true});
  const ctx=vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(ROOT,'js/leagues.js'),'utf8'),ctx);
  const tiers=vm.runInContext('LEAGUE_TIERS',ctx);
  const teams=[];
  tiers.forEach(t=>t.clubs.forEach((c,i)=>teams.push({tier:t.id,idx:i,name:c.name,en:c.en})));

  /* slug 清单：优先用缓存的列表页 */
  let slugs;
  const cache=path.join(ROOT,'tools/_england-page.html');
  if(fs.existsSync(cache)){
    slugs=[...new Set([...fs.readFileSync(cache,'utf8').matchAll(/href="\/england\/([a-z0-9-]+)\/"/g)].map(m=>m[1]))];
  }else{
    const r=await get('https://football-logos.cc/england/');
    slugs=[...new Set([...r.buf.toString().matchAll(/href="\/england\/([a-z0-9-]+)\/"/g)].map(m=>m[1]))];
  }
  const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const suffixes=['-united','-city','-town','-fc','-afc','-rovers','-wanderers','-athletic','-albion'];
  const findSlug=en=>{
    if(OVERRIDE[en])return OVERRIDE[en];
    const base=norm(en);
    if(slugs.includes(base))return base;
    for(const suf of suffixes){
      const stripped=base.replace(new RegExp(suf+'$'),'');
      if(stripped!==base&&slugs.includes(stripped))return stripped;
      if(slugs.includes(base+suf))return base+suf;
    }
    return null;
  };

  const manifest={source:'football-logos.cc (fan/non-commercial use)',size:256,items:{},missing:[]};
  let ok=0,skip=0,fail=0;
  for(const t of teams){
    const key=t.tier+'-'+t.idx;
    const file=path.join(OUT,key+'.png');
    const slug=findSlug(t.en);
    if(!slug){manifest.missing.push({key,en:t.en,reason:'no-slug'});fail++;console.log('MISS-SLUG',key,t.en);continue;}
    if(fs.existsSync(file)&&fs.statSync(file).size>1000&&!process.argv.includes('--force')){
      manifest.items[key]={slug,en:t.en,name:t.name,file:key+'.png'};skip++;continue;
    }
    try{
      const page=await get('https://football-logos.cc/england/'+slug+'/');
      const html=page.buf.toString();
      /* 精确匹配「slug.哈希.png」——首版用宽正则把页面头部的
         联赛徽（english-premier-league）当成了队徽，100 队全下成同一张图。
         历史版本徽带 -- 后缀（arsenal--cannon），主徽永远是无后缀的 slug.png。
         兜底：og:image（700px 主徽）换 256 目录不可靠（哈希不同），
         所以只认 256 目录里的精确主徽；再兜底取 og:image 的 700px 原图。 */
      let m=html.match(new RegExp('https://assets\\.football-logos\\.cc/logos/england/256x256/'+slug+'\\.[a-f0-9]+\\.png'));
      let url=m&&m[0];
      if(!url){
        const og=html.match(/property="og:image" content="(https:\/\/assets\.football-logos\.cc\/logos\/england\/700x700\/[^"]+)"/);
        url=og&&og[1];
      }
      if(!url){manifest.missing.push({key,en:t.en,slug,reason:'no-img'});fail++;console.log('MISS-IMG',key,t.en,slug);await sleep(300);continue;}
      const img=await get(url,'https://football-logos.cc/england/'+slug+'/');
      if(img.code!==200||img.buf.slice(1,4).toString()!=='PNG'){
        manifest.missing.push({key,en:t.en,slug,reason:'http-'+img.code});fail++;console.log('FAIL',key,t.en,img.code);await sleep(300);continue;
      }
      /* 防占位图：联赛徽 10591B 是已知误抓样本，任何与它等长的都拒收 */
      if(img.buf.length===10591){manifest.missing.push({key,en:t.en,slug,reason:'placeholder'});fail++;console.log('PLACEHOLDER',key,t.en,slug);await sleep(300);continue;}
      fs.writeFileSync(file,img.buf);
      manifest.items[key]={slug,en:t.en,name:t.name,file:key+'.png',url};
      ok++;console.log('OK',key,t.en,'→',slug,img.buf.length+'B');
      await sleep(350);
    }catch(e){
      manifest.missing.push({key,en:t.en,slug,reason:String(e.message||e)});fail++;console.log('ERR',key,t.en,String(e.message||e));
      await sleep(800);
    }
  }
  fs.writeFileSync(path.join(OUT,'manifest.json'),JSON.stringify(manifest,null,1));
  console.log(`\n下载 ${ok} / 缓存 ${skip} / 缺失 ${fail}（共 ${teams.length}）`);
  if(manifest.missing.length)console.log('缺失清单：',JSON.stringify(manifest.missing));
})();