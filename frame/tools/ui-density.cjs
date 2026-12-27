const fs=require('fs'),path=require('path')
module.exports=async({w,assert,init,shot,size,screen,invoke,args,app})=>{
 await size(1440,850)
 const p=(await init()).snapshot.project
 const total=Number(args[1]||3500)
 const config={total}
 w.setDefaultTimeout(25000)
 const tick=()=>w.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))))
 await tick()
 const start=performance.now()
 const edit=(ops,revision)=>invoke('edit',{id:p.id,revision,label:'密度测试',ops})
 const make=await w.evaluate(async([p,total])=>{
  const ops=Array.from({length:total},(_,i)=>({op:'text',start:i*48,len:45,text:'编辑长片 · '+i+' · 北京、成都与南京',caption:true}))
  const t0=performance.now()
  const r=await window.zx.call('edit',{id:p.id,revision:p.revision,label:'排字幕',ops})
  const commits=performance.now()-t0
  return {revision:r.revision,id:r.ids[Math.floor(total*.43)],commits}
 },[p,total])
 await tick()
 config.newPage=Math.round(performance.now()-start);config.firstIPC=Math.round(make.commits)
 config.dom=await w.locator('[data-clip]').count()
 console.log('density',config)
 let revision=make.revision
 const times=[]
 for(let k=0;k<4;k++){
   const before=performance.now(),res=await edit([{op:'set',id:make.id,patch:{text:'校正后的台词 '+k}}],revision)
   revision=res.revision
   const commit=performance.now()-before
   await tick()
   times.push([Math.round(commit),Math.round(performance.now()-before)])
 }
 config.modify=times
 console.log('edit',times)
 const t=performance.now()
 await w.locator('.tabs').getByRole('button',{name:'字幕',exact:true}).first().click()
 await w.locator('.caption-row').first().waitFor()
 await tick()
 config.captions=Math.round(performance.now()-t)
 config.rows=await w.locator('.caption-row').count()
 config.nodes=await w.locator('*').count()
 const file=(await init()).snapshot.file
 config.disk=Math.round(fs.statSync(file).size/1024)
 config.memory=await app.evaluate(({app})=>app.getAppMetrics().map(r=>[r.type,Math.round(r.memory.workingSetSize/1024)]))
 console.log('DENSE',JSON.stringify(config))
 await shot('density')
 fs.writeFileSync(path.join(screen,'density-'+Date.now()+'.json'),JSON.stringify(config,null,2))
}
