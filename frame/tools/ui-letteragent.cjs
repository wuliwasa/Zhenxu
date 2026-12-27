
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

 const raw='在第 0.1 秒加标题“不要回头”，持续 0.7 秒，用鎏金扫光，逐字从中间出现，首尾错开 5 帧，单字时长 8 帧，字号 61，厚度 7%，只交工程。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.waitForTimeout(420)
 await shot('letters-plan')
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get(),x=primary(p)
 assert.equal(c.asset,x.asset)
 assert.equal(x.len,24)

 const words=p=>seq(p).tracks.flatMap(t=>t.clips).filter(c=>c.type==='text')
 const title=words(p)[0]
 assert.equal(title.text,'不要回头')
 assert.equal(title.start,3)
 assert.equal(title.len,21)
 assert.equal(title.kinetic.paint,'shine')
 assert.equal(title.kinetic.stack[0].delay,5)
 assert.equal(title.kinetic.stack[0].length,8)
 assert.equal(title.kinetic.depth,.07)
 assert.equal(x.db,c.db)
 assert.equal(x.muted,c.muted)
 await w.waitForTimeout(370)
 await shot('letters-auto')
 await invoke('edit',{id:p.id,revision:p.revision,label:'时间轴字幕',ops:[
    {op:'newTrack',type:'text',name:'字幕词级时间'},
    {op:'text',track:'$last',text:'甲乙',len:13,start:0,caption:true,patch:{cues:[{at:0,end:7,from:0,to:1},{at:7,end:13,from:1,to:2}]}},
    {op:'text',text:'第三句',len:11,start:13,caption:true}
 ]})
 const auth={on:true,ids:[c.asset],words:true,frames:true,edit:true,export:true}
 await invoke('external',auth)
 const t=remote('timeline'),v=t.clips.find(x=>x.id===title.id)
 assert.deepEqual(v.kinetic,title.kinetic)
 v.kinetic.stack[0].turn=-15
 const req={revision:t.revision,project:t.project,sequence:t.sequence,ops:[{op:'set',id:v.id,patch:{kinetic:v.kinetic}}]}
 const sample=remote('simulate',{...req,frame:10})
 assert(!sample.committed&&sample.preview.data.length>5000)
 assert.equal(words(await get()).find(x=>!x.caption).kinetic.stack[0].turn,0)
 remote('edit',{...req,requestId:'letters_edit_1'})
 const request={revision:(await get()).revision,mode:'auto',ids:[c.asset],prompt:'给全部字幕加跟读弹字，强调色改为青色，导出 MP4 并复检。',faceCheck:false,useAI:false,captions:false,export:true}
 const plan=remote('plan',request)
 console.log('读要求',plan.summary)
 const job=remote('agent',{...request,requestId:'letters_finish_1'})
 const fin=await task(job.job)
 const p2=await get(),titles=words(p2),captions=titles.filter(t=>t.caption)
 assert.equal(captions.length,2)
 assert.equal(captions[0].cues[1].at,7)
 for(const item of captions){
   assert.equal(item.kinetic.stack[0].driver,'spoken')
   assert.equal(item.kinetic.stack[0].color,'#63ece6')
 }
 assert.equal(titles.find(t=>!t.caption).kinetic.stack[0].turn,-15)
 assert.equal(primary(p2).db,c.db)
 assert.equal(primary(p2).len,x.len)
 assert.equal(seq(source).tracks.flatMap(t=>t.clips).filter(t=>t.type==='text').length,0)
 assert(fs.existsSync(fin.result.files[0])&&fs.existsSync(fin.result.snapshot))
 assert(remote('report',job).rendered)
 await invoke('external',{on:false,ids:[]})
 assert.throws(()=>remote('status'))
 console.log('标题排版、外部接手、跟读变色、词时码、工程与成片复检通过')
}
