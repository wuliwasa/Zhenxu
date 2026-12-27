const fs=require('node:fs'),path=require('node:path')
module.exports=async({w,assert,init,invoke,size,bench,args,shot})=>{
 await size(1590,942)
 const p=(await init()).snapshot.project,s=p.sequences[0]
 const track=s.tracks.find(t=>t.type==='text')
 const ops=[]
 for(let i=0;i<5;i++){
    if(i>0)ops.push({op:'newTrack',type:'text',name:'密集文字 '+(i+1)})
    for(let j=0;j<110;j++)ops.push({op:'text',caption:true,start:j*45,len:37,text:'镜头 '+i+'-'+j})
 }
 await invoke('edit',{id:p.id,revision:p.revision,label:'压力测试',ops})
 await w.waitForTimeout(760)
 await w.locator('.clip.caption').first().waitFor()
 const run=async()=>w.evaluate(async()=>{
  const clips=[...document.querySelectorAll('.clip.caption')]
  const fire=(t,k,x,y)=>t.dispatchEvent(new PointerEvent(k,{view:window,bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:17,button:0,buttons:k==='pointerup'?0:1}))
  const tick=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())))
  const draw=async(cb,n)=>{
   const values=[],elapsed=[]
   let last=await tick()
   for(let i=0;i<n+4;i++){
     const t=performance.now()
     cb(i)
     await Promise.resolve()
     const dt=performance.now()-t
     const now=await tick()
     if(i>=4){values.push(now-last);elapsed.push(dt)}
     last=now
   }
   const round=x=>Math.round(x*10)/10
   const stats=v=>{v.sort((a,b)=>a-b);return {p50:round(v[Math.floor(v.length*.5)]),p95:round(v[Math.floor(v.length*.95)]),long:v.filter(x=>x>50).length,avg:round(v.reduce((a,x)=>a+x,0)/v.length)}}
   return {frame:stats(values),ui:stats(elapsed)}
  }
  const click=await draw(i=>{const c=clips[6+i],r=c.getBoundingClientRect();fire(c,'pointerdown',r.x+3,r.y+11);fire(window,'pointerup',r.x+3,r.y+11)},40)
  const main=clips[9],box=main.getBoundingClientRect(),x=box.x+3,y=box.y+11
  fire(main,'pointerdown',x,y)
  const drag=await draw(i=>{for(let j=0;j<5;j++)fire(window,'pointermove',x+9+i*3+j,y+2)},80)
  const ghost=!!document.querySelector('.move-box')
  fire(window,'pointercancel',x+248,y+2)
  await tick()
  const ruler=document.querySelector('.ruler'),b=ruler.getBoundingClientRect()
  fire(ruler,'pointerdown',b.x+2,b.y+9)
  const scrub=await draw(i=>{for(let j=0;j<4;j++)fire(window,'pointermove',b.x+10+i*4+j,b.y+9)},45)
  fire(window,'pointerup',b.x+205,b.y+9)
  return {clips:clips.length,click,drag,scrub,ghost,scroll:document.querySelector('.timeline-scroll').scrollLeft}
 })
 const stats=await run()
 console.log('交互测试',JSON.stringify(stats))
 assert.equal(stats.clips,550)
 assert(stats.ghost)
 const after=await init()
 assert.equal(after.snapshot.project.revision,p.revision+1)
 fs.writeFileSync(path.join(bench,'交互测量-'+(args[1]||'sample')+'.json'),JSON.stringify(stats,null,2))
 await shot('interactive-'+(args[1]||'sample'))
}
