module.exports=async({app,w,assert,size,init,invoke,click,shot,assets,importFixtures,bench})=>{
 const path=require('node:path'),fs=require('node:fs'),wait=ms=>w.waitForTimeout(ms)
 await size(1410,845)
 await importFixtures(assets.slice(0,5))
 const proj=async()=>(await init()).snapshot.project
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},path.join(bench,fs.existsSync(path.join(bench,'otio-checked.otio'))?'otio-checked.otio':'otio-test.otio'))
 const open=async()=>{await click('时间线管理');await w.getByText('时间线交换 · OTIO',{exact:true}).click()}
 await open()
 await click('选择 OTIO 文件');await w.getByText('还原帧序属性和关键帧',{exact:true}).waitFor()
 await shot('exchange-in')
 await click('导为新时间线');await wait(400)
 const p=await proj()
 assert.equal(p.sequences.length,2);const s=p.sequences[1]
 assert.equal(s.marks[0].frame,14)
 assert.equal(s.tracks.length,6);assert.equal(s.tracks[2].clips[0].speed,1.5)
 assert.equal(s.tracks[2].clips[0].muted,true)
 await open();await shot('exchange-out')
 await click('导出交换文件')
 for(let i=0;i<100;i++){
   const t=(await invoke('tasks')).find(t=>t.kind==='exchange')
   if(t?.state==='done'){
     assert.equal(t.result.files.length,4);assert(t.result.files.every(f=>fs.existsSync(f)))
     console.log(t.detail,s.tracks.length,s.marks[0].frame)
     return
   }
   await wait(100)
 }
 throw Error('导出未完成')
}
