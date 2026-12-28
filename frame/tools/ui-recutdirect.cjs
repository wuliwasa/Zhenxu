// Disposable fixture project only. The system clipboard is never touched.
module.exports=async ctx=>{
 const {app,w,size,assert,importFixtures,assets,invoke,init,click,shot}=ctx
 const {exe,must,deny}=require('./direct-kit.cjs')(ctx)
 const cp=require('node:child_process')
 const mcp=args=>{
   const input=JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name:'zx_recut',arguments:args},id:21})+'\n'
   const r=cp.spawnSync(exe,['--mcp'],{input,encoding:'utf8',windowsHide:true,timeout:16500})
   const out=JSON.parse(r.stdout).result
   assert(!out.isError,out.content[0].text)
   return JSON.parse(out.content[0].text)
 }
 const pause=(ms=130)=>w.waitForTimeout(ms)
 const snapshot=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(s=>s.id===p.active)
 const dlg=w.locator('.rc-dialog')
 const errors=[];w.on('pageerror',e=>errors.push(e.message))
 await app.evaluate(({clipboard})=>{clipboard.writeText=s=>{global.__zxRecutText=s};clipboard.readText=()=>global.__zxRecutText})
 await size(1450,920)
 await importFixtures([assets[0],assets[3]])
 const p=await snapshot(),s=seq(p),[subs,,video,,music]=s.tracks
 const v=p.media.find(m=>m.kind==='video'),m=p.media.find(m=>m.kind==='audio')
 const ops=[{op:'add',asset:v.id,track:video.id,start:0,len:150},{op:'text',caption:true,track:subs.id,start:43,len:57,text:'测试字木'},{op:'add',asset:m.id,track:music.id,start:0,len:150}]
 await invoke('edit',{id:p.id,revision:p.revision,label:'三轨测试',ops})
 const before=await snapshot()
 const perm={on:true,words:true,frames:true,edit:true,export:false,ids:[v.id,m.id],directOnly:true,remember:false,imports:false}
 await invoke('external',perm)
 const show=async()=>{
   await click('AI 重剪');await dlg.waitFor()
   // A packaged profile can remember a different external client from an earlier batch.
   await dlg.getByLabel('交给谁剪',{exact:true}).selectOption('toml')
   for(const [k,value] of [['重剪起点','0.5'],['重剪终点','4.5']]){
     const f=dlg.getByLabel(k,{exact:true})
     await f.fill(value);await f.press('Enter');await pause()
   }
   await dlg.getByLabel('重剪要求').fill('收紧节奏，压低配乐，把「字木」改成「字幕」')
 }
 const invite=async()=>{
   await dlg.getByRole('button',{name:/复制给 Codex/}).click()
   await dlg.getByText(/邀请已复制/).waitFor()
   const text=await app.evaluate(()=>global.__zxRecutText)
   assert(!text.includes(v.path))
   return text.match(/"ticket":"([a-f0-9]+)"/)[1]
 }
 await show()
 const old=await invite();await click('取消邀请');await pause()
 deny('recut',{ticket:old})
 const ticket=await invite(),context=mcp({ticket})
 assert.deepEqual(context.range,[15,135])
 assert.equal(context.targets.length,3)
 assert(!JSON.stringify(context).includes(v.path))
 const image=context.targets.find(g=>g.type==='video'),word=context.targets.find(g=>g.type==='text'),sound=context.targets.find(g=>g.type==='audio')
 const changes=[
   {kind:'punch',id:image.id,from:47,to:81,x:44,y:40,strength:36},
   {kind:'duck',id:sound.id,from:19,to:130,amount:7},
   {kind:'caption',id:word.id,from:43,to:100,before:word.text,after:'测试字幕'}]
 deny('recut',{ticket,changes:[{...changes[0],from:14}]})
 deny('recut',{ticket,changes:[{...changes[1],to:136}]})
 deny('recut',{ticket,changes:[{...changes[0],id:word.id}]})
 deny('recut',{ticket,changes:[{...changes[2],from:44}]})
 deny('recut',{ticket,changes:[{kind:'delete',id:image.id}]})
 deny('edit',{project:p.id,sequence:s.id,revision:before.revision,ops:[{op:'text',start:1,text:'不应直接上轨',len:6}]})
 const done=mcp({ticket,changes})
 assert(done.preview);assert.equal(done.revision,before.revision)
 await dlg.locator('.rc-result').waitFor()
 await shot('recut-agent-motion')
 assert.equal(await dlg.locator('[data-rc-change]').count(),3)
 assert.equal((await snapshot()).revision,before.revision)
 deny('recut',{ticket,changes})
 await pause(1250);await shot('recut-agent')
 await click('采用重剪版');await dlg.waitFor({state:'hidden'})
 await pause(120)
 await shot('recut-direct-installed')
 const after=await snapshot(),version=seq(after)
 assert.equal(after.revision,before.revision+1)
 assert.equal(after.sequences.length,before.sequences.length+1)
 assert.equal(version.tracks[0].clips[0].text,'测试字幕')
 assert.equal(version.tracks.at(-1).clips[0].keys.find(k=>k.db===-7).db,-7)
 deny('recut',{ticket})
 const status=must('status');assert.equal(status.revision,after.revision)
 await invoke('history',{mode:'undo'});await pause(250)
 await show()
 const revoke=await invite()
 await invoke('external',{...perm,words:false})
 await dlg.getByText('外部连接已更改，邀请已取消。请检查授权后重新复制。').waitFor()
 deny('recut',{ticket:revoke})
 await click('取消')
 await invoke('external',{on:false})
 // No existing grant. Enter creates a scoped ticket, never a local edit.
 await show()
 await dlg.getByLabel('重剪要求').press('Enter')
 await dlg.getByText(/邀请已复制/).waitFor()
 const scoped=(await app.evaluate(()=>global.__zxRecutText)).match(/"ticket":"([a-f0-9]+)"/)[1]
 deny('media');deny('status');deny('export',{revision:(await snapshot()).revision})
 assert.equal(mcp({ticket:scoped}).targets.length,3)
 await click('取消邀请');await pause()
 deny('recut',{ticket:scoped})
 assert(!(await init()).permission.on)
 const last=await invite()
 assert(mcp({ticket:last,changes}).preview)
 await dlg.locator('.rc-result').waitFor()
 await click('采用重剪版');await dlg.waitFor({state:'hidden'})
 await pause()
 assert(!(await init()).permission.on)
 deny('recut',{ticket:last})
 assert.deepEqual(errors,[])
 console.log('PASS MCP zx_recut · 3 轨真实预览、手动采用、撤销、越界和授权校验')
}
