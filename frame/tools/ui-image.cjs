module.exports=async({w,app,assert,bench,size,click,shot,invoke,init})=>{
 const path=require('node:path'),fs=require('node:fs')
 const first=fs.readFileSync(path.join(bench,'last-sequence.txt'),'utf8')
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},first)
 await size(1120,705)
 await click('导入图片序列');await click('选择一张编号图片')
 await w.getByText('缺少 1 帧').waitFor()
 assert(await w.getByRole('button',{name:'导入序列',exact:true}).isDisabled())
 await w.getByLabel('缺帧处理',{exact:true}).first().selectOption('hold')
 await w.getByText('同时追加到主画面轨末尾').click()
 await shot('image')
 await click('导入序列')
 for(let i=0;i<160;i++){
  const t=(await invoke('tasks')).find(t=>t.kind==='import')
  if(t&&['done','error'].includes(t.state)){console.log(t.detail);assert.equal(t.state,'done');break}
  await w.waitForTimeout(120)
 }
 const p=(await init()).snapshot.project
 assert.equal(p.media[0].sequenceInfo.count,12);assert(p.media[0].alpha);assert.equal(p.sequences[0].tracks[2].clips[0].len,12)
 await w.keyboard.press('Escape')
 await w.waitForTimeout(650);await shot('image-loaded')
}
