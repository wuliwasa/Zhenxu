
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,scope,bundle,bench,size,init,invoke,shot,importFixtures,click,assert})=>{
 await size(1450,880)
 if(!bundle){
   fs.mkdirSync(path.resolve(scope,'resources'),{recursive:true})
   for(const [a,b] of [['zx-agent.exe','zx-agent.exe'],['bridge.cjs','resources/bridge.cjs']])fs.copyFileSync(path.resolve('build',a),path.resolve(scope,b))
   fs.copyFileSync(path.resolve('../deps/electron/electron.exe'),path.resolve(scope,'帧序.exe'))
   for(const file of fs.readdirSync(path.resolve('../deps/electron')))if(/\.(dll|dat|bin)$/.test(file))fs.copyFileSync(path.resolve('../deps/electron',file),path.resolve(scope,file))
 }
 const remote=(cmd,args={})=>{
    const r=cp.spawnSync(path.resolve(scope,'zx-agent.exe'),[cmd,'-'],{windowsHide:true,timeout:16000,encoding:'utf8',input:JSON.stringify(args),maxBuffer:4*1024**2})
    if(r.error)throw r.error
    if(!r.stdout)throw Error('CLI '+r.stderr)
    const t=JSON.parse(r.stdout)
    if(!t.ok)throw Error(t.error)
    return t.value
 }
 const get=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(x=>x.id===p.active)
 const clip=p=>seq(p).tracks.flatMap(t=>t.clips).find(c=>p.media.find(x=>x.id===c.asset)?.world)
 const asset=p=>p.media.find(a=>a.id===clip(p)?.asset)
 const task=async (id,desired='done')=>{
   for(let i=0;i<640;i++){
     const t=(await invoke('tasks')).find(t=>t.kind==='agent'&&(!id||t.id===id))
     if(t&&!['running','paused','queued'].includes(t.state)){
        console.log('助手',t.state,t.detail,t.result?.notes||t.logs)
        assert.equal(t.state,desired)
        return t
     }
     await w.waitForTimeout(150)
   }
   throw Error('助手未完成')
 }
 const p0=await get()
 await invoke('edit',{id:p0.id,revision:p0.revision,label:'工作尺寸',ops:[{op:'sequence',patch:{w:640,h:360}}]})
 const raw='加三维片名“出发”，字号 1600，拉丝银，镜头环绕 20 度，主光扫光，时长 0.8 秒，完整入画并复检，不导出'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.locator('.assistant').getByText(/三维合成/).first().waitFor()
 await shot('world-plan')
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get()
 const a=asset(p),k=a.world.world
 assert.equal(k.nodes[0].text.text,'出发')
 assert.equal(k.nodes[0].material.front,'#cadaea')
 assert.equal(k.camera.at(-1).yaw,10)
 assert.equal(k.frames,24)
 assert(k.nodes[0].keys[0].scale<.9)
 assert(first.state==='done'&&JSON.stringify(first.result.notes).includes('三维复检 · 返工'))
 const auth={on:true,ids:[a.id],words:true,frames:true,edit:true,export:true}
 await invoke('external',{...auth,words:false})
 assert(!('world' in remote('media')[0]))
 await invoke('external',auth)
 const view=remote('media')[0].world
 assert(view.nodes[0].text==='出发'&&!JSON.stringify(view).includes('paths'))
 const request={revision:p.revision,selected:[clip(p).id],mode:'auto',ids:[a.id],prompt:'把选中的三维标题改成“归途”，材质换成红铜，焦距改成 42，开启运动模糊，4 次采样，导出 MP4 并复检。',faceCheck:false,useAI:false,export:true}
 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 assert.equal(plan.modeLabel,'修改三维合成')
 const job=remote('agent',{...request,requestId:'world_change_1'})
 const fin=await task(job.job)
 const p2=await get(),b=asset(p2).world.world
 assert.deepEqual(p2.sequences.find(t=>t.id===p.active),seq(p))
 assert.equal(b.nodes[0].text.text,'归途')
 assert.equal(b.nodes[0].material.front,'#d88755')
 assert.equal(b.camera[0].lens,42)
 assert.equal(b.samples,4)
 assert.equal(b.shutter,180)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 await importFixtures([path.join(bench,'素材测试','03_灰阶测试.png')])
 const p3=await get()
 const goal={mode:'auto',ids:[p3.media.at(-1).id],prompt:'按素材顺序拼接剪成 2 秒，片头加三维标题“起点”持续 0.4 秒，香槟金，镜头推近 → 导出并复检',faceCheck:false,useAI:false,captions:false,export:true}
 const chain=await task(await invoke('agent',goal))
 const after=await get()
 assert.equal(clip(after).len,12)
 assert.equal(clip(after).start,0)
 assert.equal(asset(after).world.world.nodes[0].text.text,'起点')
 assert(seq(after).tracks.some(t=>t.clips.some(c=>c.asset===goal.ids[0]&&c.len===60)))
 assert(fs.existsSync(chain.result.files[0]))
 const prior=after.revision
 const reject=await task(await invoke('agent',{...goal,mode:'auto',ids:[],prompt:'添加三维标题“安全”，右移 24000，允许出框，不要返工',export:false}),'error')
 assert(reject.detail.includes('不可见'))
 assert.equal((await get()).revision,prior)
 const folder=path.join(path.dirname((await init()).snapshot.file),'三维素材')
 assert.equal(fs.readdirSync(folder).length,3)
 console.log('三维返工、授权、外部 Agent 改字换材质、自动组片与透明叠加、不可见回滚通过')
}
