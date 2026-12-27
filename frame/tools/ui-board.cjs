
module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1440,860)
 await importFixtures(assets.slice(0,3))
 const p=async()=>(await init()).snapshot.project
 await w.locator('.left-panel>.tabs').getByText('剧本').click()
 await w.getByLabel('剧本与分镜').fill('镜号,文件名,入点,时长,画面,运镜,字幕\n001,01 访问.mp4,0.82,1.5,以设备校准开场,缓慢推进,开始\n002,02_竖屏.mp4,1.05,2,屏幕转到竖向,拉远,第二个镜头\n003,缺失.png,0,1,固定色卡收尾,固定,完成')
 await click('分镜对位 · 3 镜')
 await w.locator('.board-grid.chosen').waitFor();await wait(400)
 await click('只看问题')
 await shot('board-issue');assert.equal(await w.locator('dialog .error-note').count(),0)
 assert(await w.getByRole('button',{name:'保存并剪辑'}).isDisabled())
 const source=(await p()).media.find(a=>a.kind==='image')
 await w.getByLabel('镜头素材').selectOption(source.id)
 await click('全部镜头');await wait(450)
 await shot('board')
 await size(1080,654);await shot('board-small')
 await click('保存对位')
 await wait(250)
 const project=await p()
 console.log('绑定',project.board)
 assert.equal(project.board[0].asset,source.id)
 const job=await invoke('agent',{mode:'story',prompt:'按分镜表剪成成片，保留分镜字幕，保持原声',ids:project.media.map(a=>a.id),captions:true,export:true,useAI:false})
 for(let i=0;i<300;i++){
   const task=(await invoke('tasks')).find(t=>t.id===job)
   if(task&&['done','error'].includes(task.state)){
    assert.equal(task.state,'done',task.detail)
    console.log(task.detail,task.result.notes)
    const seq=(await p()).sequences.at(-1),v=seq.tracks[2].clips
    assert.equal(seq.marks.length,3);assert.equal(v[2].start,105)
    assert.equal(seq.tracks[0].clips[1].text,'第二个镜头')
    assert.equal(task.result.report.frames,135)
    await size(1490,870);await shot('board-result');return
   }
   await wait(120)
 }
 throw Error('timeout')
}
