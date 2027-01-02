const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,assert,init,invoke,click,btn,size,shot,scope})=>{
 const pause=(t=240)=>w.waitForTimeout(t)
 const current=async()=>(await init()).snapshot.project
 const bounds=async()=>{
   const wrong=await w.locator('dialog').evaluate(d=>[d,...d.querySelectorAll('.form,.facts,.row,.seg,footer,.btn,header')].filter(c=>c.scrollWidth>c.clientWidth+2&&c.clientWidth).map(c=>[c.className,c.clientWidth,c.scrollWidth]))
   assert(!wrong.length,JSON.stringify(wrong))
 }
 await size(1420,820)
 await click('返回首页');await btn('打开示例').waitFor();await click('打开示例')
 await w.locator('.editor').waitFor()
 const p=await current(),s=p.sequences.find(x=>x.id===p.active)
 const front=s.tracks.flatMap(t=>t.clips).find(c=>c.name==='前框')
 assert(front)
 const clip=w.locator('[data-clip="'+front.id+'"]')
 await clip.click()
 const rect=await clip.boundingBox(),bar=await w.locator('.ruler').boundingBox()
 await w.mouse.click(rect.x+rect.width*.52,bar.y+9)
 await invoke('edit',{id:p.id,revision:p.revision,label:'交接复核',ops:[{op:'text',caption:true,start:front.start,len:front.len,text:'每一帧，都有光',font:'思源黑体'}]})
 const rev=(await current()).revision
 await pause(1350)
 const menu=async()=>{
   await w.keyboard.press('Control+e')
   await btn('交给 AE / 剪映').waitFor()
   await click('交给 AE / 剪映')
   await btn('生成剪映草稿').waitFor()
   assert.equal(await invoke('jianying-root'),'')
   assert(await btn('生成剪映草稿').isDisabled())
   await bounds()
   await click('剪映 · 手动导入')
   await btn('导出剪映分镜').waitFor()
 }
 await menu()
 await bounds()
 await shot('handoff121')
 await size(1080,654)
 await bounds()
 await click('After Effects');await bounds()
 await w.getByText('另建原片合成，引用本机原片',{exact:true}).click()
 await bounds();await shot('ae121')
 await click('剪映 · 手动导入')
 await click('导出剪映分镜')
 const wait=async skip=>{
   for(let i=0;i<1000;i++){
     const job=(await invoke('tasks')).find(t=>t.kind==='exchange'&&t.id!==skip)
     if(job&&['error','cancelled','done'].includes(job.state)){
        assert.equal(job.state,'done',job.detail)
        assert(job.result.files.every(f=>fs.existsSync(f)))
        console.log('交接完成',job.detail,job.result.files.length,path.dirname(job.result.file))
        return job
     }
     await pause(235)
   }
   throw Error('交接超时')
 }
 const first=await wait()
 assert(first.result.shots>3)
 assert(first.result.stems>=2)
 assert(first.result.files.every(f=>/\.(wav|mp4|srt)$/.test(f)))
 assert(first.result.files.filter(f=>f.endsWith('.srt')).length===1)
 assert.equal(first.result.files.length,first.result.shots+first.result.stems+1)
 await size(1460,840);await pause();await shot('handoff121-done')
 await w.keyboard.press('Escape');await pause()
 await w.locator('.bar-name').click();await click('交给 AE / 剪映')
 await click('After Effects')
 await click('导出 AE 交接包')
 const second=await wait(first.id)
 const code=fs.readFileSync(second.result.files.find(x=>x.endsWith('.jsx')),'utf8')
 assert(code.includes('var data = ')&&code.includes('"original":[]'))
 assert.equal(second.result.shots,first.result.shots)
 const dir=path.join(scope,'模拟草稿目录')
 fs.mkdirSync(dir,{recursive:true})
 const draftId=await invoke('handoff-export',{id:p.id,revision:rev,target:'draft',folder:dir})
 for(let i=0;i<1000;i++){
   const task=(await invoke('tasks')).find(t=>t.id===draftId)
   if(task&&['error','cancelled','done'].includes(task.state)){
     assert.equal(task.state,'done',task.detail)
     assert.equal(path.dirname(path.dirname(task.result.file)),dir)
     const doc=JSON.parse(fs.readFileSync(task.result.file,'utf8'))
     assert.equal(doc.tracks[0].segments.length,first.result.shots)
     assert.equal(doc.materials.audios.length,first.result.stems)
     assert(doc.materials.texts.some(t=>JSON.parse(t.content).text==='每一帧，都有光'))
     break
   }
   if(i===999)throw Error('草稿导出超时')
   await pause(235)
 }
 assert.equal((await current()).revision,rev)
}
