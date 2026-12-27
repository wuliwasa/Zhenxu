module.exports=async({app,w,shot,size,fixtures,bench,screen,bundle,scope,assets,click,btn,init,invoke,importFixtures,assert,args})=>{
 await size(1550,966)
 await importFixtures(assets.slice(0,2),true)
 await w.waitForTimeout(700)
 const snap=async()=>(await init()).snapshot
 const project=async()=>(await snap()).project
 const sequence=async()=>{const p=await project();return p.sequences.find(x=>x.id===p.active)}
 const first=async()=>(await sequence()).tracks[2].clips[0]
 const fx=async()=>(await first()).optics||[]
 const settle=async()=>w.waitForTimeout(220)
 const change=async(name)=>{await click(name);await settle()}
 const screenCheck=async()=>w.evaluate(()=>{
   const c=document.querySelector('canvas.output-canvas'),s=document.createElement('canvas')
   s.width=400;s.height=226
   const g=s.getContext('2d')
   g.drawImage(c,0,0,s.width,s.height)
   const bits=g.getImageData(0,0,s.width,s.height).data
   let total=0
   for(let i=0;i<bits.length;i+=4)total+=bits[i]+bits[i+1]+bits[i+2]
   return total/bits.length
 })
 await click('合成')
 await w.locator('.grade-top button').filter({hasText:'镜头'}).click()
 await w.waitForTimeout(1600)
 await shot('optic-library')
 const before=await screenCheck()
 await change('添加镜头耀斑')
 assert.equal((await fx())[0].kind,'flare')
 await w.mouse.move(400,30)
 await settle()
 const after=await screenCheck()
 console.log('源 / 耀斑',before,after)
 assert(after-before>.6)
 await change('在画面上移动中心')
 await shot('optic-grab')
 const pad=w.locator('.opt-grab>svg')
 const move=async(x,y)=>{const box=await pad.boundingBox();await w.mouse.click(box.x+box.width*x,box.y+box.height*y);await settle()}
 await move(.68,.4)
 console.log('移动光源',(await fx())[0].v)
 assert(Math.abs((await fx())[0].v[1]-68)<.5)
 await change('结束画面内调整')
 await change('中心 X · 添加关键帧')
 await change('渐入')
 let item=(await fx())[0]
 assert.equal(item.keys[1].length,2)
 await shot('optic-curve')
 const one=w.locator('.opt-entry').first()
 await one.locator('select[aria-label=特效作用区域]').selectOption('-1')
 await settle()
 await change('在画面上调整范围')
 await move(.4,.61)
 item=(await fx())[0]
 assert.equal(item.local,-1)
 assert(Math.abs(item.v.at(-6)-40)<.5)
 await shot('optic-range')
 await change('结束画面内调整')
 await change('绕过镜头耀斑')
 assert((await fx())[0].off)
 await w.keyboard.press('Control+z')
 await settle()
 assert(!(await fx())[0].off)
 await change('添加高光辉光')
 assert.equal((await fx()).length,2)
 await w.locator('.opt-entry').nth(1).getByRole('button',{name:'上移特效'}).click()
 await settle()
 assert.equal((await fx())[0].kind,'bloom')
 await change('我的')
 await w.getByLabel('特效组合名称').fill('晨雾与光')
 await change('保存组合')
 await change('添加晨雾与光')
 assert.equal((await fx()).length,4)
 await size(1280,720)
 await change('组合')
 await w.waitForTimeout(1600)
 await shot('optic-min')
 const overlap=await w.evaluate(()=>[...document.querySelectorAll('.opt-params, .opt-rack, .opt-curve,.opt-head, .grade-top,.opt-gallery,.opt-prop')].filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth]))
 console.log('超宽',overlap)
 assert.deepEqual(overlap,[])
 const id=await invoke('export',{name:'叠加特效',format:'mp4',height:540,codec:'auto',quality:'high',qc:true,subs:true,range:[0,21]})
 for(let j=0;j<250;j++){
    const t=(await init()).tasks.find(x=>x.id===id)
    if(['error','done'].includes(t?.state)){console.log('特效成片',t.detail,t.result?.report?.frames);assert.equal(t.state,'done');assert.equal(t.result.report.frames,21);break}
    if(j===249)throw Error('特效导出超时')
    await w.waitForTimeout(150)
 }
 const saved=JSON.stringify(await fx())
 const file=(await snap()).file
 await click('返回首页')
 await btn('新建工程').waitFor()
 await invoke('open',{path:file})
 await w.locator('.editor').waitFor({state:'attached'})
 assert.equal(JSON.stringify(await fx()),saved)
 console.log('预览、曲线、区域、撤销、重排、保存组合、原片导出和工程恢复通过')
}
