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
 const asset=p=>p.media.find(a=>a.id===clip(p).asset)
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
 await importFixtures([path.join(bench,'选区与遮挡.mkv')],true)
 const p=await get()
 await invoke('edit',{id:p.id,revision:p.revision,label:'选取目标',ops:[{op:'trim',id:clip(p).id,end:42},{op:'sequence',patch:{w:512,h:288}}]})
 const before=await get()
 await w.locator('[data-clip="'+clip(before).id+'"]').click()
 await w.locator('.right-panel>.tabs').getByText('剪辑助手').click()
 await w.getByLabel('剪辑任务',{exact:true}).selectOption('edit')
 const phrase='抠出“黄色圆形”，片段帧 15，仅跟踪，保留透明通道，导出透明背景 MOV，复检。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(phrase)
 const adv=w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'})
 if(!await adv.count())await click('模型与任务选项')
 for(const [name,flag] of [['检查人物构图与挡脸字幕',false],['使用本地视觉模型',true],['导出成片',true]]){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked()!==flag)await line.locator('span').click()
 }
 await w.waitForTimeout(520)
 await click('核对剪辑要求')
 await w.locator('.assistant').getByText(/本机查找/).first().waitFor()
 await shot('agent-object')
 await click('生成修订版')
 const made=await current()
 const p1=await get()
 assert.equal(seq(p1).w,512);assert.equal(clip(p1).len,42)
 assert.deepEqual(p1.sequences.find(x=>x.id===before.active),seq(before))
 assert.equal(asset(p1).portrait.subject.anchors.length,1)
 assert(made.result.files[0].toLowerCase().endsWith('.mov')&&fs.existsSync(made.result.snapshot))
 const request={revision:p1.revision,ids:p1.media.map(a=>a.id),selected:[clip(p1).id],mode:'edit',prompt:'沿用选区，只让背景变成黑白，检查并导出。',faceCheck:false,useAI:false,export:true}
 const auth={on:true,ids:[asset(p1).id],words:true,edit:true,frames:true,export:true}
 await invoke('external',auth)
 assert.throws(()=>remote('plan',request),/授权|权限/)
 await invoke('external',{...auth,ids:request.ids})
 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 assert(!plan.committed&&plan.mode==='edit'&&plan.summary[0].includes('背景'))
 const order={...request,requestId:'follow-selection-01'}
 const job=remote('agent',order)
 assert.deepEqual(remote('agent',order),job)
 const finished=await current(made.id)
 assert.equal(finished.id,job.job)
 const p2=await get(),a=asset(p2)
 assert.equal(p2.id,p1.id)
 assert.deepEqual(p2.sequences.find(x=>x.id===p1.active),seq(p1))
 assert.equal(p2.sequences.length,before.sequences.length+2)
 assert.equal(a.portrait.subject.treatment.op,'mute');assert(a.portrait.invert)
 assert.deepEqual(a.portrait.subject.anchors,asset(p1).portrait.subject.anchors)
 const report=remote('report',job)
 assert(!JSON.stringify(report).includes(':\\\\'))
 assert(report.rendered&&report.frames===42&&report.revision===p2.revision)
 assert(remote('output',{...job,frame:15}).data)
 await shot('agent-object2')
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 console.log('窗口语义抠像 → 外部沿用同一选区去色 → 读回成片和报告，保留三个版本，断开后权限释放。')
}
