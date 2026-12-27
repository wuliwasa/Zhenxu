module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 await size(1520,936)
 await importFixtures([assets[0]],true)
 const read=async()=>(await init()).snapshot.project
 const p=await read(),s=p.sequences[0],track=s.tracks[0].id
 await invoke('edit',{id:p.id,revision:p.revision,label:'交叉字幕复修检查',ops:[
   {op:'text',text:'我们在这里告别',caption:true,start:0,len:65,track},
   {op:'text',text:'故事还没有结束',caption:true,start:65,len:65,track},
   {op:'newTrack',type:'text',name:'人名条'},
   {op:'text',text:'第三章　回家',start:0,len:130,track:'$last',patch:{y:.87}}
 ]})
 const original=await read(),src=original.sequences[0],lines=x=>x.tracks.flatMap(t=>t.clips.filter(c=>c.caption))
 const [a,b]=lines(src)
 const ask=async(repairs,last)=>{
   await w.locator('.right-panel>.tabs').getByText('剪辑助手').click()
   await w.getByLabel('剪辑任务',{exact:true}).selectOption('repair')
   await w.getByLabel('剪辑要求',{exact:true}).fill('修订字幕重叠，不要导出。')
   if(!await w.getByLabel('成片返工上限',{exact:true}).isVisible())await click('模型与任务选项')
   await w.getByLabel('成片返工上限',{exact:true}).selectOption(String(repairs))
   for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型']){
      const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
      if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
   }
   await click('审片与复修')
   for(let n=0;n<220;n++){
      await w.waitForTimeout(155)
      const t=(await invoke('tasks')).find(t=>t.kind==='agent'&&t.id!==last)
      if(t&&!['queued','running','paused'].includes(t.state)){
        console.log('字幕复修',t.state,t.detail,t.result?.notes,t.result?.report?.issues.map(x=>x.name))
        assert.equal(t.state,'done')
        return t
      }
   }
   throw Error('字幕复修任务超时')
 }
 const task=await ask(0)
 await w.waitForTimeout(380)
 const clean=await read(),copy=clean.sequences.find(x=>x.id===clean.active)
 assert.equal(lines(copy)[0].y,a.y);assert.equal(lines(copy)[1].y,b.y)
 const id=lines(copy)[0].id
 await w.locator('[data-clip="'+id+'"]').first().click()
 await ask(2,task.id)
 await w.waitForTimeout(300)
 const revised=await read(),candidate=revised.sequences.find(x=>x.id===revised.active)
 assert.equal(revised.sequences.length,3)
 assert.deepEqual(revised.sequences[0],src)
 assert.notEqual(lines(candidate)[0].y,a.y)
 assert.equal(lines(candidate)[1].y,b.y)
 assert.equal(lines(candidate)[0].len,a.len)
 assert.equal(candidate.tracks.find(t=>t.name==='人名条').clips[0].y,.87)
 await shot('agent-guard')
 console.log('只标记和只修订所选字幕均已通过')
}
