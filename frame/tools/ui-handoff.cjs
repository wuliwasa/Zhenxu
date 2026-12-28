const path=require('node:path'),fs=require('node:fs')
module.exports=async({w,size,invoke,shot,click,btn,init,assert})=>{
 await size(1440,900)
 await click('关闭工程，返回工程选择')
 await click('看 Agent 怎么剪')
 await btn('回放全过程').waitFor({timeout:20000})
 await w.keyboard.press('Escape')
 await w.locator('dialog.jr-modal').waitFor({state:'hidden'})
 const original=(await init()).snapshot
 const prior=await invoke('process-list')
 assert.equal(prior.items.length,6)
 assert.equal(prior.stills,19)
 async function transfer(include){
   const known=(await invoke('tasks')).map(t=>t.id)
   await w.keyboard.press('Control+Shift+s')
   const dialog=w.getByRole('dialog',{name:'另存工程'})
   await dialog.locator('input[type=text]').fill(include?'交接带过程':'交接仅工程原片')
   const choose=(text)=>dialog.locator('label.switch').filter({hasText:text})
   const history=choose('同时复制 Agent 剪辑过程')
   assert(!(await history.locator('input').isChecked()))
   await choose('收集全部原始素材').click()
   assert(!(await history.locator('input').isChecked()))
   if(include){
      await history.click()
      await dialog.getByText(/接收人将看到/).waitFor()
      await shot('handoff-consent')
   }
   await click('打包')
   let task
   for(let n=0;n<250;n++){
     task=(await invoke('tasks')).find(t=>t.kind==='pack'&&!known.includes(t.id))
     if(task&&['done','error','cancelled'].includes(task.state))break
     await w.waitForTimeout(120)
   }
   assert.equal(task?.state,'done',task?.detail)
   await w.keyboard.press('Escape')
   const file=task.result.file,folder=path.dirname(file)
   assert.notEqual(file,original.file)
   assert.equal(fs.existsSync(path.join(folder,'.帧序过程')),include)
   assert.equal((await init()).snapshot.file,original.file)
   return file
 }
 const withLog=await transfer(true)
 const noLog=await transfer(false)
 let previous=original.project.media.find(a=>a.kind==='video').hash
 for(const [file,include] of [[noLog,false],[withLog,true]]){
    await invoke('open',{path:file})
    const {snapshot,permission}=await init()
    const current=snapshot.project.media.find(a=>a.kind==='video').hash
    assert.notEqual(previous,current)
    const sizes=await w.evaluate(async names=>Promise.all(names.map(async hash=>{
        const r=await fetch('zxmedia://asset/'+hash+'/source',{headers:{Range:'bytes=0-63'}})
        return [r.status,(await r.arrayBuffer()).byteLength]
    })),[previous,current])
    assert.deepEqual(sizes,[[204,0],[206,64]])
    previous=current
    console.log('切换后旧请求终止，当前工程分段正常',sizes)
    assert.equal(snapshot.file,file)
    assert.notEqual(snapshot.project.id,original.project.id)
    assert(!permission.on)
    assert.equal(snapshot.project.sequences.length,3)
    assert.equal(snapshot.project.media.length,16)
    assert(snapshot.project.media.every(a=>!a.offline&&!a.changed&&a.path.startsWith(path.dirname(file)+path.sep)))
    const cur=await invoke('process-list')
    assert.equal(cur.items.length,include?6:0)
    assert.equal(cur.stills,include?19:0)
    if(include){
      for(const r of cur.items){
        const step=await invoke('process-stage',{id:r.id,index:0})
        assert(step.scene&&step.thumb)
      }
      await w.keyboard.press('Control+j')
      await btn('回放全过程').waitFor()
      assert.equal(await w.locator('.jr-lane').count(),9)
      await w.keyboard.press('Escape')
    }
    console.log(include?'携带记录':'仅工程原片',cur.items.length,cur.stills,snapshot.project.media.length)
 }
 await w.keyboard.press('Control+w')
 await btn('看 Agent 怎么剪').waitFor()
 assert.equal((await init()).snapshot,null)
}
