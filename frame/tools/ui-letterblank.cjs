
const cp=require('node:child_process'),path=require('node:path'),fs=require('node:fs')
module.exports=async({w,assets,scope,bundle,bench,size,init,invoke,shot,importFixtures,click,assert})=>{
 await size(1450,880)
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
 const raw='在片头加标题“归途”，持续 3 秒，标题动效用鎏金扫光，逐字从中间出现，首尾错开 12 帧，单字时长 18 帧，只交工程。'
 await w.getByLabel('剪辑要求',{exact:true}).fill(raw)
 if(!await w.locator('.assistant label.switch').filter({hasText:'使用本地视觉模型'}).count())await click('模型与任务选项')
 for(const name of ['检查人物构图与挡脸字幕','使用本地视觉模型','导出成片']){
   const line=w.locator('.assistant label.switch').filter({hasText:name}).first()
   if(await line.count()&&await line.locator('input').isChecked())await line.locator('span').click()
 }
 await w.waitForTimeout(380)
 await click('核对剪辑要求')
 await w.waitForTimeout(420)
 await shot('letterblank-plan')
 await w.getByLabel('剪辑要求',{exact:true}).press('Control+Enter')
 const first=await task()
 assert.equal(first.result.files.length,0)
 const p=await get()
 const t=seq(p).tracks.flatMap(t=>t.clips).find(c=>c.type==='text')
 assert.equal(t.text,'归途')
 assert.equal(t.start,0)
 assert.equal(t.len,90)
 assert.equal(t.kinetic.paint,'shine')
 assert.equal(t.kinetic.stack[0].delay,12)
 assert.equal(t.kinetic.stack[0].length,18)
 await w.waitForTimeout(340)
 await shot('letterblank-result')
 const snap=await w.evaluate(()=>document.body.innerText)
 assert(snap.includes('00:00:01:24')||snap.includes('00:00:01:25'),'应停在片名可见帧 · '+snap.slice(0,420))
 console.log('空工程用一句话创建独立可编辑标题通过')
}
