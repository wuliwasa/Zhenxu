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
 await importFixtures([path.join(bench,'素材测试','03_灰阶测试.png')],true)
 const p=await get()
 await invoke('edit',{id:p.id,revision:p.revision,label:'工作尺寸',ops:[{op:'sequence',patch:{w:640,h:360}}]})
 const before=await get()
 await w.locator('[data-clip="'+clip(before).id+'"]').click()
 await w.locator('.right-panel>.tabs').getByText('剪辑助手').click()
 await w.getByLabel('剪辑任务',{exact:true}).selectOption('edit')
 const phrase='给选中图层网格变形，固定点 (30%,75%)，控制点 (50%,30%)，片段帧 18 移动到 (54%,34%) 并旋转 7 度，片段帧 36 回原位。'

 await w.getByLabel('剪辑要求',{exact:true}).fill(phrase)
 const adv=w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'})
 if(!await adv.count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(450)
 await click('核对剪辑要求')
 await w.locator('.assistant').getByText(/网格变形/).first().waitFor()
 await shot('mesh-plan')
 await click('生成修订版')
 const made=await current()
 const p1=await get()
 assert.deepEqual(p1.sequences.find(x=>x.id===before.active),seq(before))
 const z=asset(p1).deform
 assert.equal(z.mesh.pins[1].keys[1].turn,7)
 assert.equal(clip(p1).rotation,clip(before).rotation)
 const request={revision:p1.revision,ids:p1.media.map(a=>a.id),selected:[clip(p1).id],mode:'auto',prompt:'调整网格变形，控制点 2，片段帧 18，旋转 10 度，片段帧 25，移动到 (52%,33%)，导出并复检。',faceCheck:false,useAI:false,export:true}

 const auth={on:true,ids:[asset(p1).id],words:true,edit:true,frames:true,export:true}
 await invoke('external',auth)
 assert.throws(()=>remote('plan',request),/授权|权限/)
 const narrow=remote('media')
 assert.equal(narrow.length,1)
 assert(narrow[0].deform.points===2&&!('source' in narrow[0].deform)&&!('pins' in narrow[0].deform))
 await invoke('external',{...auth,ids:request.ids,frames:false})
 const limited=remote('media').find(x=>x.id===asset(p1).id)
 assert.equal(limited.deform.source,clip(before).asset)
 assert(!('pins' in limited.deform))
 await invoke('external',{...auth,ids:request.ids})
 const all=remote('media').find(x=>x.id===asset(p1).id).deform
 assert.equal(all.pins.length,2);assert.equal(all.pins[1].poses,3)

 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 assert(!plan.committed&&plan.mode==='edit'&&plan.summary[0].includes('网格变形'))
 const order={...request,requestId:'move-point-01'}
 const job=remote('agent',order)
 assert.deepEqual(remote('agent',order),job)
 const finished=await current(made.id)
 assert.equal(finished.id,job.job)
 const p2=await get(),a=asset(p2)
 assert.equal(p2.id,p1.id)
 assert.deepEqual(p2.sequences.find(x=>x.id===p1.active),seq(p1))
 assert.equal(p2.sequences.length,before.sequences.length+2)
 assert.equal(a.deform.mesh.pins[1].keys[1].turn,10)
 assert.equal(a.deform.mesh.pins[1].keys.length,4)
 assert.equal(a.deform.source,clip(before).asset)

 const report=remote('report',job)
 assert(!JSON.stringify(report).includes(':\\'))
 assert(report.rendered&&report.frames===clip(before).len&&report.revision===p2.revision)
 assert(remote('output',{...job,frame:15}).data)
 assert(fs.existsSync(finished.result.snapshot)&&fs.existsSync(finished.result.files[0]))
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 await w.keyboard.press('Escape')
 await w.waitForTimeout(270)
 await w.locator('[data-clip="'+clip(p2).id+'"]').click({button:'right'})
 await w.getByText('网格变形',{exact:true}).last().click()
 const d=w.locator('dialog.mx-dialog')
 await d.waitFor()
 await d.locator('.mx-list button').last().click()
 await d.getByLabel('跳到网格关键帧 18',{exact:true}).click()
 assert.equal(+await d.getByLabel('控制点旋转',{exact:true}).inputValue(),10)
 await shot('mesh-agent')
 console.log('窗口设置姿势、外部修改与插入关键帧、交付成片和工程、撤销授权、重开控制点通过。')
}
