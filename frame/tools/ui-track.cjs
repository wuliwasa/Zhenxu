
const path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click,bench})=>{
 const wait=ms=>w.waitForTimeout(ms),press=k=>w.keyboard.press(k)
 await size(1510,893)
 await importFixtures([path.join(bench,'跟踪测试.mp4')],true)
 await wait(800);await click('合成')
 const p=async()=>(await init()).snapshot.project
 const base=(await p()).sequences[0].tracks[2].clips[0].id
 const choose=async()=>{await w.locator('[data-clip="'+base+'"]').click();await w.locator('.prop-tabs').getByText('效果').click()}
 const draw=async()=>{
   await click('运动跟踪')
   const area=w.locator('.track-picture')
   await area.locator('img').waitFor()
   const r=await area.boundingBox()
   const m=(x,y)=>w.mouse.move(r.x+r.width*x,r.y+r.height*y)
   await m(58/640,55/360);await w.mouse.down();await m(153/640,130/360);await w.mouse.up()
   await click('开始跟踪')
   await btn('应用跟踪').waitFor({timeout:25000})
   console.log('轨迹',await w.locator('.path-controls').innerText())
   await w.getByLabel('查看跟踪帧').fill('69')
   await wait(400)
   return m
 }
 const m=await draw()
 await m((69*3+106)/640,(69+92)/360);await w.mouse.down();await w.mouse.up()
 await w.getByLabel('跟踪文字').fill('测试目标')
 await shot('tracking')
 await click('应用跟踪');await wait(240)
 const s=(await p()).sequences[0],c=s.tracks[0].clips[0]
 assert.equal(c.text,'测试目标');assert(c.keys.length>1)
 await shot('track-result')
 await press('Home');await choose();await draw()
 await w.getByLabel('应用方式').selectOption('mosaic');await click('应用跟踪');await wait(350)
 assert((await p()).sequences[0].tracks.some(t=>t.clips.some(c=>c.mask.path?.length)))
 await shot('track-mosaic')
 await choose()
 await click('绘制蒙版')
 const area=w.locator('.track-picture')
 await area.locator('img').waitFor();const r=await area.boundingBox()
 for(const [x,y] of [[.04,.18],[.27,.06],[.8,.38],[.89,.76],[.37,.94],[.1,.72]])await w.mouse.click(r.x+r.width*x,r.y+r.height*y)
 await click('闭合轮廓')
 await shot('poly')
 await click('应用蒙版');await wait(500)
 const poly=(await p()).sequences[0].tracks.flatMap(t=>t.clips).find(c=>c.id===base)
 assert.equal(poly.mask.shape,'poly');assert.equal(poly.mask.points.length,6)
 assert(!(await w.locator('.monitor-notice').allTextContents()).join().includes('简化预览'))
 await shot('poly-result')
 await click('暂停时渲染参考帧')
 await w.locator('.proof-still img').waitFor();await wait(180)
 await shot('poly-render')
 const job=await invoke('export',{format:'mp4',height:540,quality:'high',codec:'auto',qc:true,subs:true})
 for(let i=0;i<250;i++){
   const t=(await invoke('tasks')).find(t=>t.id===job)
   if(t&&['done','error'].includes(t.state)){console.log('合成',t.detail);assert.equal(t.result.report.frames,120);return}
   await wait(400)
 }
 throw Error('render timeout')
}
