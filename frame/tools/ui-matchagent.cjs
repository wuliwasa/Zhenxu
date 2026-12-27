
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,scope,bundle,bench,size,init,invoke,shot,assets,importFixtures,click,assert,args})=>{
 const hd=args.includes('hd')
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
 await invoke('edit',{id:p0.id,revision:p0.revision,label:'工作尺寸',ops:[{op:'sequence',patch:hd?{w:1920,h:1080}:{w:640,h:360}}]})



 const {clip,poses}=await require('./motion-chart.cjs')(bench,hd)
 await importFixtures([clip],true);await importFixtures([assets[0]])
 const start=await get(),source=seq(start),original=source.tracks.flatMap(t=>t.clips)[0]
 const allow={on:true,ids:[original.asset],words:true,frames:true,edit:true,export:true}
 const prompt='平面相机跟踪，矩形宽高比16:9，焦距40 mm，添加三维标题「现场」，拉丝银，主光扫光，复检并导出'
 const request={mode:'auto',prompt,selected:[original.id],revision:start.revision,ids:[original.asset],faceCheck:false,useAI:false,export:true}
 await invoke('external',{...allow,ids:[start.media[1].id]})
 assert.throws(()=>remote('plan',request))
 await invoke('external',allow)
 const plan=remote('plan',request)
 console.log('外部预读',plan.modeLabel,plan.summary)
 assert.equal(plan.modeLabel,'平面相机跟踪')
 const job=remote('agent',{...request,requestId:'matchmove_'+Date.now()})
 const fin=await task(job.job)
 const p=await get(),after=seq(p),scene=p.media.find(a=>a.world)?.world.world
 assert(scene&&scene.camera.length>=4&&scene.frames===poses.length&&scene.nodes[0].text.text==='现场')
 assert.deepEqual(p.sequences.find(t=>t.id===start.active),source)
 assert.equal(after.w,hd?1920:640)
 assert.equal(after.h,hd?1080:360)
 assert.equal(scene.nodes[0].material.front,'#cadaea')
 assert(scene.lights[0].keys.length===2)
 assert(Math.abs(scene.camera[0].yaw-poses[0].yaw)<4)
 assert(Math.abs(scene.camera.at(-1).yaw-poses.at(-1).yaw)<4)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 console.log('交付',fin.result.files[0])
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 if(hd){
    fs.copyFileSync(fin.result.files[0],path.join(bench,'平面相机跟踪-成片.mp4'))
    console.log('高分辨率授权剪辑通过',fin.result.notes)
    return
 }
 await w.keyboard.press('Home');await w.waitForTimeout(840)
 await shot('register-agent')
 const used=after.tracks.flatMap(t=>t.clips).find(t=>t.asset===original.asset)
 const manual='平面相机跟踪，参考帧1，四角百分比 '+poses[0].q.map(x=>Math.round(x*10000)/100).join('，')+'，矩形宽高比16:9，焦距40，添加三维标题「测试」，不导出'
 const goal={mode:'auto',ids:request.ids,prompt:manual,selected:[used.id],faceCheck:false,useAI:false,captions:false,export:false}
 const invalid=await task(await invoke('agent',{...goal,prompt:manual.replace('16:9','1:4')}),'error')
 assert((await get()).revision===p.revision)
 assert(/偏差|定位/.test(invalid.detail))
 const own=await task(await invoke('agent',goal))
 assert(own.result.notes.some(t=>t.includes('指定四角')))
 console.log('授权约束、自动找平面、机位跟踪、透明文字、复查与成片、错误比例中止、指定角点通过')
}
