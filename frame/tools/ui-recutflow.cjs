// Optical tutorial, isolated editor profile. Never open a user project.
module.exports=async({w,size,shot,init,click,btn,invoke,assert})=>{
 const pause=(ms=155)=>w.waitForTimeout(ms),mouse=w.mouse
 const project=async()=>(await init()).snapshot.project
 const active=p=>p.sequences.find(s=>s.id===p.active)
 const errors=[];w.on('pageerror',e=>errors.push(e.message))
 const escape=async()=>{await w.keyboard.press('Escape');await pause()}
 const closed=async loc=>assert.equal(await loc.evaluate(el=>el.open),false)
 const collapsed=async (loc,field)=>{
   await closed(loc);assert(!await field.isVisible());await loc.locator('summary').first().click()
   assert(await field.isVisible());await loc.locator('summary').first().click()
 }
 await size(1260,720)
 await click('偏好设置')
 const settings=w.locator('.settings-box .settings-fold')
 await collapsed(settings,w.getByRole('switch',{name:'自动生成代理'}).first().or(w.locator('[title="自动生成代理"]')).first())
 await shot('recut-settings')
 await escape()
 await click('返回首页');await btn('打开示例').waitFor()
 await click('新建工程')
 await collapsed(w.locator('.create-more'),w.getByLabel('画面宽度',{exact:true}))
 await w.locator('.create-presets button').nth(1).click()
 assert.match(await w.locator('.create-more summary').textContent(),/1080 × 1920/)
 await shot('recut-create')
 await escape()
 await click('打开示例');await w.locator('.editor').waitFor()
 const p=await project(),s=active(p)
 await invoke('edit',{id:p.id,revision:p.revision,label:'验收用字幕',ops:[
   {op:'text',caption:true,track:s.tracks.find(t=>t.type==='text').id,start:134,len:30,text:'光全，转动'}
 ]})
 await pause(480)
 await click('剪辑助手')
 const prompt=w.getByLabel('剪辑要求',{exact:true})
 await prompt.fill('只改这段，把「光全，转动」改成「光圈，转动」')
 await click('预览局部重剪')
 const rc=w.locator('.rc-dialog')
 await rc.waitFor()
 const input=rc.getByLabel('重剪要求')
 assert.equal(await input.inputValue(),await prompt.inputValue())
 await click('取消');await prompt.fill('');await click('剪辑助手')
 await w.keyboard.press('Control+k');await w.getByRole('combobox',{name:'搜索工具和工程'}).fill('局部重剪')
 await w.locator('#cmd-0').waitFor()
 await w.keyboard.press('Enter')
 await rc.waitFor()
 await click('取消')
 const box=await w.locator('.ruler').boundingBox(),px=+await w.locator('.lane-grid').getAttribute('data-px')
 const x=f=>box.x+10+px*f
 await click('选范围')
 await mouse.move(x(120),box.y+11);await mouse.down();await mouse.move(x(180),box.y+11,{steps:9});await mouse.up()
 await w.locator('.recut-band:not(.live)').waitFor()
 await prompt.fill('把「光全，转动」改成「光圈，转动」')
 await click('预览局部重剪')
 await click('节奏更紧凑');await click('突出细节');await click('突出细节');await click('字幕更清晰')
 assert.equal(await input.inputValue(),'把「光全，转动」改成「光圈，转动」，字幕更清晰')
 await click('重剪这段')
 await w.locator('.rc-result,.rc-error').first().waitFor()
 assert.equal(await w.locator('.rc-error').count(),0)
 assert.equal(await btn('再剪一版').count(),0)
 await click('修改要求');assert((await input.inputValue()).includes('字幕更清晰'))
 await click('取消')
 await click('导出')
 await collapsed(w.locator('.export-more'),w.getByLabel('编码器',{exact:true}))
 const field=w.getByLabel('导出范围',{exact:true}),subs=w.getByLabel('导出字幕',{exact:true})
 assert.equal(await field.inputValue(),'all')
 await field.selectOption('band')
 assert.match(await field.locator('option:checked').textContent(),/00:00:0[34]:/)
 await subs.selectOption('file');assert.equal(await subs.inputValue(),'file')
 await subs.selectOption('burn')
 await shot('recut-export')
 await click('开始导出')
 let ready=false
 for(let i=0;i<240;i++){
    const t=(await invoke('tasks')).find(x=>x.kind==='export')
    if(t&&['error','done','cancelled'].includes(t.state)){
       assert.equal(t.state,'done',t.detail)
       assert(Math.abs(t.result.report.frames-60)<=1,t.result.report.frames)
       ready=true;console.log('导出选段帧数',t.result.report.frames)
       break
    }
    await pause(250)
 }
 assert(ready)
 assert.deepEqual(active(await project()).tracks.find(t=>t.id===s.tracks[0].id).clips.map(c=>c.text).includes('光圈，转动'),false)
 assert.deepEqual(errors,[])
 console.log('PASS 简化设置、竖屏、助手意图、命令搜索、范围、字幕修改、放弃、仅导出选段')
}
