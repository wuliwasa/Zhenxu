'use strict'
// Reproduce documentation screenshots using the bundled public demo and isolated QA profile.
module.exports=async({w,shot,size,click,btn,init,assert})=>{
 await size(1740,1080)
 await click('返回首页')
 await btn('打开示例').waitFor()
 await click('打开示例')
 await w.locator('.editor').waitFor()
 const p=(await init()).snapshot.project
 assert.equal(p.media.length,16)
 const seq=p.sequences.find(s=>s.id===p.active)
 const row=seq.tracks.find(t=>t.clips.some(c=>c.name==='前框'))
 const ruler=await w.locator('.ruler').boundingBox()
 const px=Number(await w.locator('.lane-grid').getAttribute('data-px'))
 await w.waitForTimeout(3400)
 for(const index of [0,1,2,4,5]){
  const c=row.clips[index]
  await w.locator('[data-clip="'+c.id+'"]').first().click()
  await w.mouse.click(ruler.x+10+(c.start+Math.round(c.len*.62))*px,ruler.y+10)
  await w.mouse.move(3,3)
  await w.waitForTimeout(1100)
  await shot('showcase-'+index)
 }
}
