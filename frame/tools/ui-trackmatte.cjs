module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen})=>{
 await size(1540,930)
 await importFixtures(assets.slice(0,3),true)
 const project=async()=>(await init()).snapshot.project
 let p=await project()
 const t=p.sequences[0].tracks[2],src=p.sequences[0].tracks[1],id=t.clips[0].id
 const edit=async ops=>{p=await project();await invoke('edit',{id:p.id,revision:p.revision,ops,label:'遮罩'});await w.waitForTimeout(250)}
 await edit([{op:'add',track:src.id,asset:p.media[2].id,start:0,len:150,patch:{scale:.5}}])
 const panel=async()=>{await w.locator('[data-clip="'+id+'"]').click({button:'right'});await w.getByText('轨道遮罩',{exact:true}).last().click()}
 await panel()
 await w.locator('.matte-options').waitFor()
 await shot('matteDialog');await click('应用遮罩');await w.waitForTimeout(450)
 const px=async()=>w.evaluate(()=>{const c=document.querySelector('.output-canvas'),g=c.getContext('2d');return [.16,.32,.47,.58,.82].map(x=>[...g.getImageData(c.width*x,c.height*.37,1,1).data])})
 const first=await px();console.log('alpha',first)
 assert(first[0].slice(0,3).every(x=>x<4))
 assert(first[2].some((x,i)=>x>180&&i<3))
 await edit([{op:'trackMatte',id:t.id,source:src.id,mode:'alphaInv'}])
 const inv=await px();console.log('inv',inv)
 assert(inv[2].slice(0,3).every(x=>x<4));assert(Math.max(...inv[0].slice(0,3))>180)
 await edit([{op:'trackMatte',id:t.id,source:src.id,mode:'luma'}])
 const luma=await px();console.log('luma',luma)
 assert(luma[2][1]>30 && luma[2][1]<210)
 await shot('matte')
 await edit([{op:'trackMatte',id:t.id,source:src.id,mode:'lumaInv'}])
 const rev=await px()
 for(let i=0;i<3;i++)assert(Math.abs(rev[2][i]+luma[2][i]-first[2][i])<5)
 await panel();await click('解除遮罩')
 await w.waitForTimeout(320)
 assert(!(await project()).sequences[0].tracks[2].matte)
}
