
const fs=require('node:fs'),path=require('node:path')
module.exports=async({app,w,assert,init,invoke,shot,screen,bench,btn,size,click,args})=>{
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
 await size(1500,920)
 await click('三维合成')
 await ready()
 const canvas=scene.getByLabel('三维视窗',{exact:true})
 const snapshot=async()=>Buffer.from((await canvas.evaluate(v=>v.toDataURL('image/png'))).split(',')[1],'base64')
 const pixels=async()=>require('sharp')(await snapshot()).ensureAlpha().raw().toBuffer()
 const coverage=rgba=>{
    let count=0
    for(let i=3;i<rgba.length;i+=4)if(rgba[i]>32)count++
    return +(count*4/rgba.length).toFixed(5)
 }
 await hit('属性')
 await edit('三维时长','0.8')
 await field('三维分辨率').selectOption('540')
 await edit('三维文字','星河')
 await ready()
 await edit('三维当前帧',9)
 await field('添加粒子').selectOption('7')
 await ready()
 await layout('field-letters')
 await hit('属性')
 assert.equal(+await field('粒子总数').inputValue(),9600)
 await size(1070,680)
 await hit('材质')
 await hit('星云')
 await ready()
 await layout('field-colors')
 await size(1500,920)
 await hit('属性')
 await hit('静止时以原尺寸渲染')
 const measured=async f=>{
    await edit('三维当前帧',f);await ready()
    await w.waitForFunction(()=>document.querySelector('.w3-gpu')?.textContent.includes('960 × 540'))
    return pixels()
 }
 const first=await measured(9)
 assert(coverage(first)>.001,'未见粒子')
 const end=await measured(17)
 assert(coverage(end)>.001,'未见标题')
 assert(!end.equals(first))
 const again=await measured(9)
 console.log('往返同帧',first.equals(again),'亮区',coverage(first),coverage(end))
 assert(first.equals(again))
 await edit('随机种子',403)
 await ready();assert(!(await pixels()).equals(first),'新种子未生效')
 if(!args.includes('quick')){
   const sources=[]
   for(let i=0;i<14;i++){
     await field('粒子预设').selectOption(String(i))
     await ready()
     const rgba=await pixels()
     const sum=coverage(rgba)
     const hash=require('node:crypto').createHash('sha1').update(rgba).digest('hex')
     assert(sum>.0004&&sum<.99,'预设 '+i+' 可见比例 '+sum)
     assert(!sources.includes(hash),'预设 '+i+' 画面未变')
     sources.push(hash)
     console.log('切换',i,(await field('形态').inputValue()),sum)
     if([0,1,2,3,5,6,7,8,11,13].includes(i))await shot('field-'+i)
   }
 }
 await field('粒子预设').selectOption('8')
 await edit('粒子总数',5200)
 await edit('随机种子',17)
 await hit('撤销三维修改')
 assert.equal(await field('粒子总数').inputValue(),'5200','撤销种子不影响数量')
 await hit('重做三维修改')
 assert.equal(await field('随机种子').inputValue(),'17')
 await hit('环境')
 await field('每帧采样').selectOption('4')
 await edit('快门角度',165)
 await ready()
 await w.waitForFunction(()=>document.querySelector('.w3-gpu')?.textContent.includes('4 次采样'))
 await layout('field-render')
 const frame=await snapshot()
 await hit('添加到时间线')
 await scene.waitFor({state:'detached',timeout:35000})
 const result=(await init()).tasks.find(t=>t.kind==='world')
 if(result?.state!=='done')console.log('作业',result)
 assert.equal(result?.state,'done')
 const original=(await init()).snapshot.project
 const asset=original.media.find(t=>t.id===result.result.asset)
 const cloud=asset.world.world.nodes[1].field
 assert.equal(cloud.count,5200);assert.equal(cloud.seed,17);assert.equal(cloud.mode,'scatter')
 assert.equal(cloud.source,asset.world.world.nodes[0].id)
 const ff=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
 const decoded=require('node:child_process').execFileSync(ff,['-loglevel','error','-i',asset.path,'-vf','select=eq(n\\,9)','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','-'],{windowsHide:true,maxBuffer:9000000})
 const preview=await require('sharp')(frame).ensureAlpha().raw().toBuffer()
 assert.equal(preview.length,decoded.length)
 let delta=0,max=0
 for(let i=0;i<preview.length;i++){
    const a=Math.abs(preview[i]-decoded[i])
    delta+=a;max=Math.max(a,max)
 }
 console.log('视窗和渲染的 RGBA 差值',delta/preview.length,max)
 assert(delta/preview.length<.6)
 const alpha=coverage(decoded)
 console.log('三维粒子透明交付覆盖率',alpha)
 assert(alpha>.001&&alpha<.82)
 await w.waitForTimeout(500)
 await shot('field-finished')
}
