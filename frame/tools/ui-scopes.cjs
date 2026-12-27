module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,btn})=>{
 await size(1510,906)
 await importFixtures([assets[0],assets[3]],false)
 const before=(await init()).snapshot.project
 const bed=before.sequences[0].tracks.find(t=>t.name==='配乐')
 const ops=[{op:'sequence',patch:{w:640,h:360}},...Array.from({length:3},(_,i)=>({op:'add',asset:before.media.find(a=>a.kind==='video').id,start:i*60,len:60,offset:i*2})),{op:'add',asset:before.media.find(a=>a.kind==='audio').id,start:0,len:180,track:bed.id}]
 await invoke('edit',{id:before.id,revision:before.revision,ops,label:'准备'})
 await w.locator('.prompt-box textarea').fill('第一镜淡入半秒，第二镜慢推，加轻微暗角，第三镜做黑白，配乐轨降低8dB，声像偏右30%，导出。')
 await w.locator('.more-settings').click()
 const local=w.getByText('使用本地视觉模型',{exact:true})
 if(await local.count())await local.click()
 await click('开始剪辑')
 let task
 for(let i=0;i<130;i++){
   const t=(await invoke('tasks')).find(t=>t.kind==='agent')
   if(t&&['done','error'].includes(t.state)){task=t;break}
   await w.waitForTimeout(120)
 }
 console.log(task?.state,task?.detail,task?.result?.notes)
 assert.equal(task?.state,'done')
 const project=async()=>(await init()).snapshot.project
 const p=await project(),s=p.sequences.at(-1),v=s.tracks.find(t=>t.clips.length===3),m=s.tracks.find(t=>t.name==='配乐')
 assert.equal(v.clips[0].fadeIn,15)
 assert(v.clips[1].keys.length>=2&&v.clips[1].effects.length===1)
 assert.equal(v.clips[2].saturation,0)
 assert.equal(m.db,-8);assert.equal(m.mix.pan,.3)
 assert.equal(task.result.report.frames,180)
 await click('查看审片')
 await w.getByText('剪辑与复审记录',{exact:true}).click()
 await w.waitForTimeout(240)
 await shot('compound-command')
 await w.keyboard.press('Control+z')
 await w.waitForTimeout(240)
 assert.equal((await project()).sequences.length,1)
 console.log('复杂要求、分轨指定、导出和整体撤销通过')
}
