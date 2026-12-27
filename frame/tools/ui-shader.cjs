
const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,app,assert,size,init,invoke,click,shot,assets,importFixtures,screen})=>{
 await size(1610,935)
 await importFixtures(assets.slice(0,3),true)
 await w.waitForTimeout(550)
 const project=async()=>(await init()).snapshot.project
 let p=await project()
 const t=p.sequences[0].tracks[2],id=t.clips[0].id
 const edit=async ops=>{await invoke('edit',{id:p.id,revision:p.revision,ops,label:'颜色与合成'});p=await project();await w.waitForTimeout(200)}
 const pixels=async name=>{
  const bytes=await w.evaluate(()=>document.querySelector('.output-canvas').toDataURL().split(',')[1])
  fs.writeFileSync(path.join(screen,'shader-'+name+'.png'),Buffer.from(bytes,'base64'))
  const reduced=await w.locator('.monitor-notice').allTextContents()
  if(reduced.length)console.log('notice',reduced)
  assert.ok(!reduced.join('').includes('简化预览'))
  const sample=await w.evaluate(()=>{const canvas=document.querySelector('.output-canvas'),ctx=canvas.getContext('2d');return Array.from({length:7},(_,i)=>[...ctx.getImageData(Math.round(canvas.width*(i+.5)/7),Math.round(canvas.height*.25),1,1).data])})
  console.log(name,sample)
  return sample
 }
 const plain=await pixels('plain')
 await edit([{op:'set',id,patch:{saturation:0}}])
 const gray=await pixels('mono')
 assert.ok(gray[0].every((v,i)=>i===3||Math.abs(v-gray[0][0])<3))
 await edit([{op:'sequence',patch:{bg:'#4205ee'}},{op:'set',id,patch:{saturation:1,keyer:{enabled:true,color:'#00ff00',similarity:.16,softness:.12}}}])
 const keyed=await pixels('key')
 assert.ok(keyed[1][2]>220&&keyed[1][1]<25)
 await edit([{op:'set',id,patch:{keyer:null,brightness:.94,hue:23,contrast:1.15,effects:[{kind:'glow',amount:.45},{kind:'grain',amount:.3},{kind:'fringe',amount:.12},{kind:'vignette',amount:.33}]}},
 {op:'add',track:p.sequences[0].tracks[1].id,asset:p.media[2].id,start:0,len:350,patch:{scale:.5,opacity:.85,blend:'screen',mask:{shape:'ellipse',x:.5,y:.5,w:.75,h:.75,feather:.4,inverse:false}}}])
 await pixels('combo')
 await w.locator('.main-play').click()
 await w.waitForTimeout(3500)
 console.log('压力播放',await w.locator('.monitor-time .tc').first().textContent())
 await shot('shader')
 await w.locator('.main-play').click()
}
