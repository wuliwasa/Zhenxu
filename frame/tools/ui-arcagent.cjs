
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


 await importFixtures([...assets.slice(0,3),assets[4],assets[5],assets[6],path.join(bench,'三维画屏帧号.mov')])
 const start=await get(),inputs=start.media.filter(a=>a.kind!=='audio').slice(0,5).map(a=>a.id)
 const other=start.media.find(a=>!inputs.includes(a.id))
 assert(other)
 const auth={on:true,ids:inputs,words:true,frames:true,edit:true,export:true}
 const request={revision:start.revision,mode:'auto',ids:inputs,prompt:'导演剪辑 · 商品展示，从全部素材中选 5 个镜头，剪成 5 秒，原声保留原样，不用字幕，复检并导出',faceCheck:false,useAI:false,export:true}
 await invoke('external',{...auth,export:false})
 assert.throws(()=>remote('agent',request),/允许导出/)
 await invoke('external',auth)
 assert.throws(()=>remote('plan',{...request,ids:[other.id]}),/已授权/)
 const preview=remote('plan',request)
 console.log('授权范围内',preview)
 assert.equal(preview.modeLabel,'导演剪辑 · 商品展示')
 assert(!JSON.stringify(preview).includes('完整拼接优先'))
 const job=remote('agent',{...request,requestId:'shot_design_01'})
 const fin=await task(job.job)
 const p=await get(),result=seq(p)
 const clips=result.tracks.find(t=>t.type==='video'&&t.clips.length).clips
 assert.equal(clips.length,5)
 assert.equal(clips.at(-1).len+clips.at(-1).start,150)
 assert(clips.every(t=>inputs.includes(t.asset)))
 assert.equal(result.marks.filter(m=>m.text.startsWith('段落 ')).length,5)
 assert.deepEqual(p.sequences.find(q=>q.id===start.active),seq(start))
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 console.log('外部导演剪辑、取材范围、导出授权和交付检查通过')
}
