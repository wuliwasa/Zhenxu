const path=require('node:path'),fs=require('node:fs'),cp=require('node:child_process')
module.exports=async({w,size,invoke,shot,bench,btn,click,init,importFixtures,assert,args})=>{
 const {clip,poses}=await require('./motion-chart.cjs')(bench)
 await size(1480,884)
 await importFixtures([clip],true)
 const source=(await init()).snapshot.project,seq=source.sequences[0],original=seq.tracks.flatMap(t=>t.clips)[0]
 const id=original.id
 assert.equal(original.len,poses.length)
 const enter=async()=>{
    await w.locator('[data-clip="'+id+'"]').first().click({button:'right'})
    await w.getByText('平面相机跟踪',{exact:true}).last().click()
    await w.locator('.reg-box .pin-pic').waitFor()
 }
 const layout=async(name)=>{
    await w.waitForTimeout(340)
    await shot(name)
    const bad=await w.evaluate(()=>[...document.querySelectorAll('dialog,dialog .modal-body,dialog footer,.pin-side,.reg-read,.pin-play .row,.reg-val,.reg-val label,.reg-analysis,.reg-box button.btn,.w3-nav,.w3-tools,.w3-heading')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.className,n.scrollWidth-n.clientWidth]))
    console.log('布局',name,bad);assert.equal(bad.length,0)
 }
 const edit=async(name,v)=>{
    const el=w.getByLabel(name,{exact:true}).last()
    await el.fill(String(v));await el.blur()
 }
 await enter()
 await w.getByLabel('定位相机帧').focus()
 await w.keyboard.press('Home')
 for(let i=0;i<8;i++)await edit(['左上','右上','右下','左下'][i>>1]+(i%2?' Y':' X'),(100*poses[0].q[i]).toFixed(3))
 await w.getByText(/试用估算焦距/).waitFor()
 console.log('单帧估算',await w.getByText(/试用估算焦距/).textContent())
 await layout('camera-start')
 await click('查找矩形')
 await w.getByRole('button',{name:/采用首选矩形/}).click({timeout:15000})
 await w.getByText('矩形已标记，可微调后双向跟踪。').waitFor()
 assert(Math.abs(+await w.getByLabel('左上 X',{exact:true}).inputValue()-100*poses[0].q[0])<.5)
 await click('撤销标记')
 await click('双向跟踪')
 await btn('载入跟踪标记').waitFor({timeout:30000})
 await click('载入跟踪标记')
 await w.getByText('已载入，允许逐帧修正。').waitFor()
 await w.waitForTimeout(400)
 await w.getByLabel('定位相机帧').focus();await w.keyboard.press('End')
 await w.getByLabel('跟随物体').selectOption('plane')
 await layout('camera-solved')
 const errors=await w.locator('.reg-analysis').allTextContents()
 console.log('跟踪结果',errors)
 await size(1060,680)
 await layout('camera-compact')
 await size(1490,880)
 const pass=async()=>{
   const q=w.getByText('已查看误差，仍使用此机位',{exact:true})
   if(await q.isVisible())await q.click()
   await click('进入三维合成')
   await w.locator('.w3-gpu').waitFor({timeout:16000})
   await w.waitForTimeout(350)
 }
 await pass()
 await edit('三维当前帧',25)
 await layout('camera-world')
 await click('返回标记')
 await w.locator('.reg-box .pin-grid').waitFor()
 assert.equal(await w.getByLabel('定位相机帧').inputValue(),'25')
 await w.waitForTimeout(400)
 await pass()
 assert.equal(await w.getByLabel('视窗底图').inputValue(),'monitor')
 await click('添加到时间线')
 await w.locator('dialog.world-dialog').waitFor({state:'hidden',timeout:60000})
 const proj=(await init()).snapshot.project
 const asset=proj.media.find(a=>a.world),cam=asset?.world?.world?.camera
 assert(cam?.length>1&&cam.length<=512)
 assert.equal(asset.world.world.frames,poses.length)
 assert(asset.alpha)
 assert.deepEqual(proj.sequences[0].tracks.flatMap(t=>t.clips).find(c=>c.id===id),original)
 console.log('相机',cam.length,cam[0],cam.at(-1))
 const ff=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe'),W=960,H=540
 const masks=cp.execFileSync(ff,['-v','error','-i',asset.path,'-vf','alphaextract,scale=960:540:flags=area','-pix_fmt','gray','-f','rawvideo','-'],{windowsHide:true,maxBuffer:W*H*poses.length+4096})
 assert.equal(masks.length,W*H*poses.length)
 const errorsPx=[],scores=[]
 for(const {q,f} of poses){
   const pairs=[0,2,4,6].map(i=>[q[i]*W,q[i+1]*H])
   const bounds=[...pairs,...pairs]
   const lines=pairs.map(([x,y],i)=>{
      const [u,v]=bounds[i+1]
      return [y-v,u-x,x*v-y*u]
   })
   let agree=0,union=0
   const predicted=[W,H,0,0]
   for(let j=0;j<H;j++){
     for(let i=0;i<W;i++){
       const active=masks[f*W*H+j*W+i]>127
       if(active){
          if(i<predicted[0])predicted[0]=i
          if(j<predicted[1])predicted[1]=j
          if(i+1>predicted[2])predicted[2]=i+1
          if(j+1>predicted[3])predicted[3]=j+1
       }
       let ref=true
       for(const [a,b,c] of lines)if(a*(i+.5)+b*(j+.5)+c<0){ref=false;break}
       if(active||ref)union++
       if(active&&ref)agree++
     }
   }
   const X=pairs.map(pair=>pair[0]),Y=pairs.map(pair=>pair[1])
   const target=[Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]
   const err=Math.max(...target.map((v,i)=>Math.abs(v-predicted[i])))
   errorsPx.push(err);scores.push(agree/union)
 }
 const mean=a=>a.reduce((s,v)=>s+v,0)/a.length
 console.log('75 帧透明输出对比 960×540 标定片，最大边界误差',Math.max(...errorsPx),'平均边界误差',mean(errorsPx),'最小交并比',Math.min(...scores),'平均交并比',mean(scores))
 assert(Math.min(...scores)>.9&&mean(scores)>.97)
 const snap=await init()
 await invoke('close');await invoke('open',{path:snap.snapshot.file})
 assert.deepEqual((await init()).snapshot.project.media.find(a=>a.world).world.world.camera,cam)
 await shot('camera-finished')
 console.log('透明叠层、完整取帧、原轨保留、返回修正与重开机位通过')
}
