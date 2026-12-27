
module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1366,768)
 await importFixtures([assets[0],assets[2]],true)
 const p=async()=>(await init()).snapshot.project,clips=async()=>(await p()).sequences[0].tracks[2].clips
 const first=(await clips())[0]
 const enter=async()=>{await w.locator('[data-clip="'+first.id+'"]').click();await w.locator('.prop-tabs').getByText('时间',{exact:true}).click()}
 await enter();await click('曲线变速与倒放');await click('冲刺')
 await w.getByText('倒放画面与原声',{exact:true}).click()
 const node=await w.locator('.warp-graph circle').nth(2).boundingBox()
 await w.mouse.move(node.x+5,node.y+5);await w.mouse.down();await w.mouse.move(node.x-17,node.y+24,{steps:8});await w.mouse.up()
 await wait(400);await shot('retime')
 await click('应用到片段')
 const task=async(id)=>{
   for(let i=0;i<300;i++){
    const t=(await invoke('tasks')).find(t=>t.id!==id&&t.kind==='retime')
    if(t&&['done','error'].includes(t.state)){console.log(t.detail);assert.equal(t.state,'done');return t.id}
    await wait(100)
   }
   throw Error('timeout')
 }
 const j=await task()
 await w.keyboard.press('Escape');await wait(750)
 const now=await clips()
 assert.equal(now[0].id,first.id);assert(now[0].asset!==first.asset)
 assert(now[0].len!==first.len);assert.equal(now[1].start,now[0].len)
 await shot('retime-applied')
 const cmp=await invoke('inspect',{at:3,rev:(await p()).revision-1,short:360})
 console.log('跟随原片',cmp.matched,cmp.sourceTime,cmp.oldFrame)
 assert(cmp.matched&&cmp.oldFrame>200)
 await enter();await click('调整曲线与倒放');await click('恢复原片')
 await task(j);await w.keyboard.press('Escape');await wait(200)
 assert.equal((await clips())[0].asset,first.asset)
 assert.equal((await clips())[0].len,first.len)
 console.log('原片与时长均已还原')
}
