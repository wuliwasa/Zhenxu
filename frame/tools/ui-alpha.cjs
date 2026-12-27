
module.exports=async({w,assert,size,init,invoke,shot,assets,importFixtures,click})=>{
 const wait=ms=>w.waitForTimeout(ms)
 await size(1440,865)
 await importFixtures([assets[2]],true)
 const project=async()=>(await init()).snapshot.project
 const edit=async ops=>{const p=await project();await invoke('edit',{id:p.id,revision:p.revision,ops,label:'透明素材测试'});await wait(180)}
 const p=await project(),id=p.sequences[0].tracks[2].clips[0].id
 await edit([{op:'sequence',patch:{w:640,h:360,bg:'#1364ac'}},{op:'set',id,patch:{scale:.5}},{op:'trim',id,end:30}])
 await click('导出')
 await w.getByLabel('导出格式').selectOption('mov')
 await w.locator('.export-more>summary').click()
 await w.getByLabel('编码器',{exact:true}).selectOption('prores4444')
 await shot('prores')
 await click('开始导出')
 let file
 for(let i=0;i<150;i++){
  const t=(await invoke('tasks')).find(x=>x.kind==='export')
  if(t&&['done','error'].includes(t.state)){assert.equal(t.state,'done',t.detail);file=t.result.file;break}
  await wait(180)
 }
 assert(file);await w.keyboard.press('Escape');await wait(150)
 await edit([{op:'delete',id}])
 await importFixtures([file],true)
 const a=(await project()).media.at(-1)
 assert(a.alpha);console.log(a.pixelFormat,a.alpha,a.codec)
 let info
 for(let i=0;i<200;i++){
   info=(await init()).info[a.hash]
   if(info?.error||info?.proxy)break
   await wait(150)
 }
 console.log('proxy',info);assert(info.proxy)
 await w.keyboard.press('Home');await wait(850);await shot('alpha')
 const pixels=await w.evaluate(()=>{const canvas=document.querySelector('.output-canvas'),ctx=canvas.getContext('2d');return [.08,.30,.43,.64,.93].map(i=>[...ctx.getImageData(Math.round(canvas.width*i),Math.round(canvas.height*.37),1,1).data])})
 console.log('alpha',pixels)
 assert(pixels[0][2]>140&&pixels[0][0]<40)
 assert(pixels[2][0]>60||pixels[2][1]>120)
}
