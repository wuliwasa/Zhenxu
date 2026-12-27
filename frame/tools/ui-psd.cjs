const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,bench})=>{
 await size(1280,720)
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},path.join(bench,'分层样张.psd'))
 await w.locator('.bar-name').click()
 await w.getByText('导入分层设计稿 · PSD',{exact:true}).click()
 await click('选择设计稿')
 await w.locator('.psd-thumb img').waitFor()
 assert.equal(await w.locator('.psd-layers label').count(),4)
 await shot('psd')
 await click('开始导入')
 for(let i=0;i<160;i++){
    const result=(await init()).snapshot.project
    if(result.sequences.length===2){
       await w.keyboard.press('Escape');await w.waitForTimeout(530)
       const s=result.sequences.find(x=>x.id===result.active)
       assert.equal(s.w,640);assert(s.tracks[1].hidden)
       const sample=await w.evaluate(()=>{
         const c=document.querySelector('.output-canvas'),g=c.getContext('2d')
         return [.18,.3,.64].map(x=>[...g.getImageData(c.width*x,c.height*.5,1,1).data])
       })
       console.log(sample)
       assert(sample[0][0]>210&&sample[1][2]>200&&Math.abs(sample[2][0]-118)<6)
       await shot('psd-timeline')
       return
    }
    await w.waitForTimeout(100)
 }
 throw Error(JSON.stringify((await invoke('tasks')).slice(0,2)))
}
