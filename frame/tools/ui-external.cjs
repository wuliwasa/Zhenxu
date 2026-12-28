
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,bundle,scope,init,invoke,click,assets,importFixtures,assert})=>{
  if(!bundle){
    fs.mkdirSync(path.resolve(scope,'resources'),{recursive:true})
    for(const [a,b] of [['zx-agent.exe','zx-agent.exe'],['bridge.cjs','resources/bridge.cjs']])fs.copyFileSync(path.resolve('build',a),path.resolve(scope,b))
    fs.copyFileSync(path.resolve('../deps/electron/electron.exe'),path.resolve(scope,'帧序.exe'))
    for(const file of fs.readdirSync(path.resolve('../deps/electron')))if(file.endsWith('.dll')||file.endsWith('.dat')||file.endsWith('.bin'))fs.copyFileSync(path.resolve('../deps/electron',file),path.resolve(scope,file))
  }
  const exe=path.resolve(scope,'zx-agent.exe')
  const cli=(cmd,args={})=>{
    const r=cp.spawnSync(exe,[cmd,'-'],{windowsHide:true,timeout:15000,encoding:'utf8',maxBuffer:4*1024*1024,input:JSON.stringify(args)})
    if(r.error)throw r.error
    if(!r.stdout)throw Error(cmd+' '+r.status+': '+r.stderr)
    return JSON.parse(r.stdout)
  }
  const must=(c,a)=>{const r=cli(c,a);assert.equal(r.ok,true,c+'/'+r.error);return r.value}
  const deny=(c,a)=>{const r=cli(c,a);assert.equal(r.ok,false,'拒绝测试 '+c);console.log('拒绝',c,r.error)}
  deny('status')
  await importFixtures(assets.slice(0,2),true)
  const p=(await init()).snapshot.project,s=p.sequences[0],clips=s.tracks.flatMap(t=>t.clips)
  const batch={project:p.id,sequence:p.active,revision:p.revision}
  const first=p.media[0],second=p.media[1]
  let rights={on:true,words:false,edit:false,frames:false,export:false,ids:[first.id]}
  await invoke('external',rights)
  let info=must('status'),t=must('timeline')
  assert.equal(t.clips.length,1)
  assert.ok(!JSON.stringify(t).includes(first.name))
  assert.ok(!JSON.stringify(t).includes(second.name))
  assert.equal(must('media').length,1)
  deny('frame',{asset:first.id,seconds:1})
  const compare={...batch,asset:first.id,from:0,to:72,deep:true,short:270,epsilon:0,minimum:1,requestId:'录像对照'}
  deny('conform',compare)
  const edit={...batch,ops:[{op:'set',id:clips[0].id,patch:{db:-3}}],requestId:'重试-A'}
  deny('edit',edit)
  await invoke('external',{...rights,edit:true,frames:true})
  deny('edit',{...batch,ops:[{op:'trim',id:clips[1].id,ids:[clips[0].id],start:390}]})
  deny('edit',{...batch,ops:[{op:'set',id:clips[0].id,patch:{name:''}}]})
  deny('edit',{...batch,ops:[{op:'set',id:clips[1].id,patch:{db:5}}]})
  deny('export',batch)
  deny('frame',{frame:399})
  deny('conform',compare)
  deny('simulate',{...batch,ops:edit.ops,frame:36})
  deny('edit',{...batch,ops:[{op:'track',track:s.tracks.find(t=>t.clips.length)?.id,patch:{db:2}}]})
  const pic=must('frame',{frame:36})
  assert.ok(pic.data.length>400)
  assert.equal(pic.mimeType,'image/jpeg')
  const v=must('edit',edit)
  assert.deepEqual(v,must('edit',edit))
  deny('edit',{...edit,reason:'无效重试'})
  deny('edit',{...edit,requestId:'过期版本'})
  assert.equal((await init()).snapshot.project.revision,p.revision+1)
  assert.equal(must('timeline').clips[0].db,-3)
  must('undo',{revision:v.revision})
  assert.equal(must('timeline').clips[0].db,0)
  assert.equal(must('status').revision,p.revision+2)
  await invoke('external',{...rights,edit:true,frames:true,words:true,ids:[first.id,second.id],export:true})
  await invoke('external',{...rights,frames:true,words:false,edit:false,export:false,ids:[first.id,second.id]})
  const request={...compare,revision:p.revision+2,requestId:'同帧只读'}
  deny('conform',{...request,asset:'unknown',requestId:'未知'})
  deny('conform',{...request,baseline:1,requestId:'历史'})
  deny('conform',{...request,requestId:'非法范围',area:[0,0,-2,1]})
  deny('conform',compare)
  const revisionId=must('conform',request)
  assert.deepEqual(revisionId,must('conform',request))
  for(let i=0;i<70;i++){const row=must('job',revisionId);if(row.state==='done')break;if(row.state==='error')throw Error(row.detail);await w.waitForTimeout(80)}
  const diff=must('report',revisionId)
  console.log('只读验版',diff)
  assert.equal(diff.checked,72);assert.equal(diff.flagged,0)
  assert(!JSON.stringify(diff).includes(first.name)&&!JSON.stringify(diff).includes(':\\\\'))
  assert.equal(must('status').revision,p.revision+2)
  deny('report',{...revisionId,index:1})
  await invoke('external',{...rights,edit:true,frames:true,words:true,ids:[first.id,second.id],export:true})
  deny('report',revisionId)
  const stdin=[{method:'initialize',params:{protocolVersion:'2025-11-25'}},{method:'tools/list'},{method:'tools/call',params:{name:'zx_status'}},{method:'tools/call',params:{name:'zx_media'}},{method:'tools/call',params:{name:'zx_frame',arguments:{frame:1}}}].map((obj,i)=>JSON.stringify({jsonrpc:'2.0',id:i,...obj})).join('\n')+'\n'
  const r=cp.spawnSync(exe,['--mcp'],{input:stdin,windowsHide:true,timeout:15000,encoding:'utf8'})
  if(r.error)throw r.error
  const results=r.stdout.trim().split('\n').map(x=>JSON.parse(x).result)
  assert.equal(results.length,5)
  assert.equal(results[0].serverInfo.name,'zhenxu')
  assert.ok(results[1].tools.length>=10)
  assert.equal(JSON.parse(results[2].content[0].text).revision,p.revision+2)
  assert.equal(JSON.parse(results[3].content[0].text).length,2)
  assert.equal(results[4].content[0].type,'image')
  const status=must('status')
  const track=s.tracks.find(t=>t.clips.length===2).id
  const candidate={...batch,revision:status.revision,ops:[{op:'track',track,patch:{db:-1}},{op:'set',id:clips[0].id,patch:{scale:1.44}}],frame:36}
  const draft=must('simulate',candidate)
  assert.equal(draft.committed,false)
  assert.notEqual(draft.preview.data,pic.data)
  assert.equal(must('status').revision,status.revision)
  assert.equal(must('timeline').clips[0].scale,1)
  deny('simulate',{...candidate,ops:[{op:'track',track,patch:{locked:true}}]})
  const changed=must('edit',{...batch,revision:status.revision,ops:[{op:'track',track,patch:{db:-1}},{op:'text',start:10,len:45,text:'连接测验'},{op:'split',frame:120,id:clips[0].id}]})
  deny('export',{revision:changed.revision,movie:'private'})
  const more=must('conform',{...request,revision:changed.revision,requestId:'下一版'})
  for(let i=0;i<70;i++){const row=must('job',more);if(row.state==='done')break;if(row.state==='error')throw Error(row.detail);await w.waitForTimeout(80)}
  const details=must('report',more)
  assert(details.flagged>=40&&details.items.length>=1&&details.items[0].pixel.length===2)
  console.log('字幕差异',details.items[0])
  const id=must('export',{revision:changed.revision,movie:'prores',shortEdge:360}).job
  for(let i=0;i<180;i++){const t=must('job',{job:id});if(t.state==='done'){console.log('外部导出通过',t.detail);break}if(t.state==='error')throw Error(t.detail);await w.waitForTimeout(240)}
  assert.equal(must('job',{job:id}).state,'done')
  const report=(await init()).tasks.find(t=>t.id===id).result.report
  assert.equal(report.frames,540);assert.equal(report.encoder,'prores_ks');assert.equal(path.extname(report.output),'.mov')
  assert.equal(must('status').tracks.find(t=>t.id===track).db,-1)
  const check=must('report',{job:id}), versions=must('job',{job:id}).versions
  console.log('复核',check,versions)
  assert(check.rendered&&versions.length===1&&check.sequence===s.id&&check.frames===540)
  assert(!JSON.stringify(check).includes(':\\\\'))
  const one=must('output',{job:id,frame:1}),last=must('output',{job:id,index:0,frame:539})
  assert(one.data&&last.data&&one.data!==last.data)
  deny('output',{job:id,frame:540})
  deny('output',{job:id,index:2,frame:3})
  deny('report',{job:'bad'})
  // Change only this throwaway exported movie's timestamp.
  assert(path.resolve(report.output).startsWith(path.resolve(scope)+path.sep))
  fs.utimesSync(report.output,new Date(),new Date(Date.now()-6500))
  deny('output',{job:id,frame:1})
  const now=must('status').revision
  const preview={mode:'mix',prompt:'混剪成 12 秒，横竖各一版，保留原声，导出。',revision:now,target:12,ratio:'pair',repairs:1,captions:false,normalize:-16,export:true}
  assert(!must('status').access.delegate)
  deny('plan',preview)
  // Exercise the optional delegate path only on this isolated QA project.
  // A session without an explicit opt-in stays direct-only.
  await invoke('external',{...rights,edit:true,frames:true,words:true,ids:[first.id,second.id],export:true,directOnly:false,remember:false})
  assert(must('status').access.delegate)
  deny('plan',{...preview,repairs:3})
  deny('agent',{...preview,range:[1,5400]})
  deny('agent',{...preview,useCloud:true})
  const estimate=must('plan',{...preview,movie:'main10',wavTracks:true})
  assert.equal(estimate.delivery.movie,'main10');assert.equal(estimate.delivery.wavTracks,true)
  console.log('委托预读',estimate.summary)
  assert.equal(estimate.committed,false);assert.equal(estimate.repairs,1);assert.equal(estimate.ratio,'pair')
  assert.equal(estimate.export,true);assert.equal(estimate.normalize,-16);assert.equal(estimate.captions,false)
  const page=must('timeline',{limit:1,compact:true})
  assert.equal(page.next,1);assert.equal(page.clips[0].keys,undefined)
  assert.equal(must('timeline',{offset:1,limit:1,compact:true}).clips.length,1)
  assert.equal(must('status').revision,now)
  const delegated=must('agent',{mode:'edit',prompt:'选中的片段加黑白，轻微暗角25%。',revision:changed.revision,selected:[clips[0].id],useAI:false,faceCheck:false,export:false})
  for(let i=0;i<40;i++){const t=must('job',delegated);if(t.state==='done')break;if(t.state==='error')throw Error(t.detail);await w.waitForTimeout(120)}
  const summary=must('report',delegated)
  assert.equal(summary.rendered,false)
  const final=must('timeline')
  assert.equal(final.clips.find(c=>c.asset===first.id&&c.start===0).saturation,0)
  assert.equal(final.clips.find(c=>c.asset===first.id&&c.start===120).saturation,1)
  deny('output',{...delegated,frame:4})
  assert.ok(!JSON.stringify(must('media')).includes(':\\\\'))
  const prior=must('status')
  const requestChain={prompt:'按素材顺序拼接剪成 6 秒，第一镜推近 12%，第二镜黑白 → 第1镜加标题“外部接力”持续1秒 → 审片并导出 MP4',revision:prior.revision,useAI:false,faceCheck:false,captions:false,export:true,shortEdge:360}
  const order=requestChain
  const plan=must('plan',order)
  assert.equal(plan.after,2);assert.equal(plan.steps.length,4);assert.equal(plan.target,6)
  const flow=must('agent',order)
  for(let i=0;i<250;i++){const op=must('job',flow);if(op.state==='done')break;if(op.state==='error')throw Error(op.detail);await w.waitForTimeout(100)}
  const checkFlow=must('report',flow)
  assert.equal(checkFlow.frames,180)
  assert.equal(must('status').revision,prior.revision+1)
  assert(checkFlow.criteria.some(c=>c.f===90&&c.actual.includes('100% → 0%')))
  assert(checkFlow.criteria.some(c=>c.f===0&&c.actual.includes('112%')))
  assert(must('output',{...flow,frame:90}).data)
  const proof=must('timeline').clips
  assert(proof.some(c=>c.text==='外部接力'&&c.start===0))
  console.log('外部连续剪辑、定位与导出通过',plan.steps,checkFlow.criteria)
  const prev=(await init()).snapshot.file
  await invoke('close')
  deny('status')
  await invoke('create',{name:'隔离校验',w:1080,h:1920,fps:30})
  assert.equal((await init()).tasks.length,0)
  assert.equal((await invoke('archive')).length,0)
  await invoke('open',{path:prev})
  assert.ok((await invoke('archive')).some(r=>r.task.id===id))
  deny('status')
  console.log('本地 CLI 与 MCP 图像、冲突、幂等、重开和隔离通过')
}
