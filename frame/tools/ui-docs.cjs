
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click})=>{
 await size(1366,768)
 const press=k=>w.keyboard.press(k),wait=ms=>w.waitForTimeout(ms)
 const job=async k=>{
   for(let i=0;i<1700;i++){
    const t=(await invoke('tasks')).find(t=>t.kind===k)
    if(t&&['done','error','cancelled'].includes(t.state)){console.log('task',t.kind,t.state,t.detail);assert.equal(t.state,'done');return t}
    await wait(100)
   }
   throw Error('job timeout')
 }
 await shot('empty')
 await importFixtures(assets.slice(0,3))
 await wait(300)
 const a=w.locator('[data-asset]').first()
 await a.dblclick();await wait(550);await shot('source')
 await w.locator('.source-tools').getByText('追加').click();await wait(280)
 await w.locator('.left-panel .tabs').getByText('字幕').click()
 await click('识别字幕');await shot('asr')
 await w.locator('dialog footer .primary').click()
 await job('speech');await wait(300);await shot('subs')
 const t=(await init()).snapshot.project.sequences[0].tracks[0]
 console.log('captions',t.clips.length)
 assert.ok(t.clips.length>1)
 await click('导出')
 await shot('export')
 await w.locator('dialog footer .primary').click();await wait(150)
 await shot('outputting')
 const out=await job('export');await wait(150);await shot('exported')
 console.log('result',out.result.report)
 await click('预览导出文件');await wait(750);await shot('watch')
 assert.ok(await w.locator('video.watch').evaluate(v=>v.readyState>=2))
 await click('返回任务');await press('Escape')
 await click('偏好设置');await wait(500);await shot('preferences')
 await w.locator('dialog .seg').getByText('模型与授权').click()
 await shot('prefs-model');await press('Escape')
 await click('外部 Agent 连接');await shot('mcp')
 await press('Escape');await click('返回首页')
 await wait(350);await shot('recents')
}
