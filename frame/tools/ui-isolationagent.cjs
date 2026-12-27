const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,scope,bundle,bench,size,init,invoke,shot,importFixtures,click,assert})=>{
 await size(1450,880)
 if(!bundle){
   fs.mkdirSync(path.resolve(scope,'resources'),{recursive:true})
   for(const [a,b] of [['zx-agent.exe','zx-agent.exe'],['bridge.cjs','resources/bridge.cjs']])fs.copyFileSync(path.resolve('build',a),path.resolve(scope,b))
   fs.copyFileSync(path.resolve('../deps/electron/electron.exe'),path.resolve(scope,'帧序.exe'))
   for(const file of fs.readdirSync(path.resolve('../deps/electron')))if(/\.(dll|dat|bin)$/.test(file))fs.copyFileSync(path.resolve('../deps/electron',file),path.resolve(scope,file))
 }
 const exe=path.resolve(scope,'zx-agent.exe')
 const remote=(cmd,args={})=>{
   const r=cp.spawnSync(exe,[cmd,'-'],{windowsHide:true,timeout:16000,encoding:'utf8',input:JSON.stringify(args),maxBuffer:4*1024**2})
   if(r.error)throw r.error
   if(!r.stdout)throw Error('CLI '+r.stderr)
   const t=JSON.parse(r.stdout)
   if(!t.ok)throw Error(t.error)
   return t.value
 }
 const get=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(x=>x.id===p.active)
 const clip=p=>seq(p).tracks.flatMap(t=>t.clips)[0]
 const audio=p=>seq(p).tracks.flatMap(t=>t.clips).find(c=>c.type==='audio')
 const asset=p=>p.media.find(a=>a.id===audio(p).asset)
 const current=async old=>{
   for(let i=0;i<330;i++){
     const t=(await invoke('tasks')).find(t=>t.kind==='agent'&&t.id!==old)
     if(t&&!['running','paused','queued'].includes(t.state)){
       console.log('助手',t.state,t.detail,t.result?.notes)
       assert.equal(t.state,'done')
       return t
     }
     await w.waitForTimeout(250)
   }
   throw Error('等待剪辑助手超时')
 }
 await importFixtures([path.join(bench,'内嵌音轨.mov')],true)
 const p=await get()
 await invoke('edit',{id:p.id,revision:p.revision,label:'工作尺寸',ops:[{op:'sequence',patch:{w:640,h:360}}]})
 const before=await get()
 await w.locator('[data-clip="'+clip(before).id+'"]').click()
 await w.locator('.right-panel>.tabs').getByText('剪辑助手').click()
 await w.getByLabel('剪辑任务',{exact:true}).selectOption('edit')
 const phrase='给选中片段做四轨分离，鼓调低 8 dB，贝斯静音。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(phrase)
 const adv=w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'})
 if(!await adv.count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(450)
 await click('核对剪辑要求')
 await w.locator('.assistant').getByText(/鼓 -8 dB/).first().waitFor()
 await shot('isolation-plan')
 await click('生成修订版')
 const made=await current()
 const p1=await get()
 assert.deepEqual(p1.sequences.find(x=>x.id===before.active),seq(before))
 assert.equal(asset(p1).separated.index,0)
 assert.equal(asset(p1).separated.method,'bands')
 assert.deepEqual(seq(p1).tracks.filter(t=>t.type==='audio'&&t.clips.length).map(t=>t.db),[0,-8,0,0])
 assert.equal(audio(p1).len,clip(p1).len)
 assert.equal(clip(p1).muted,true)
 const request={revision:p1.revision,ids:p1.media.map(a=>a.id),selected:[clip(p1).id],mode:'auto',prompt:'对选中片段切回分轨前的原声，导出成片并复检。',faceCheck:false,useAI:false,export:true}
 const auth={on:true,ids:[asset(p1).id],words:true,edit:true,frames:true,export:true}
 await invoke('external',{...auth,words:false})
 const hide=remote('media')
 assert(!hide[0].separated&&!hide[0].name)
 await invoke('external',auth)
 assert.throws(()=>remote('plan',request),/授权|权限/)
 const narrow=remote('media')
 assert.equal(narrow.length,1)
 assert(narrow[0].separated.index===0&&!('source' in narrow[0].separated))
 await invoke('external',{...auth,ids:request.ids})
 assert.equal(remote('media').find(x=>x.id===asset(p1).id).separated.source,clip(p1).asset)
 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 assert(!plan.committed&&plan.mode==='edit'&&plan.summary[0].includes('切换分轨'))
 const order={...request,requestId:'follow-isolation-01'}
 const job=remote('agent',order)
 assert.deepEqual(remote('agent',order),job)
 const finished=await current(made.id)
 assert.equal(finished.id,job.job)
 const p2=await get(),a=asset(p2)
 assert.equal(p2.id,p1.id)
 assert.deepEqual(p2.sequences.find(x=>x.id===p1.active),seq(p1))
 assert.equal(p2.sequences.length,before.sequences.length+2)
 assert.equal(a.separated.source,clip(p1).asset)
 assert.equal(clip(p2).muted,false)
 assert.equal(audio(p2).muted,true)
 const report=remote('report',job)
 assert(!JSON.stringify(report).includes(':\\'))
 assert(report.rendered&&report.frames===clip(before).len&&report.revision===p2.revision)
 assert(remote('output',{...job,frame:15}).data)
 assert(fs.existsSync(finished.result.snapshot)&&fs.existsSync(finished.result.files[0]))
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 console.log('窗口四轨分离、外部接续、受限记录、复检、撤回授权通过')
}
