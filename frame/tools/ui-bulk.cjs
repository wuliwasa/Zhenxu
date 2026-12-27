const path=require('node:path'),fs=require('node:fs')
module.exports=async({w,assert,init,shot,size,screen,invoke,args,app,assets,bench,importFixtures,click})=>{
 await size(1366,768)
 const dir=path.join(bench,'批量测试'),count=500
 fs.mkdirSync(dir,{recursive:true})
 const list=Array.from({length:count},(_,i)=>{
  const file=path.join(dir,'镜头 '+String(i+1).padStart(4,'0')+'.png')
  if(!fs.existsSync(file))fs.copyFileSync(assets[2],file)
  return file
 })
 await w.evaluate(()=>{window.observations=[];new PerformanceObserver(r=>window.observations.push(...r.getEntries().map(x=>x.duration))).observe({entryTypes:['longtask']})})
 let t=performance.now()
 await importFixtures(list)
 const data={import:Math.round(performance.now()-t)}
 const p=(await init()).snapshot.project
 assert.equal(p.media.length,count)
 const last=p.media.at(-1).id
 const sc=w.locator('.bin-scroll')
 await sc.evaluate(e=>e.scrollTop=e.scrollHeight)
 await w.locator('[data-asset="'+last+'"]').waitFor()
 const entries=await w.locator('[data-asset]').count();assert(entries>0&&entries<110)
 await w.locator('[data-asset="'+last+'"] .asset-main').click()
 await click('列表视图')
 await sc.evaluate(e=>e.scrollTop=e.scrollHeight)
 await w.locator('[data-asset="'+last+'"]').waitFor()
 await w.locator('[aria-label=搜索素材]').fill('0499')
 await w.waitForTimeout(160)
 assert.equal(await w.locator('[data-asset]').count(),1)
 await w.locator('[aria-label=搜索素材]').fill('')
 await click('网格视图')
 await w.waitForTimeout(250)
 let n=0
 for(let i=0;i<150;i++){
   const x=await invoke('media-info')
   n=Object.values(x).filter(v=>v.thumb).length
   if(n>=count)break
   await w.waitForTimeout(120)
 }
 data.thumbs=n;data.ready=Math.round(performance.now()-t);data.long=await w.evaluate(()=>window.observations)
 data.entries=entries
 console.log('IMG',data)
 assert.equal(n,count)
 await shot('bulk')
}
