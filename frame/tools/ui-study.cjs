module.exports=async({w,size,invoke,shot,click,btn,init,assert})=>{
 const show=async()=>{
    await click('返回首页')
    await btn('打开示例').waitFor()
    const start=performance.now()
    await click('打开示例')
    await w.locator('.editor').waitFor()
    console.log('打开示例用时',Math.round(performance.now()-start))
    return (await init()).snapshot
 }
 await size(1450,910)
 const original=await show(),p=original.project
 assert.equal(p.media.length,16)
 assert(p.media.every(a=>!a.changed&&!a.offline))
 assert.equal(p.sequences.length,2)
 const sel=w.getByLabel('切换时间线',{exact:true}).first()
 assert.equal(await sel.inputValue(),p.sequences[1].id)
 await w.waitForTimeout(2600)
 await w.keyboard.press('Space');await w.waitForTimeout(1180);await w.keyboard.press('Space')
 await w.waitForTimeout(480);await shot('study-timeline')
 await sel.selectOption(p.sequences[0].id)
 await w.waitForTimeout(390)
 assert.equal((await init()).snapshot.project.active,p.sequences[0].id)
 const second=await show()
 assert.notEqual(second.file,original.file)
 assert.notEqual(second.project.id,p.id)
 assert.equal(second.project.active,p.sequences[1].id)
 await w.waitForTimeout(400)
 await invoke('open',{path:original.file})
 assert.equal((await init()).snapshot.project.active,p.sequences[0].id)
 console.log('同一示例多次打开，工程版本和时间线选择彼此独立')
}
