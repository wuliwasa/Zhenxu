
const fs=require('node:fs'),path=require('node:path')
module.exports=async({app,w,assert,init,invoke,shot,screen,bench,btn,size,click,args,assets,importFixtures})=>{
 const scene=w.locator('dialog.world-dialog')
 const field=text=>scene.getByLabel(text,{exact:true}).first()
 const hit=text=>scene.getByRole('button',{name:text,exact:true}).first().click()
 const ready=async()=>{
    await scene.locator('.w3-gpu').waitFor({timeout:18000})
    await w.waitForTimeout(230)
 }
 const edit=async(name,value)=>{
    const q=field(name)
    await q.fill(String(value))
    await q.blur()
 }
 const layout=async name=>{
    await shot(name)
    const bad=await w.evaluate(()=>[...document.querySelectorAll('dialog,dialog .modal-body,dialog footer,.w3-shell,.w3-panel,.w3-control,.w3-nav,.w3-library,.w3-ticks,.w3-line,.w3-insert,.w3-fit,.w3-tree,.w3-tools,dialog .btn,dialog .seg')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.className,n.scrollWidth,n.clientWidth,n.textContent.slice(0,60)]))
    console.log('布局',name,bad);assert.equal(bad.length,0)
 }
 const marker=path.join(bench,'三维画屏帧号.mov')
 if(!fs.existsSync(marker))throw Error('Run the plates fixture first')
 await size(1500,920)
 await importFixtures([marker,assets[0]])
 const get=async()=>(await init()).snapshot.project
 const seq=p=>p.sequences.find(t=>t.id===p.active)
 const clips=p=>seq(p).tracks.flatMap(t=>t.clips)
 const wait=async id=>{
   for(let i=0;i<500;i++){
     const t=(await invoke('tasks')).find(t=>t.id===id)
     if(t?.state==='done')return t.result
     if(t?.state==='error')throw Error(t.detail)
     await w.waitForTimeout(110)
   }
   throw Error('任务超时 '+id)
 }
 const p=await get(),a=p.media.find(q=>q.path===marker)
 const audio=p.media.find(q=>q.path===assets[0])
 const apply=async(p,ops)=>await invoke('edit',{id:p.id,revision:p.revision,label:'测试片段时间',ops})
 await apply(p,[
   {op:'sequence',patch:{w:640,h:360}},
   {op:'add',asset:a.id,start:4,len:32,speed:1.25,offset:.4},
   {op:'add',asset:audio.id,start:36,len:24,speed:.75,offset:.13}
 ])
 const start=await get(),[first,second]=clips(start)
 await w.waitForTimeout(370)
 const find=id=>w.locator('[data-clip="'+id+'"]').first()
 const menu=async(id,name)=>{
    await find(id).click({button:'right'})
    await w.getByText(name,{exact:true}).first().click()
    await ready()
 }
 await menu(first.id,'按片段时间建画屏')
 await hit('属性')
 assert.equal(await field('三维时长').isDisabled(),true)
 assert.equal(+await field('素材起点').inputValue(),.4)
 assert.equal(+await field('画屏速度').inputValue(),1.25)
 assert.equal(await field('场景预设').inputValue(),'100')
 await field('场景预设').selectOption('101')
 await edit('三维当前帧',8);await ready()
 assert.equal(+await field('画屏速度').inputValue(),1.25)
 await layout('reel-screen')
 await hit('添加到时间线')
 await scene.waitFor({state:'detached',timeout:24000})
 const s1=await get(),link=clips(s1).find(x=>x.asset!==a.id&&x.asset!==audio.id)
 assert.equal(link.start,4);assert.equal(link.len,32);assert(link.muted)
 assert.deepEqual(clips(s1).find(q=>q.id===first.id),first)
 const saved=await wait(await invoke('duplicate',{name:'画屏搬迁 '+Date.now(),dir:bench,pack:true}))
 await invoke('open',{path:saved.file})
 await w.waitForTimeout(350)
 const before=await get()
 assert(before.id!==s1.id)
 for(const q of before.media)assert(q.path.startsWith(path.dirname(saved.file))&&fs.existsSync(q.path))
 await menu(link.id,'编辑三维合成')
 await hit('属性');await ready()
 assert.equal(await field('画屏素材').inputValue(),a.id)
 assert.equal(+await field('素材起点').inputValue(),.4)
 await edit('画屏弧度',35)
 await hit('应用三维修改')
 await scene.waitFor({state:'detached',timeout:24000})
 const after=await get(),linked=clips(after).find(c=>c.id===link.id)
 assert.equal(after.media.find(t=>t.id===linked.asset).world.world.nodes[0].plate.bend,35)
 const goal={mode:'auto',ids:[a.id,audio.id],selected:[first.id,second.id],prompt:'按选中片段时间建三维画屏，透明背景，镜头推近，复检，不导出',useAI:false,faceCheck:false,captions:false,export:false}
 const delivered=await wait(await invoke('agent',goal))
 console.log('沿用片段时间',delivered.notes)
 const final=await get()
 const plate=final.media.at(-1).world.world
 assert.equal(plate.frames,56)
 assert.equal(plate.nodes.length,2)
 const [u,v]=plate.nodes
 assert.equal(u.last,31);assert.equal(u.plate.speed,1.25);assert.equal(u.plate.start,.4)
 assert.equal(v.first,32);assert.equal(v.last,55)
 assert.equal(v.plate.speed,.75);assert.equal(v.plate.start,.13)
 assert.equal(v.plate.source,audio.id)
 assert.deepEqual(after.sequences.find(t=>t.id===after.active), final.sequences.find(t=>t.id===after.active))
 console.log('片段时间、预设切换、搬迁后重绘、内置接续与旧版完整通过')
}
