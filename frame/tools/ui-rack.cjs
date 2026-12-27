
module.exports=async({w,app,assert,size,init,invoke,btn,click,shot,assets,importFixtures})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1280,720)
 await importFixtures([assets[3]],true)
 await click('混音')
 await click('音频效果链')
 await click('采访清理')
 await w.getByLabel('音频处理器').selectOption('hall')
 const pane=w.locator('dialog.rack-dialog')
 await pane.getByRole('button',{name:'添加',exact:true}).click()
 const decay=pane.getByLabel('衰减时间',{exact:true})
 await decay.fill('1.65')
 await decay.press('Enter')
 await click('提前处理')
 await click('试听')
 await wait(1300)
 assert(await pane.getByText('暂停',{exact:true}).isVisible())
 await shot('rack')
 const peak=await w.locator('.rack-listen .meter span').innerText()
 console.log('监听电平',peak)
 assert(!peak.includes('∞'))
 await click('暂停')
 await click('撤销参数');await click('重做参数')
 await click('应用效果链')
 await pane.waitFor({state:'detached'})
 const confirm=async()=>{
    const tr=(await init()).snapshot.project.sequences[0].tracks.find(t=>t.rack)
    console.log('效果链',tr?.rack)
    assert.equal(tr.rack.effects.length,5)
    assert.equal(tr.rack.effects[3].kind,'hall');assert.equal(tr.rack.effects[3].v[2],1.65)
 }
 await confirm()
 await invoke('reload')
 await wait(350)
 await confirm()
 const key=await invoke('export',{format:'wav',subs:false,qc:true,quality:'high',codec:'auto'})
 for(let i=0;i<150;i++){
    const t=(await invoke('tasks')).find(t=>t.id===key)
    if(t&&['done','error'].includes(t.state)){assert.equal(t.state,'done',t.detail);assert(t.result.report.checks.some(q=>q.includes('连续处理声音')));return}
    await wait(130)
 }
 throw Error('效果导出超时')
}
