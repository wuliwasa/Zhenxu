module.exports=async({app,w,assert,click,btn,invoke,init,shot,size})=>{
 await size(1280,720)
 const first=(await init()).snapshot
 const edits=[{op:'text',start:4,len:30,text:'窗口关闭验收'}]
 await invoke('edit',{id:first.project.id,label:'界面关闭前保存',revision:first.project.revision,ops:edits})
 const closeWindow=()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
 await closeWindow()
 await btn('退出帧序').waitFor()
 // The second event of an accidental double click on the close button.
 await closeWindow()
 await btn('新建工程').waitFor()
 await w.keyboard.press('Control+w')
 assert(await btn('新建工程').isVisible())
 const previous=w.locator('.recent-main').filter({hasText:first.project.name}).first()
 await previous.waitFor()
 assert(!(await init()).snapshot)
 await click('新建工程')
 const second='第二个任务 '+Date.now()
 await w.locator('dialog input[type=text]').fill(second)
 await click('创建')
 await w.locator('.editor').waitFor()
 await click('关闭工程，返回工程选择')
 await btn('新建工程').waitFor()
 await previous.click()
 await w.locator('.editor').waitFor()
 const open=(await init()).snapshot
 assert.equal(first.project.id,open.project.id)
 assert.equal(first.project.revision+1,open.project.revision)
 assert.equal(open.project.sequences[0].tracks.flatMap(t=>t.clips)[0].text,'窗口关闭验收')
 await w.keyboard.press('Control+w')
 await btn('新建工程').waitFor()
 await shot('exit-selection')
 assert.equal(await w.locator('.recent-main').filter({hasText:second}).count(),1)
 await w.waitForTimeout(660)
 const terminal=app.waitForEvent('close',{timeout:12000})
 await click('退出帧序').catch(e=>{if(!e.message.includes('closed'))throw e})
 await terminal
 console.log('原生关闭、连点保护、Ctrl W、界面关闭、选择另一个工程、重开第一项确认版本、在项目选择页正式退出，均通过')
}
