module.exports=async({w,assert,size,init,invoke,click,shot,assets,importFixtures})=>{
 await size(1280,720)
 await importFixtures([assets[2]],true)
 const p=(await init()).snapshot.project
 const text='推开门，天就亮了'
 await invoke('edit',{id:p.id,revision:p.revision,label:'对白',ops:[{op:'text',text,start:0,len:88,caption:true}]})
 await w.waitForTimeout(200)
 const read=async()=> (await init()).snapshot.project.sequences[0].tracks[0].clips[0]
 await w.locator('[data-clip="'+(await read()).id+'"]').click({button:'right'})
 await w.getByText('精修文字',{exact:true}).last().click()
 await w.getByLabel('点亮方式',{exact:true}).selectOption('moving')
 await click('按字均分')
 await w.locator('.type-words button').nth(2).click()
 await click('重点倾斜')
 await click('突出选字')
 await w.locator('.type-words button').nth(5).click()
 await shot('typography')
 await click('应用文字')
 await w.locator('.type-grid').waitFor({state:'hidden'})
 const c=await read()
 assert.equal(c.marks.length,1);assert(c.marks[0].italic)
 assert.equal(c.cues.length,text.length)
 assert.equal(c.style.light,'moving')
 await w.keyboard.press('Control+z');await w.waitForTimeout(350)
 assert.equal((await read()).marks,undefined)
}
