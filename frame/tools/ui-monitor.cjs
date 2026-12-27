
module.exports=async({w,app,size,shot,init,invoke,importFixtures,assets,assert,btn,click})=>{
 await size(1440,820)
 await importFixtures(assets.slice(0,5),true)
 const get=async()=>w.evaluate(()=>{
  const c=document.querySelector('.output-canvas'),g=c.getContext('2d')
  const frame=document.querySelector('.monitor-time .tc')?.textContent
  const sample=Array.from(g.getImageData(20,40,1,1).data)
  const mid=Array.from(g.getImageData(c.width/2,c.height/2,1,1).data)
  const notice=document.querySelector('.monitor-notice')?.innerText
  return {frame,sample,mid,notice}
 })
 await w.waitForTimeout(1800)
 console.log('display',await get(),'info',(await init()).info)
 await shot('monitor-a')
 await click('播放  空格')
 for(let i=0;i<5;i++){await w.waitForTimeout(600);console.log('at',i,await get())}
 await click('暂停  空格')
 await shot('monitor-b')
 await click('到出点或结尾  End');await w.waitForTimeout(1200)
 console.log('end',await get())
 await shot('monitor-4k')
 const a=await init()
 assert.ok(a.snapshot.project.media.length===5)
 await w.evaluate(async h=>{
 const el=document.createElement('video');el.crossOrigin='anonymous';el.src='zxmedia://asset/'+h+'/source'
 window.testel=el
 },a.snapshot.project.media[0].hash)
 await w.waitForTimeout(550)
 console.log('test',await w.evaluate(()=>[testel.readyState,testel.error?.message,testel.duration]))
}
