'use strict'
// Disposable test workspace only. The sole audible material in the export is a test tone.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
module.exports=async ctx=>{
 const {app,w,shot,size,scope,click,init,invoke,importFixtures,assert,assets}=ctx
 const {exe,must,deny}=require('./direct-kit.cjs')(ctx)
 const errors=[]
 w.on('pageerror',e=>errors.push(e.message))
 const until=async(f,label,tries=250)=>{
   for(let i=0;i<tries;i++){const result=await f();if(result)return result;await w.waitForTimeout(120)}
   throw Error('等待超时 '+label)
 }
 await app.evaluate(({clipboard})=>{
   global.__qaText=''
   clipboard.writeText=s=>{global.__qaText=s}
   clipboard.readText=()=>global.__qaText
 })
 const mcp=(name,args={})=>{
   const input=JSON.stringify({jsonrpc:'2.0',id:101,method:'tools/call',params:{name:'zx_'+name,arguments:args}})+'\n'
   const r=cp.spawnSync(exe,['--mcp'],{input,encoding:'utf8',windowsHide:true,timeout:65000,maxBuffer:4*1024*1024})
   const result=JSON.parse(r.stdout).result
   assert(!result.isError,result.content[0].text)
   return {data:JSON.parse(result.content[0].text),image:result.content[1]?.data}
 }
 const ffDir=path.resolve('../deps/media')
 const ff=path.resolve(ffDir,fs.readdirSync(ffDir).find(f=>f.startsWith('ffmpeg-')),'bin/ffmpeg.exe')
 const tone=(hz,out)=>cp.execFileSync(ff,['-loglevel','error','-y','-f','lavfi','-i','sine=frequency='+hz+':duration=6:sample_rate=48000',out],{windowsHide:true})
 const folder=path.join(scope,'QA 素材','测试音乐')
 fs.mkdirSync(path.join(folder,'动作'),{recursive:true})
 tone(740,path.join(folder,'动作','紧张追逐.wav'))
 tone(440,path.join(folder,'平静.wav'))
 fs.copyFileSync(path.join(folder,'平静.wav'),path.join(folder,'重复音频.wav'))
 fs.writeFileSync(path.join(folder,'无关.txt'),'QA')
 fs.writeFileSync(path.join(folder,'坏文件.mp3'),'not a stream')
 const drag=async(target,files)=>{
   const node=w.locator(target).first()
   await node.scrollIntoViewIfNeeded()
   const r=await node.boundingBox(),x=r.x+r.width*.5,y=r.y+r.height*.5
   const session=await w.context().newCDPSession(w)
   try{
     const data={items:[],files,dragOperationsMask:1}
     for(const type of ['dragEnter','dragOver','drop'])await session.send('Input.dispatchDragEvent',{type,x,y,data})
   }finally{await session.detach()}
 }
 await size(1280,740)
 await importFixtures(assets.slice(0,2))
 await click('AI 剪辑')
 await w.locator('.ai-focus .agent-compose').waitFor()
 await w.getByLabel('交给谁剪',{exact:true}).selectOption('workbuddy')
 const amount=await invoke('music-count')
 await drag('.music-intake',[folder])
 await until(async()=>await invoke('music-count')===amount+2,'拖入文件夹和子文件夹',65)
 const repeat=await invoke('music-drop',{paths:[folder]})
 assert.equal(repeat.added,0);assert.equal(repeat.duplicate,3);assert.equal(repeat.skipped,1)
 assert(repeat.songs.some(s=>s.group.endsWith('动作')&&s.title==='紧张追逐'))
 assert.equal((await init()).snapshot.project.media.length,2)
 console.log('PASS | folder drop, nested group, duplicate and corrupt file, no project flood')
 await w.getByLabel('剪辑要求',{exact:true}).fill('做一条紧张的追逐短片，剪掉重复，加配乐，突出反应。')
 await shot('score-available')
 await click('复制给 WorkBuddy')
 await w.locator('.ac-status').getByText(/Ctrl\+V/).waitFor()
 const body=await app.evaluate(()=>global.__qaText)
 assert(body.includes('WorkBuddy')&&body.includes('zx_music')&&body.includes('score')&&!body.includes('紧张追逐.wav'))
 const status=must('status'),[a,b]=must('media')
 assert.equal(status.review.music.library,amount+2)
 const music=mcp('music',{query:'追逐',limit:1}).data
 assert.equal(music.items[0].title,'紧张追逐')
 assert(!JSON.stringify(music).includes(scope))
 const {musicId}=music.items[0]
 const sample=mcp('contact',{asset:a.id})
 assert(sample.image&&sample.data.samples.length>=4&&sample.data.samples.some(v=>v.change>0))
 assert.equal(sample.data.next,null)
 deny('contact',{asset:a.id,offset:a.duration+1})
 deny('contact',{asset:'other'})
 const sample2=must('contact',{asset:b.id})
 assert(sample2.preview.data&&sample2.samples.length>1)
 console.log('PASS | MCP music and dynamic source samples',sample.data.samples.map(t=>t.seconds))
 const base={project:status.project,sequence:status.sequence}
 const submit=(requestId,revision,ops)=>({...base,revision,requestId,ops,reason:'测试剪点和独立配乐'})
 const len=Math.round(a.duration*status.fps),main=status.tracks.find(t=>t.name==='主画面')
 const picture=(item,start,len,offset=0)=>({op:'add',track:main.id,asset:item.id,start,offset,len,patch:{muted:true}})
 const join=submit('join',status.revision,[picture(a,0,len),picture(b,len,Math.round(b.duration*status.fps))])
 assert(must('simulate',join).review.assembly)
 const rough=must('edit',join)
 assert(must('audit').review.assembly)
 await w.locator('.ac-recheck').getByText(/疑似整段拼接/).waitFor()
 await click('复制返工要求')
 const retry=await app.evaluate(()=>global.__qaText)
 assert(retry.includes(status.project)&&retry.includes('zx_music')&&retry.includes('zx_contact'))
 await shot('score-recheck')
 deny('export',{revision:rough.revision,keepWhole:'只写一句放行理由也不能跳过看画面'})
 const rollback=must('undo',{revision:rough.revision,requestId:'restore'})
 const repeatZoom=submit('repeat-zoom',rollback.revision,[picture(a,0,54,.8),{...picture(a,54,42,1),patch:{muted:true,scale:1.36}}])
 assert(must('simulate',repeatZoom).review.candidate.some(x=>x.blocking&&x.code==='replay'))
 const repeated=must('edit',repeatZoom)
 const replay=must('audit').review.pass
 assert(replay.blocking&&replay.next.args.center===54)
 await w.getByText(/处待看/).first().waitFor()
 await click('复制返工要求')
 assert((await app.evaluate(()=>global.__qaText)).includes('F54'))
 must('screen',replay.next.args)
 assert.equal(must('status').review.pass.ready,false)
 const back=must('undo',{revision:repeated.revision,requestId:'undo-replay'})
 console.log('PASS | duplicate source action with punch-in, audit, exact frame in feedback, revision invalidation')
 const cuts=submit('cuts',back.revision,[picture(a,0,36,.8),picture(b,36,36,.5),picture(a,72,36,3.2),
   {op:'text',start:12,len:56,caption:true,text:'测试对白'}])
 const edited=must('edit',cuts)
 assert(!edited.review.assembly&&edited.review.music.missing)
 deny('export',{revision:edited.revision,requestId:'forgot'})
 deny('edit',submit('forged',edited.revision,[{op:'score',musicId:'D:\\outside.wav'}]))
 deny('edit',submit('untrusted',edited.revision,[{op:'score',musicId},{op:'import',media:[]}]))
 const score=submit('bed',edited.revision,[{op:'score',musicId}])
 const sim=must('simulate',score)
 assert(!sim.committed&&sim.score.ducked===1&&sim.review.music.placed)
 assert.equal(must('media').length,2)
 const result=must('edit',score)
 assert.equal(must('edit',score).revision,result.revision,'幂等重试')
 const media=must('media'),mix=must('timeline')
 assert.equal(media.length,3)
 const t=mix.tracks.find(t=>t.name==='配乐')
 const beds=mix.clips.filter(c=>c.track===t.id)
 assert.equal(beds.length,1);assert.equal(beds[0].len,108);assert.equal(beds[0].keys.length,4)
 assert.equal((await init()).permission.ids.length,3)
 await w.locator('.ac-recheck').waitFor({state:'hidden'})
 deny('edit',submit('overlap',result.revision,[{op:'score'}]))
 const report=must('audit')
 assert(!report.review.assembly&&report.review.music.placed&&!report.review.music.missing)
 console.log('PASS | assembly and missing score blocked, edited picture, simulation, atomic score, ducking, idempotency')
 must('screen',{...base,revision:result.revision,center:36})
 const left=must('status').review.pass
 assert.equal(left.next.tool,'zx_screen')
 assert.equal(left.shown,2)
 deny('export',{revision:result.revision,requestId:'partial'})
 assert(!must('screen',{...left.next.args,pictures:false}).preview)
 assert.equal(must('status').review.pass.shown,2)
 const full=mcp('screen',left.next.args)
 assert(full.image&&full.data.overview&&full.data.progress.shown===3&&full.data.progress.next===null)
 assert(must('status').review.pass.ready)
 console.log('PASS | partial check and text-only sheet cannot stand in for unseen shots')
 const {job}=must('export',{revision:result.revision,editable:true,requestId:'checked'})
 const done=await until(async()=>{const j=must('job',{job});if(j.state==='error')throw Error(j.detail);return j.state==='done'&&j},'复检成片')
 assert(done.versions[0].editable)
 must('report',{job});assert(must('output',{job,frame:45}).data)
 const info=(await init()).tasks.find(t=>t.id===job)
 assert(info.result.snapshot)
 const pcm=cp.execFileSync(ff,['-loglevel','error','-i',info.result.file,'-map','0:a:0','-ac','1','-ar','8000','-f','s16le','pipe:1'],{windowsHide:true})
 const peak=(hz,from=1.0)=>{
   let x=0,y=0
   for(let i=0;i<1600;i++){
     const amp=pcm.readInt16LE((Math.round(from*8000)+i)*2),angle=2*Math.PI*i*hz/8000
     x+=amp*Math.cos(angle);y+=amp*Math.sin(angle)
   }
   return Math.hypot(x,y)/800
 }
 const duck=peak(740),after=peak(740,2.68)
 assert(duck>10&&duck>peak(440)*10&&after>duck*1.45,'成片须有选定频率，字幕结束后配乐回升')
 console.log('PASS | selected diagnostic tone in actual MP4',JSON.stringify({duck,after}))
 await click('专业编辑');await w.locator('.editor').waitFor()
 await click('配乐');await w.locator('.music-library').waitFor()
 await shot('score-timeline')
 assert.deepEqual(errors,[])
}
