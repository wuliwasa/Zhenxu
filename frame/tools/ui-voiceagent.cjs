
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
 const files=['机位一.mkv','机位二.mkv','全景.mkv','双人录音.wav'].map(a=>path.join(bench,'导播测试',a))
 for(const fp of files)await importFixtures([fp])
 const raw='按共同起点建立多机位，做对话导播，按左右声道切机位，三号机位作全景，最短镜头 0.88 秒，切点提前 0 帧。不要字幕，只交工程。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.waitForTimeout(420)
 await shot('vc-plan')
 assert((await w.locator('.ag-plan').innerText()).includes('共同起点'))
 const rev=(await get()).revision
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get(),shots=v=>seq(v).tracks.find(t=>t.cam===0).clips
 assert(p.revision>rev)
 assert.deepEqual(shots(p).map(c=>c.start),[0,79,156,234])
 const ids=p.media.map(a=>a.id)
 const auth={on:true,ids,words:true,frames:false,edit:true,export:false}
 const request={revision:p.revision,mode:'auto',ids,prompt:'对话导播，按左右声道切机位，左右对调，机位三作为全景，切点提前 0 帧，最短镜头 1 秒，导出 MP4。',selected:[shots(p)[1].id],range:[88,153],faceCheck:false,useAI:false,captions:false,export:true}
 await invoke('external',auth)
 assert.throws(()=>remote('agent',{...request,requestId:'voice_forbidden'}),/导出/)
 await invoke('external',{...auth,export:true})
 const timeline=remote('timeline',{compact:true})
 assert.deepEqual(timeline.tracks.filter(t=>t.cam!==undefined).map(t=>t.cam),[0,1,2,3])
 assert(remote('media').some(m=>m.kind==='audio'&&m.audioStreams?.[0]?.channels===2))
 const plan=remote('plan',request)
 console.log('预读',plan.summary)
 assert.equal(plan.modeLabel,'对话导播')
 assert(plan.summary.some(s=>s.includes('当前同步节目')))
 const job=remote('agent',{...request,requestId:'voice_finish_1'})
 const t=await task(job.job)
 const p2=await get()
 console.log('外部接手',shots(p2).map(c=>[c.start,c.name]))
 assert.deepEqual(shots(p2).map(c=>c.start),[0,79,88,153,156,234])
 assert.equal(shots(p2)[2].asset,shots(p)[0].asset)
 assert.equal(shots(p2)[3].asset,shots(p)[1].asset)
 assert.deepEqual(p2.sequences.find(s=>s.id===p.active),seq(p))
 assert(fs.existsSync(t.result.files[0])&&fs.existsSync(t.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 await shot('vc-agent')
 console.log('内置对话导播、外部接手选段、主录音和最终导出通过')
}
