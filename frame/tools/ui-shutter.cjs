
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 const path=require('node:path')
 await size(1380,845)
 await importFixtures([path.resolve('../bench/快门测试.png')],true)
 const project=async()=>(await init()).snapshot.project
 const clip=p=>p.sequences[0].tracks.flatMap(t=>t.clips)[0]
 const p=await project(),c=clip(p),id=c.id
 const k={y:.5,x:.08,db:0,scale:.16,opacity:1,rotation:0,f:0}
 await invoke('edit',{id:p.id,revision:p.revision,label:'检查快门',ops:[{op:'sequence',patch:{w:640,h:360}},{op:'trim',id,end:21},{op:'set',id,patch:{keys:[k,{...k,x:.92,f:20}]}}]})
 await w.waitForTimeout(250)
 await w.locator('[data-clip="'+id+'"]').click()
 await w.locator('.prop-tabs button').filter({hasText:'动画'}).click()
 await w.keyboard.press('Home')
 await w.keyboard.press('Shift+ArrowRight')
 await w.waitForTimeout(200)
 const read=()=>w.evaluate(()=>{
    const c=document.querySelector('.output-canvas'),g=c.getContext('2d')
    const d=g.getImageData(0,c.height/2,c.width,1).data
    let partial=0,sum=0,cx=0
    for(let i=0;i<d.length;i+=4){
      if(d[i]>10&&d[i]<210)partial++
      sum+=d[i];cx+=d[i]*(i/4+.5)
    }
    return {partial,x:cx/sum,w:c.width}
 })
 const a=await read()
 await w.getByText('运动模糊',{exact:true}).click()
 await w.getByLabel('快门采样').selectOption('9')
 await w.waitForTimeout(220)
 const b=await read()
 await w.getByLabel('曝光时段').selectOption('-1')
 await w.waitForTimeout(220)
 const trail=await read()
 console.log(a,b,trail,clip(await project()).shutter)
 assert(a.partial<4&&b.partial>8&&trail.x<b.x-2)
 await shot('shutter')
 const out=await invoke('export',{name:'快门输出',format:'mp4',codec:'cpu',quality:'high',qc:true,subs:true})
 for(let i=0;i<150;i++){
   const t=(await invoke('tasks')).find(t=>t.id===out)
   if(['done','error'].includes(t?.state)){
     assert.equal(t.state,'done',t.detail);assert.equal(t.result.report.frames,21)
     await w.keyboard.press('Control+z')
     await w.waitForTimeout(200)
     assert.equal(clip(await project()).shutter.bias,0)
     return
   }
   await w.waitForTimeout(150)
 }
 throw Error('导出未完成')
}
