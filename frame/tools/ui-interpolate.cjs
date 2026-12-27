const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,assert,size,init,invoke,shot,bench,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1280,720)
 const file=path.join(bench,'光流变速样本.mp4')
 if(!fs.existsSync(file)){
   const ff=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
   require('node:child_process').execFileSync(ff,['-v','error','-n','-i',assets[0],'-t','1.6','-vf','scale=512:288,fps=15','-c:v','libx264','-threads','3','-c:a','aac',file],{windowsHide:true})
 }
 await importFixtures([file,assets[2]],true)
 const p=async()=>(await init()).snapshot.project,clips=async()=>(await p()).sequences[0].tracks[2].clips
 const first=(await clips())[0]
 const enter=async()=>{await w.locator('[data-clip="'+first.id+'"]').click();await w.locator('.prop-tabs').getByText('时间',{exact:true}).click()}
 await enter();await click('曲线变速与倒放');await w.locator('dialog.warp-modal').getByRole('button',{name:'0.5×',exact:true}).click()
 const sel=w.getByLabel('补帧方式')
 await sel.selectOption('flow')
 await w.getByText('保持原声音高',{exact:true}).click()
 await wait(280);await shot('interpolate')
 assert(await w.locator('dialog.warp-modal').evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.offsetHeight<=innerHeight))
 await click('应用到片段')
 const task=async(id)=>{
   for(let i=0;i<420;i++){
    const t=(await invoke('tasks')).find(t=>t.id!==id&&t.kind==='retime')
    if(t&&['done','error'].includes(t.state)){console.log(t.detail,t.logs);assert.equal(t.state,'done');return t.id}
    await wait(100)
   }
   throw Error('timeout')
 }
 const j=await task()
 await w.keyboard.press('Escape');await wait(480)
 const now=await clips()
 assert.equal(now[0].len,first.len*2);assert.equal(now[1].start,now[0].len)
 const target=(await p()).media.find(a=>a.id===now[0].asset)
 assert.equal(target.warp.method,'flow');assert(target.warp.pitch&&target.audio)
 await enter();await click('调整曲线与倒放')
 assert.equal(await sel.inputValue(),'flow')
 await click('恢复原片')
 await task(j);await w.keyboard.press('Escape');await wait(200)
 assert.equal((await clips())[0].asset,first.asset)
 assert.equal((await clips())[0].len,first.len)
 console.log('透传时间戳、光流、时间倍增、原调、恢复原片成功')
}
