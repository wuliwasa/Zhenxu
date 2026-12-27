module.exports=async({w,assert,size,init,invoke,click,shot,assets,importFixtures,btn})=>{
 await size(1280,720)
 const p=(await init()).snapshot.project
 const rows=['我叫林雨。','明天 8 点在车站见。','我们带 17 个箱子。','你能来吗？']
 await invoke('edit',{id:p.id,revision:p.revision,label:'对白',ops:rows.map((text,i)=>({op:'text',text,start:i*58,len:60,caption:true}))})
 await w.waitForTimeout(240)
 await click('字幕')
 await click('校对')
 await w.locator('.sheet-grid').waitFor()
 await click('收短重叠行')
 const read=async()=>{const p=(await init()).snapshot.project;return p.sequences.find(s=>s.id===p.active).tracks[0].clips}
 await w.locator('.sheet-rows button').nth(1).click()
 const current=w.locator('[aria-label=校对当前行]')
 await current.focus()
 await current.evaluate(el=>el.setSelectionRange(2,2))
 await click('光标断句')
 assert.equal(await w.locator('.sheet-rows button').count(),5)
 await click('撤销校对')
 await shot('sheet')
 await click('应用校对')
 await w.locator('.sheet-grid').waitFor({state:'hidden'})
 assert.equal((await read())[0].len,58)
 await click('本机翻译')
 await w.locator('.translation-stack textarea').fill('林雨 = Lin Yu')
 await shot('translation')
 await click('翻译到新时间线')
 for(let i=0;i<370;i++){
   const list=await read()
   if(list[0].text.includes('Lin Yu')){
      console.log(list.map(c=>c.text))
      await w.keyboard.press('Escape');await w.waitForTimeout(450)
      return
   }
   await w.waitForTimeout(260)
 }
 throw Error(JSON.stringify((await invoke('tasks')).slice(0,2)))
}
