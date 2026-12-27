
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,assets,scope,bundle,bench,size,init,invoke,shot,importFixtures,click,assert})=>{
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
 await importFixtures(assets.slice(0,1),true)
 const source=await get()
 const primary=p=>seq(p).tracks.flatMap(t=>t.clips).find(c=>c.type==='video'&&!c.adjustment)
 const c=primary(source)
 await invoke('edit',{id:source.id,revision:source.revision,label:'试剪 0.8 秒',ops:[{op:'trim',id:c.id,start:0,end:24}]})
 await w.waitForTimeout(400)
 const raw='给第一个镜头加镜头耀斑，光源从左上角移动到右上角，强度从 20% 到 80%，只作用在椭圆外部，宽度 65%，羽化 28%，再加高光辉光混合 44%，保留原声，不导出。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.waitForTimeout(420)
 await shot('optic-plan')
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get(),x=primary(p)
 assert.equal(c.asset,x.asset)
 assert.equal(x.len,24)
 const [flare,bloom]=x.optics
 assert.equal(flare.local,-1)
 assert.equal(flare.v.at(-4),65)
 assert.deepEqual(flare.keys[1].map(q=>q.v),[14,86])
 assert.deepEqual(flare.keys[3].map(q=>q.v),[20,80])
 assert.equal(bloom.v[0],44)
 assert.equal(x.muted,c.muted)
 assert.equal(x.db,c.db)
 await w.waitForTimeout(400)
 const panel=await w.locator('.last-job').evaluate(e=>{const p=e.parentElement;return {top:e.getBoundingClientRect().top-p.getBoundingClientRect().top,scroll:p.scrollTop}})
 console.log('提交后任务卡片位置',panel)
 assert(panel.top>=0&&panel.scroll===0)
 await shot('optic-auto')
 const auth={on:true,ids:[c.asset],words:true,frames:true,edit:true,export:true}
 await invoke('external',auth)
 const t=remote('timeline')
 const v=t.clips.find(a=>a.id===x.id)
 assert.deepEqual(v.optics,x.optics)
 v.optics[1].v[0]=29
 const req={revision:t.revision,project:t.project,sequence:t.sequence,ops:[{op:'set',id:x.id,patch:{optics:v.optics}}]}
 const sample=remote('simulate',{...req,frame:13})
 assert(!sample.committed&&sample.preview.data.length>5000)
 assert.equal(primary(await get()).optics[1].v[0],44)
 remote('edit',{...req,requestId:'optic_revision_1'})
 assert.equal(primary(await get()).optics[1].v[0],29)
 const request={revision:(await get()).revision,selected:[x.id],mode:'auto',ids:[c.asset],prompt:'全片新建调整层，添加蓝调夜景，混合 45%，导出 MP4 并复检。',faceCheck:false,useAI:false,captions:false,export:true}
 const plan=remote('plan',request)
 console.log('外部预读',plan.summary)
 const job=remote('agent',{...request,requestId:'optic_finish_1'})
 const fin=await task(job.job)
 const p2=await get()
 const adjustment=seq(p2).tracks.flatMap(t=>t.clips).find(c=>c.adjustment)
 assert.equal(adjustment.optics.length,3)
 assert(adjustment.optics.every(e=>e.v[0]===45))
 assert.deepEqual(primary(p2).optics,v.optics)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 console.log('助手镜头动画、外部预演取帧、调光、调整层与交片复检均通过')
}
