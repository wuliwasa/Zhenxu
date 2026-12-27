const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen,bench,btn})=>{
 await size(1280,720)
 const src=path.resolve(bench,'../check-portraits/astronaut.png')
 await importFixtures([src],true)
 const project=async()=>(await init()).snapshot.project
 const clip=p=>p.sequences[0].tracks.flatMap(t=>t.clips)[0]
 const before=clip(await project()).asset
 const panel=async()=>{
   const id=clip(await project()).id
   await w.locator('[data-clip="'+id+'"]').click({button:'right'})
   await w.getByText('人像抠像',{exact:true}).last().click()
   await w.locator('.portrait-view img').waitFor()
 }
 await panel()
 await w.locator('.portrait-grid select').selectOption('512')
 await click('白底')
 await w.locator('.portrait-view [role=status]').waitFor({state:'hidden'})
 console.log('UI',await w.locator('.portrait-grid').innerText())
 await shot('portrait')
 await click('应用抠像')
 const wait=async(expected)=>{
   for(let i=0;i<120;i++){
     let p=await project()
     if(!!p.media.find(a=>a.id===clip(p).asset)?.portrait===expected){
       if(!expected)assert.equal(clip(p).asset,before)
       await w.keyboard.press('Escape');await w.waitForTimeout(330)
       return
     }
     await w.waitForTimeout(130)
   }
   throw Error(JSON.stringify((await invoke('tasks')).slice(0,3)))
 }
 await wait(true)
 await panel();await click('恢复原片')
 await wait(false)
}
