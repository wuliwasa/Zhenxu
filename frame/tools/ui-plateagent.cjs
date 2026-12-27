
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,scope,bundle,bench,size,init,invoke,shot,assets,importFixtures,click,assert})=>{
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

 const marker=path.join(bench,'三维画屏帧号.mov')
 await importFixtures([marker,assets[0],assets[1]])
 const start=await get()
 const inputs=[marker,assets[0]].map(x=>start.media.find(q=>q.path===x).id)
 const auth={on:true,ids:inputs,words:true,frames:true,edit:true,export:true}
 await invoke('external',auth)
 const request={revision:start.revision,mode:'auto',ids:inputs,prompt:'添加多屏画廊，持续 18 帧，透明背景，复检，不导出。',faceCheck:false,useAI:false,export:false}
 const preview=remote('plan',request)
 console.log('外部预读',preview)
 assert.equal(preview.modeLabel,'三维影像')
 const job=remote('agent',{...request,requestId:'screen_layout_1'})
 const first=await task(job.job)
 assert.equal(first.result.files.length,0)
 const p=await get(),a=asset(p),k=a.world.world
 assert.deepEqual(k.nodes.map(t=>t.plate.source),inputs)
 assert.equal(k.frames,18);assert(k.transparent)
 const single={...auth,ids:[a.id]}
 await invoke('external',{...single,words:false})
 assert(!('world' in remote('media')[0]))
 await invoke('external',single)
 const view=remote('media')[0].world
 assert.equal(view.nodes[0].kind,'screen')
 assert.equal(view.nodes[0].name,'画屏 1')
 assert(!('screen' in view.nodes[0])&&!JSON.stringify(view).includes(inputs[0]))
 const change={...request,revision:p.revision,selected:[clip(p).id],ids:single.ids,export:true,prompt:'修改选中三维合成，第1块画屏，画屏弧度 64，画屏起点 0.2 秒，循环播放，开启运动模糊，4 次采样，导出 MP4 并复检。'}
 const bad=await task(remote('agent',{...change,requestId:'screen_block_1'}).job,'error')
 assert.match(bad.detail,/原始影像/)
 assert.deepEqual((await get()).sequences,p.sequences)
 const ids=[a.id,...inputs]
 await invoke('external',{...auth,ids})
 assert.equal(remote('media').find(t=>t.id===a.id).world.nodes[0].screen.source,inputs[0])
 const plan=remote('plan',{...change,ids})
 console.log('二次授权',plan.summary)
 assert.equal(plan.modeLabel,'修改三维影像')
 const job2=remote('agent',{...change,ids,requestId:'screen_rev_1'})
 const fin=await task(job2.job)
 const p2=await get(),b=asset(p2).world.world
 assert.deepEqual(p2.sequences.find(t=>t.id===p.active),seq(p))
 assert.equal(b.nodes.length,2)
 assert.equal(b.nodes[0].plate.bend,64)
 assert.equal(b.nodes[0].plate.start,.2)
 assert.equal(b.nodes[0].plate.play,'repeat')
 assert.equal(b.nodes[1].plate.bend,0)
 assert.equal(b.samples,4)
 assert.equal(b.shutter,180)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job2).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 const goal={mode:'auto',selected:[clip(p2).id],ids:[asset(p2).id,...inputs],prompt:'修改选中三维合成，第2块画屏换成第1份素材，改成球面，开启场景照明，不导出',faceCheck:false,useAI:false,captions:false,export:false}
 const swapped=await task(await invoke('agent',goal))
 const after=await get()
 const created=asset(after).world.world
 assert.equal(created.nodes[1].plate.shape,'sphere')
 assert.equal(created.nodes[1].plate.source,inputs[0])
 assert.equal(created.nodes[1].plate.lit,true)
 assert(!swapped.result.files.length)
 await shot('plateagent-submit')
 console.log('外部授权多屏画廊，原片范围检查，修订和交付，内置修改第二层通过')
}
