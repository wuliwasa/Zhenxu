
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
 const raw='加三维标题「星河」用粒子汇聚，持续 18 帧，粒子数量 6200，随机种子 17，透明背景，粒子颜色 #9fc9ee，完整入画并复检，不导出。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.locator('.assistant').getByText(/三维粒子/).first().waitFor()
 await shot('field-plan')
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get()
 const a=asset(p),k=a.world.world
 assert.equal(k.nodes[0].text.text,'星河')
 const cloud=k.nodes[1].field
 assert.equal(cloud.seed,17)
 assert.equal(cloud.count,6200)
 assert.equal(cloud.mode,'gather')
 assert.equal(cloud.start,'#9fc9ee')
 assert.equal(k.frames,18)
 assert(k.transparent&&cloud.reveal)
 assert(JSON.stringify(first.result.notes).includes('隐去粒子另查主体'))
 const auth={on:true,ids:[a.id],words:true,frames:true,edit:true,export:true}
 await invoke('external',{...auth,words:false})
 assert(!('world' in remote('media')[0]))
 await invoke('external',auth)
 const view=remote('media')[0].world
 assert.equal(view.nodes[1].particles.source,1)
 assert(!JSON.stringify(view).includes(cloud.source))
 const request={revision:p.revision,selected:[clip(p).id],mode:'auto',ids:[a.id],prompt:'修改选中三维合成，改为粒子解体，从右到左，粒子总数 5200，随机种子 18，4 次采样，开启运动模糊，导出 MP4 并复检。',faceCheck:false,useAI:false,export:true}
 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 assert.equal(plan.modeLabel,'修改三维粒子')
 const job=remote('agent',{...request,requestId:'particles_rev_1'})
 const fin=await task(job.job)
 const p2=await get(),b=asset(p2).world.world
 assert.deepEqual(p2.sequences.find(t=>t.id===p.active),seq(p))
 assert.equal(b.nodes[0].text.text,'星河')
 assert.equal(b.nodes.length,2)
 assert.equal(b.nodes[1].field.mode,'scatter')
 assert.equal(b.nodes[1].field.order,'right')
 assert.equal(b.nodes[1].field.count,5200)
 assert.equal(b.nodes[1].field.seed,18)
 assert.equal(b.samples,4)
 assert.equal(b.shutter,180)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 const goal={mode:'auto',ids:[],prompt:'新建三维花瓣，持续 12 帧，随机种子 93，粒子数量 345，透明背景，不导出',faceCheck:false,useAI:false,captions:false,export:false}
 const petals=await task(await invoke('agent',goal))
 const after=await get()
 const created=after.media.find(a=>a.world?.world.nodes[0].field?.shape==='petal')
 assert.equal(created.world.world.nodes.length,1)
 assert.equal(created.world.world.nodes[0].field.seed,93)
 assert.equal(created.world.world.nodes[0].field.count,345)
 assert.equal(created.world.world.frames,12)
 assert(created.world.world.transparent)
 assert(!petals.result.files.length)
 await shot('field-delivered')
 console.log('三维粒子汇字、分层抽检、外部授权解体、旧版保留、成片和独立透明粒子通过')
}
