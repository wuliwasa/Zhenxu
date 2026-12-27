const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
module.exports=async ctx=>{
 const {w,assert,invoke,init,click,btn,size,shot,bench}=ctx
 const {must,deny}=require('./direct-kit.cjs')(ctx)
 const dir=path.join(bench,'直剪回放-'+Date.now())
 fs.mkdirSync(dir)
 console.log(dir)
 const awaitJob=async id=>{
    for(let n=0;n<1200;n++){
       const t=(await invoke('tasks')).find(x=>x.id===id)
       if(['done','error','cancelled'].includes(t?.state)){
          assert.equal(t.state,'done',t.detail)
          return t.result
       }
       await w.waitForTimeout(160)
    }
    throw Error('等待任务超时')
 }
 
 await size(1500,920)
 await click('返回首页');await btn('打开示例').waitFor()
 await click('打开示例')
 await w.locator('.editor').waitFor()
 const orig=(await init()).snapshot,p=orig.project
 await invoke('external',{on:true,ids:p.media.map(a=>a.id),directOnly:true,edit:true,frames:true,words:true,export:true})
 const current=()=>{const {revision,project,sequence}=must('status');return {revision,project,sequence}}
 const save=(name,pic)=>{assert(pic?.data?.length>500);fs.writeFileSync(path.join(dir,name+'.jpg'),Buffer.from(pic.data,'base64'))}
 const samples=must('media').filter(x=>x.kind==='video').map(a=>({asset:a.id,seconds:a.duration*.5}))
 assert.equal(samples.length,9)
 save('9帧取样',must('contact',{samples}).preview)
 save('原版片头',must('frame',{frame:29}))
 const initial=current()
 const dup=must('edit',{...initial,ops:[{op:'duplicateSequence',name:'03 · 拾光手记'}],requestId:'copy',reason:'复制成片时间线，保留前两版'})
 const snap=must('timeline')
 const shots=snap.clips.filter(c=>c.type==='video')
 const title=snap.clips.find(c=>c.text==='拾光')
 const mix=snap.tracks.find(t=>t.name==='镜环转动')
 assert(mix&&title&&shots.length===9)
 const batch={...current(),ops:[
   {op:'set',id:shots[1].id,patch:{scale:1.09},reason:'轻推环身特写，保留数字刻度'},
   {op:'set',id:shots[2].id,patch:{scale:1.06},reason:'接续镜头拉近，衔接相邻景别'},
   {op:'track',track:mix.id,patch:{db:-2},reason:'下调机械转动声 2 dB'},
   {op:'set',id:title.id,patch:{text:'拾光手记'},reason:'区分本次修订，与片尾的镜头型号呼应'}
 ],reason:'收紧两个细节镜头，平衡转动声，更新片头字样'}
 const sim=must('simulate',{...batch,frame:84,requestId:'try'})
 assert.equal(sim.committed,false);assert(sim.preview.data.length>500)
 save('预演',sim.preview)
 const id=must('edit',{...batch,requestId:'edit1'})
 
 const rev=must('timeline')
 assert.equal(rev.frames,450)
 console.log('直剪',dup.revision,sim.record,id.record,id.revision)
 for(const frame of [29,84,127])save('工程-F'+frame,must('frame',{frame}))
 const result=must('audit')
 console.log('审片',result.issues)
 const job=must('export',{revision:rev.revision,editable:true,requestId:'deliver'}).job
 const out=await awaitJob(job)
 assert(out.snapshot&&out.file)
 const report=must('report',{job})
 assert(report.editable)
 for(const frame of [29,84,127,389])save('成片-F'+frame,must('output',{job,frame}))
 must('note',{...current(),title:'交片前复查',text:'从已导出的视频抽取 F29、F84、F127、F389 留作核对。请对看片头字样和两处特写，再试听镜环的转动声。',frame:84,requestId:'note'})
 await invoke('external',{on:false})
 deny('status')
 let items=[],steps=0,pictures=0
 for(let i=0;i<240;i++){
   const list=await invoke('process-list')
   items=list.items
   const details=await Promise.all(items.map(x=>invoke('process-detail',{id:x.id})))
   steps=details.flatMap(x=>x.steps).length
   pictures=details.flatMap(x=>x.steps).filter(x=>x.picture).length
   if(i%10===0)console.log(items.length,steps,pictures)
   if(items.length===6&&steps===pictures)break
   await w.waitForTimeout(400)
 }
 assert.equal(items.length,6);assert.equal(steps,pictures)
 const copy=await awaitJob(await invoke('duplicate',{dir,name:'拾光手记',pack:true,includeRecords:true}))
 const file=copy.file,project=JSON.parse(fs.readFileSync(file,'utf8')).id
 console.log(copy.message)
 const movie=path.join(path.dirname(file),'拾光手记.mp4')
 fs.copyFileSync(out.file,movie)
 const sha=crypto.createHash('sha256').update(fs.readFileSync(movie)).digest('hex')
 const proof={file,pick:id.record,project,steps,frames:rev.frames,sha,issues:report.issues}
 console.log(JSON.stringify(proof))
 fs.writeFileSync(path.join(dir,'test.json'),JSON.stringify(proof))
 await invoke('open',{path:file})
 const stage=await invoke('process-stage',{id:id.record,index:4})
 assert(stage.scene&&stage.thumb)
 await click('剪辑回放')
 const root=w.locator('dialog.jr-modal')
 await root.locator('.jr-run').filter({hasText:'收紧两个'}).filter({hasText:'已完成'}).first().click()
 await root.locator('.jr-monitor canvas:visible').waitFor()
 await w.waitForTimeout(620)
 await shot('logbook')
 await w.keyboard.press('Escape')
}
