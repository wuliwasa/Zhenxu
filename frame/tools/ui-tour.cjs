/** Optional regression tour. Capture only this process's own test window.
 * No microphone, desktop surface, user credentials or production media. */
const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async ctx=>{
 const {w,app,size,assert,btn,click,shot,bench,init,invoke,args}=ctx
 const root=w.locator('dialog.jr-modal')
 const enter=async()=>{
   await click('看 Agent 怎么剪')
   await btn('回放全过程').waitFor({timeout:22000})
   await root.locator('.jr-monitor canvas:visible').waitFor()
   await w.waitForFunction(()=>document.querySelector('.jr-count')?.textContent==='4 / 4')
 }
 const back=async()=>{
   await click('关闭工程，返回工程选择')
   await btn('看 Agent 怎么剪').waitFor()
   assert.equal((await init()).snapshot,null)
 }
 await size(1440,900)
 await back()
 const marker=require('../assets/reel.json')
 if(args.includes('unpacked')){
    const file=path.resolve(bench,'回放解压核验-'+marker.pick,'拾光手记','拾光手记.zxproj')
    assert(fs.existsSync(file))
    await invoke('open',{path:file})
    await w.locator('.editor').waitFor()
    const p=(await init()).snapshot.project
    assert.equal(p.sequences.length,3)
    assert(p.media.every(a=>!a.changed&&!a.offline&&a.packedSHA))
    const list=await invoke('process-list')
    assert.equal(list.stills,19);assert.equal(list.items.length,6)
    let n=0
    for(const row of list.items)for(let i=0;i<row.count;i++){
      const v=await invoke('process-stage',{id:row.id,index:i})
      assert(v.scene&&v.thumb,v.offline)
      n++
    }
    assert.equal(n,19)
    console.log('工程 ZIP 解压后逐节点打开通过',n)
    await back()
 }
 await enter()
 await pause(840)
 await shot('tour-cut')
 const dir=path.join(bench,'窗口实录-'+Date.now())
 fs.mkdirSync(dir)
 const rate=20
 let alive=true,frames=[],last=0
 const record=async()=>{
   const t=performance.now()
   while(alive){
     const buf=await app.evaluate(async({BrowserWindow})=>{
        const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getTitle().includes('帧序'))||BrowserWindow.getAllWindows()[0]
        return (await win.webContents.capturePage(undefined,{stayHidden:true})).toJPEG(95).toString('base64')
     })
     const now=performance.now(),key='v'+String(frames.length).padStart(5,'0')+'.jpg'
     last=now-t
     await fs.promises.writeFile(path.join(dir,key),Buffer.from(buf,'base64'))
     frames.push({key,ms:last})
     await pause(Math.max(0,1000/rate-(performance.now()-now)-25))
   }
 }
 const run=record()
 try{
   await pause(1450)
   await click('执行记录')
   await root.locator('.jr-run').last().click()
   await pause(850)
   await root.locator('.jr-evidence').first().click()
   const evidence=w.getByRole('dialog',{name:'外部 Agent 实际获取的画面'})
   await evidence.waitFor()
   await pause(1700)
   await w.keyboard.press('Escape')
   await evidence.waitFor({state:'hidden'})
   await click('本步修改')
   await root.locator('select').selectOption('1')
   await click('回放全过程')
   await btn('暂停回放').waitFor()
   await w.waitForFunction(()=>document.querySelector('.jr-count')?.textContent==='1 / 5',undefined,{timeout:18000})
   await pause(1400)
   await click('暂停回放')
   await root.locator('.jr-run').filter({hasText:'收紧两个'}).filter({hasText:'已完成'}).click()
   await root.locator('.jr-step').nth(1).click()
   await w.waitForFunction(()=>document.querySelector('.jr-count')?.textContent==='1 / 4')
   await pause(1050)
   await click('前后对照')
   await root.locator('.jr-comparison img').first().waitFor({timeout:18000})
   const bar=root.getByRole('slider',{name:'画面对照分界'}),r=await bar.boundingBox()
   assert(r?.width)
   const track=async(target,steps)=>w.mouse.move(r.x+r.width*target,r.y+r.height*.5,{steps})
   await track(.5,1)
   await w.mouse.down()
   for(const target of [.8,.17,.5]){await track(target,36);await pause(200)}
   await w.mouse.up()
   await pause(350)
   await root.locator('.jr-comparison button').click()
   await root.locator('.jr-step').nth(2).click()
   await pause(1000)
   await root.locator('.jr-step').nth(3).click()
   await pause(1400)
   await root.locator('.jr-step').nth(4).click()
   await pause(820)
   await click('执行记录')
   await root.locator('.jr-run').filter({hasText:'导出和复核成片'}).click()
   await root.locator('.jr-evidence').last().click()
   await evidence.waitFor()
   await pause(1480)
   await w.keyboard.press('Escape')
   await evidence.waitFor({state:'hidden'})
   await click('本步修改')
   await root.locator('.jr-run').filter({hasText:'收紧两个'}).filter({hasText:'已完成'}).click()
   await root.locator('.jr-step').nth(2).click()
   await w.waitForFunction(()=>document.querySelector('.jr-count')?.textContent==='2 / 4')
   await pause(980)
   await click('恢复为新时间线')
   await pause(1250)
   await click('确认恢复')
   await root.waitFor({state:'hidden'})
   const snap=(await init()).snapshot
   assert.equal(snap.project.sequences.length,4)
   await pause(1250)
   await w.keyboard.press('Space')
   await pause(1800)
   await w.keyboard.press('Space')
   await pause(520)
   await btn('关闭工程，返回工程选择').hover()
   await pause(550)
   await back()
   await w.mouse.move(122,420)
   await pause(1700)
   await shot('tour-home')
 }finally{alive=false;await run}
 assert(frames.length>150)
 const track=['ffconcat version 1.0']
 for(let i=0;i<frames.length;i++){
    const item=frames[i],duration=((frames[i+1]?.ms??last+130)-item.ms)/1000
    track.push('file '+item.key,'option framerate 1000','duration '+duration.toFixed(5))
 }
 track.push('file '+frames.at(-1).key,'option framerate 1000')
 fs.writeFileSync(path.join(dir,'cuts.txt'),track.join('\n')+'\n')
 const bin=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
 cp.execFileSync(bin,['-hide_banner','-loglevel','error','-f','concat','-safe','0','-i','cuts.txt','-vf','fps=24,format=yuv420p','-c:v','libx264','-preset','veryfast','-threads','6','-crf','16','-movflags','+faststart','-an','帧序-回放与恢复.mp4'],{windowsHide:true,stdio:'inherit',cwd:dir})
 console.log(dir,frames.length,Math.round(last),'ms')
}
