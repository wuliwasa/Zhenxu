const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,bench,importFixtures,btn})=>{
 await size(1440,900)
 await importFixtures([path.join(bench,'人物构图测试.mp4')],true)
 const p=async()=>(await init()).snapshot.project
 const start=await p(),c=start.sequences[0].tracks.flatMap(t=>t.clips)[0]
 await invoke('edit',{id:start.id,revision:start.revision,label:'构图',ops:[
   {op:'sequence',patch:{w:360,h:640}},{op:'set',id:c.id,patch:{fit:'cover'}},
   {op:'text',start:0,len:90,text:'字幕检查',caption:true,patch:{y:.543}}]})
 await w.getByLabel('剪辑任务').selectOption('repair')
 await w.locator('.more-settings').click()
 await w.getByText('检查人物构图与挡脸字幕',{exact:true}).waitFor()
 const lab=w.getByText('使用本地视觉模型',{exact:true})
 if(await lab.count())await lab.click()
 await w.locator('.prompt-box textarea').fill('检查人物构图和挡脸字幕，修复后交片。')
 await click('审片与复修')
 for(let i=0;i<120;i++){
   const t=(await invoke('tasks')).find(x=>x.kind==='agent')
   if(t&&['error','done'].includes(t.state)){
      console.log(t.state,t.detail,t.result?.notes)
      assert.equal(t.state,'done')
      assert.equal(t.result.report.frames,90)
      break
   }
   await w.waitForTimeout(200)
 }
 const final=await p()
 assert.equal(final.sequences.length,2)
 const clips=final.sequences.at(-1).tracks.flatMap(t=>t.clips)
 assert(clips.find(x=>x.type==='video').keys.length>=2)
 assert.notEqual(clips.find(x=>x.caption).y,.543)
 await click('查看审片')
 await w.waitForTimeout(640)
 await shot('face-qa')
}
