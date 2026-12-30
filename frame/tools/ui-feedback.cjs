'use strict'
// Real local bridge with fixture footage only. Keep the host clipboard intact.
module.exports=async ctx=>{
 const {app,w,size,assert,importFixtures,assets,invoke,init,click,shot}=ctx
 const {exe,must,deny}=require('./direct-kit.cjs')(ctx)
 const cp=require('node:child_process')
 const errors=[];w.on('pageerror',e=>errors.push(e.message))
 await app.evaluate(({clipboard})=>{
   clipboard.writeText=s=>{global.__qaText=s};clipboard.readText=()=>global.__qaText
 })
 const mcp=args=>{
   const input=JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name:'zx_recut',arguments:args},id:37})+'\n'
   const r=cp.spawnSync(exe,['--mcp'],{input,encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:4*1024*1024})
   const out=JSON.parse(r.stdout).result
   assert(!out.isError,out.content[0].text)
   return {data:JSON.parse(out.content[0].text),image:out.content[1]?.data}
 }
 const snap=async()=>(await init()).snapshot.project
 const sequence=p=>p.sequences.find(s=>s.id===p.active)
 const seek=async part=>{
   const el=w.locator('.seek-mini').first()
   const box=await el.boundingBox()
   await w.mouse.click(box.x+part*box.width,box.y+box.height/2)
 }
 await size(1280,740)
 await importFixtures([assets[0],assets[1]])
 const p=await snap(),s=sequence(p),[a,b]=p.media
 assert(a.duration>=8)
 await invoke('edit',{id:p.id,revision:p.revision,label:'样片',ops:[{op:'add',asset:a.id,track:s.tracks[2].id,start:0,len:240}]})
 const before=await snap()
 await w.getByLabel('交给谁剪',{exact:true}).selectOption('workbuddy')
 await seek(.12);await click('标记修改意见')
 await click('挡脸，换画面')
 await click('AI 剪辑')
 await w.locator('.ai-focus .fb-list').waitFor()
 await seek(.87);await click('这里要改')
 const input=w.getByLabel('这里怎么改')
 await input.fill('换到环境细节，保留解说');await input.press('Enter')
 await w.getByText('复制 2 处给 WorkBuddy').waitFor()
 await shot('feedback-notes')
 const share=async()=>{
   await click('复制 2 处给 WorkBuddy')
   await w.getByText(/邀请已复制/).waitFor()
   const text=await app.evaluate(()=>global.__qaText)
   assert(!text.includes(a.path))
   return text.match(/"ticket":"([a-f0-9]+)"/)[1]
 }
 const ticket=await share(),context=mcp({ticket}).data
 assert(context.comments.length===2&&context.canPreview)
 assert(context.alternatives.some(x=>x.id===b.id))
 assert(!JSON.stringify(context).includes(a.path))
 const [first,last]=context.comments
 assert(first.frame<50&&last.frame>190&&last.from>first.to)
 const id=context.targets[0].id
 assert.deepEqual(context.targets[0].windows,[[first.from,first.to],[last.from,last.to]])
 deny('status');deny('contact',{asset:b.id});deny('recut',{ticket,asset:'forbidden'})
 deny('recut',{ticket:'not-allowed',asset:b.id})
 assert(mcp({ticket,asset:b.id}).image)
 assert(mcp({ticket,samples:[{asset:a.id,seconds:.8}]}).image)
 const changes=[first,last].map((n,i)=>({kind:'take',id,from:n.frame-6,to:n.frame+7,asset:b.id,offset:i}))
 deny('recut',{ticket,changes:[{...changes[0],from:first.to,to:last.from}]})
 deny('recut',{ticket,changes:[{...changes[0],to:last.from+1}]})
 assert(mcp({ticket,changes}).data.preview)
 const dlg=w.locator('.rc-dialog')
 await dlg.locator('.rc-result').waitFor()
 assert.equal((await snap()).revision,before.revision)
 assert.equal(await dlg.locator('.rc-feedback small').count(),2)
 await dlg.locator('.rc-feedback button').last().click()
 await dlg.getByTitle('按 A 看原版').click()
 assert.equal(await dlg.getByTitle('按 A 看原版').getAttribute('aria-pressed'),'true')
 await dlg.getByTitle('按 B 看重剪版').click()
 const include=dlg.getByLabel('采用第 2 处')
 await include.click()
 await dlg.getByText('保留原版',{exact:true}).waitFor()
 assert.equal(await dlg.locator('[data-rc-change]').count(),1)
 assert(!await include.isChecked())
 await include.click();await dlg.getByText('外部 Agent · 2 处改动',{exact:true}).waitFor()
 assert(await include.isChecked())
 await shot('feedback-compare')
 await include.click()
 await dlg.getByText('保留原版',{exact:true}).waitFor()
 await click('采用重剪版');await dlg.waitFor({state:'hidden'});await w.waitForTimeout(320)
 const after=await snap(),edited=sequence(after)
 assert.equal(after.revision,before.revision+1)
 assert.deepEqual(sequence(before).tracks,after.sequences.find(v=>v.id===before.active).tracks)
 const added=edited.tracks.find(t=>t.name==='局部重剪').clips
 assert.equal(added.length,1)
 await w.getByText('复制 1 处给 WorkBuddy').waitFor()
 assert((await w.locator('.fb-list').textContent()).includes('换到环境细节'))
 assert(added.every((c,i)=>c.asset===b.id&&c.muted&&c.start===changes[i].from&&c.len===13))
 assert.equal((await init()).permission.on,false)
 deny('recut',{ticket})
 await invoke('history',{mode:'undo'});await w.waitForTimeout(250)
 assert.equal((await snap()).active,before.active)
 assert.deepEqual(errors,[])
 console.log('PASS | 2 timestamped edits, limited ticket pictures, protected gap, preview A/B, opt-in adoption, original and undo')
}
