// Simultaneous 4K feeds. Each has a unique frame stamp so an old frame,
// a missing layer, or a swapped tile can be detected in the final canvas.
const fs=require('node:fs'),path=require('node:path'),exec=require('node:child_process').execFileSync
const stamp=i=>37+i*82
function material(bench){
 const root=path.resolve(__dirname,'../../deps/media')
 const ff=path.join(root,fs.readdirSync(root)[0],'bin','ffmpeg.exe')
 const words=path.join(bench,'recognition-test.wav')
 const make=args=>exec(ff,['-v','error','-y','-nostdin',...args],{windowsHide:true,maxBuffer:20e6})
 return Array.from({length:9},(_,i)=>{
  const out=path.join(bench,'9路4K-'+(i+1)+'.mp4')
  if(fs.existsSync(out))return out
  const box=Array.from({length:10},(_,b)=>"drawbox=color=white:x=iw*"+b+"/10:y=0:w=iw/10:h=ih*.2:t=fill:enable='eq(mod(floor((n+"+stamp(i)+")/"+(1<<b)+"),2),1)'").join(',')
  const first=['-f','lavfi','-i','testsrc2=size=3840x2160:rate=30:duration=8',...(i===0?['-i',words]:[]),'-vf','hue=h='+i*37+',drawbox=c=black:y=0:x=0:w=iw:h=ih*.2:t=fill,'+box,'-frames:v','240','-g','45','-bf','3','-pix_fmt','yuv420p','-c:a','aac','-ar','48000']
  try{make([...first,'-c:v','h264_nvenc','-preset','p3','-cq','24','-b:v','0',out])}
  catch{make([...first,'-c:v','libx264','-preset','veryfast','-threads','6',out])}
  return out
 })
}
function longInputs(bench){
 const root=path.resolve(__dirname,'../../deps/media')
 const ff=path.join(root,fs.readdirSync(root)[0],'bin','ffmpeg.exe')
 return material(bench).map((file,i)=>{
   const out=path.join(bench,(i===0?'恒速32秒4K-':'连续32秒4K-')+(i+1)+'.mp4')
   if(fs.existsSync(out))return out
   // Repeat the frame-indexed bitstream losslessly. Only the first tile
   // carries the same local speech channel as the short test.
   const plain=path.join(bench,'九路首轨-无声.mp4')
   if(i===0)exec(ff,['-v','error','-y','-nostdin','-i',file,'-map','0:V:0','-c','copy',plain],{windowsHide:true})
   exec(ff,['-v','error','-y','-nostdin','-stream_loop','3','-i',i===0?plain:file,...(i===0?['-i',file,'-map','0:V:0','-map','1:a:0']:['-map','0:V:0']),'-c','copy','-movflags','+faststart',out],{windowsHide:true})
   const stream=JSON.parse(exec(path.join(path.dirname(ff),'ffprobe.exe'),['-v','error','-select_streams','v:0','-show_entries','stream=duration,avg_frame_rate,nb_frames','-of','json',out],{windowsHide:true})).streams[0]
   if(+stream.duration!==32||+stream.nb_frames!==960||stream.avg_frame_rate!=='30/1')throw Error('恒速 30 帧标记片校验失败')
   return out
 })
}
if(require.main===module)console.log((process.argv.includes('long')?longInputs:material)(path.resolve('../bench')))
module.exports=async({w,assert,size,init,invoke,shot,importFixtures,bench,args})=>{
 await size(1520,936)
 const long=args.includes('long'),target=long?899:202
 const files=long?longInputs(bench):material(bench)
 w.on('console',m=>{if(m.type()==='info')console.log('信息',m.text().slice(0,610))})
 const cached=args.includes('cached'),orig=args.includes('source'),smart=args.includes('smart'),quality=orig?0:smart?-1:1080
 const timing=args.includes('timing'),software=Number(args.find(x=>/^split\d+$/.test(x))?.slice(5))||0
 await w.evaluate(({limit,softProxy,fail,probe,cpus})=>{
    const original=VideoDecoder.prototype.configure,seen=new WeakSet()
    window.decodeSlots={}
    const send=Worker.prototype.postMessage
    Worker.prototype.postMessage=function(x,...args){
       if(x?.port&&typeof x?.soft==='boolean'){
          if(x.single&&cpus>=0)x={...x,soft:shots++%9<cpus}
          if(probe){
             const a=performance.now(),pipe=new MessageChannel(),remote=x.port
             const row={t:+x.start.toFixed(3),soft:x.soft,one:x.single}
             ;(window.gateTrace??=[]).push(row)
             remote.onmessage=({data})=>{
                 pipe.port1.postMessage(data)
                 if(!data){remote.close();pipe.port1.close()}
             }
             pipe.port1.onmessage=({data})=>{
                 if(data.frame){
                   if(row.first==null)row.first=Math.round(performance.now()-a)
                   remote.postMessage(data,[data.frame])
                 }else{
                   if(data.error)row.error=data.error
                   remote.postMessage(data)
                   remote.close();pipe.port1.close()
                 }
             }
             args=[[pipe.port2]]
             x={...x,port:pipe.port2}
          }
          if(n++<limit)x={...x,soft:true}
          if(fail&&x.soft&&!window.decodeSlots.simulated){
             window.decodeSlots.simulated=1
             throw Error('测试任务模拟一次解码线程不可用')
          }
          const k=x.soft?'CPU':'worker'
          window.decodeSlots[k]=(window.decodeSlots[k]||0)+1
       }
       return send.call(this,x,...args)
    }
    let n=0,shots=0
    VideoDecoder.prototype.configure=function(cfg){
      if(cfg.codedWidth===1280&&softProxy)cfg={...cfg,hardwareAcceleration:'prefer-software'}
      if(cfg.codedWidth===3840&&!seen.has(this)){seen.add(this);if(n++<limit)cfg={...cfg,hardwareAcceleration:'prefer-software'}}
      if(cfg.codedWidth===3840){const k=cfg.hardwareAcceleration||'auto';window.decodeSlots[k]=(window.decodeSlots[k]||0)+1}
      return original.call(this,cfg)
    }
 },{limit:software,cpus:Number(args.find(x=>/^cpus\d+$/.test(x))?.slice(4)??-1),probe:args.includes('gate'),softProxy:args.includes('cpuProxy'),fail:args.includes('failure')})
 const variant=orig?'source':cached?'cached':smart?'smart':'proxy',frames=long?930:210
 await w.locator('.quality select').selectOption(String(quality))
 const boot=performance.now()
 await importFixtures(files)
 const get=async()=>(await init()).snapshot.project
 const p=await get()
 const a=files.map(name=>p.media.find(x=>x.name===path.basename(name)||x.path===name))
 assert.equal(new Set(a.map(x=>x.hash)).size,9)
 assert(a.every(x=>x.w===3840&&x.h===2160&&x.codec==='h264'))
 let proxies=0
 for(let i=0;i<1400;i++){
  const info=(await init()).info
  proxies=a.filter(x=>info[x.hash]?.proxy).length
  if(proxies===9)break
  await w.waitForTimeout(120)
 }
 console.log('ready proxy files',proxies,'import & proxy elapsed ms',Math.round(performance.now()-boot))
 assert.equal(proxies,9)
 const ops=[{op:'sequence',patch:{w:1920,h:1080}},...a.flatMap((x,i)=>[
   {op:'newTrack',type:'video',name:'独立机位 '+(i+1)},
   {op:'add',asset:x.id,start:0,len:frames,track:'$last',patch:{scale:1/3,x:(i%3+.5)/3,y:(Math.floor(i/3)+.5)/3}}
 ])]
 await invoke('edit',{id:p.id,revision:p.revision,label:'9 路同时叠加',ops})
 const project=await get(),s=project.sequences.find(x=>x.id===project.active)
 assert.equal(s.fps,30)
 assert.equal(s.tracks.filter(t=>t.type==='video'&&t.clips.length).length,9)
 if(cached){
   const start=performance.now()
   const id=await invoke('cache-pictures',{lo:0,hi:frames,project:project.id,revision:project.revision,sequence:project.active,quality:1080})
   let check
   for(let k=0;k<1700;k++){
     check=(await invoke('tasks')).find(t=>t.id===id)
     if(['error','cancelled','done'].includes(check?.state))break
     await w.waitForTimeout(120)
   }
   console.log('cache',check.detail,'elapsed ms',Math.round(performance.now()-start))
   assert.equal(check.state,'done')
   await w.locator('.cached-bar').first().waitFor()
 }
 await w.waitForTimeout(1800)
 await shot('multilayer-'+variant)
 const gpu=[],monitor=args.includes('load')?require('node:child_process').spawn(path.join(process.env.WINDIR,'System32','nvidia-smi.exe'),['--query-gpu=utilization.gpu,utilization.decoder,utilization.memory,memory.used,clocks.current.graphics,clocks.current.video,power.draw,temperature.gpu','--format=csv,noheader,nounits','-lms','500'],{windowsHide:true}):null
 monitor?.stdout.on('data',v=>gpu.push(String(v)))
 monitor?.on('error',()=>{})
 const data=await w.evaluate(async({ids,timing,target,frames,smart,orig,seek})=>{
    const canvas=document.querySelector('.output-canvas'),tc=document.querySelector('.monitor-time .tc'),play=document.querySelector('.main-play')
    const ctx=canvas.getContext('2d'),sm=document.createElement('canvas')
    sm.width=30;sm.height=3
    const cg=sm.getContext('2d',{willReadFrequently:true})
    cg.imageSmoothingEnabled=false
    // Read all 90 bits from three narrow scan lines on a single GPU sync.
    const sample=()=>{
      for(let k=0;k<3;k++)cg.drawImage(canvas,0,Math.round((k+.09)*canvas.height/3),canvas.width,1,0,k,30,1)
      const rgb=cg.getImageData(0,0,30,3).data
      return ids.map((id,i)=>{
        let num=0
        for(let b=0;b<10;b++)if(rgb[4*(10*i+b)]>120)num+=1<<b
        return num-id
      })
    }
    const sources={},draw=ctx.drawImage,fill=ctx.fillRect
    let drawnUs=0,wall=0,opened=0,ends=0,layout=[],formats=[],paint=0,submitted=0
    let stamps=[],pauseFeeds=[]
    let paused=false
    ctx.fillRect=function(...a){
      if(a[0]===0&&a[1]===0&&a[2]===canvas.width&&a[3]===canvas.height){stamps=[];pauseFeeds=[];drawnUs=0;opened=performance.now();ends=opened;layout=[];formats=[];paint++}
      return fill.apply(this,a)
    }
    ctx.drawImage=function(...a){
      const x=a[0],id=x.constructor.name+'-'+(x.displayWidth||x.videoWidth||x.width)+'x'+(x.displayHeight||x.videoHeight||x.height)
      if(paused)pauseFeeds.push(id)
      else sources[id]=(sources[id]||0)+1
      if(x.timestamp!=null){
        const m=ctx.getTransform(),i=Math.floor(m.f/canvas.height*3)*3+Math.floor(m.e/canvas.width*3)
        const f=Math.round(x.timestamp/1e6*30)
        stamps.push(f);layout[i]=f;formats[i]=x.format
      }
      const start=performance.now()
      const out=draw.apply(this,a)
      ends=performance.now();drawnUs+=ends-start;wall=ends-opened
      return out
    }
    const stats=[],t0=performance.now()
    let last=-1
    play.click()
    await new Promise(resolve=>{
      const tick=(tm)=>{
        const k=tc.textContent.split(':').map(Number)
        const frame=(k[1]*60+k[2])*30+k[3]
        if(frame!==last){
          const t=performance.now(),values=timing&&frame?ids.map((_,i)=>stamps[i]??-ids[i]):sample()
          stats.push({f:frame,t:Math.round(tm-t0),cost:Math.round((performance.now()-t)*1000),values,layout,formats,draws:paint-submitted,elapsed:Math.round((t-tm)*1000),gpuWait:Math.round((t-ends)*1000),drawUs:Math.round(drawnUs*1000),wallUs:Math.round(wall*1000),cache:canvas.dataset.cached==='1'})
          submitted=paint
          last=frame
        }
        if(frame<target&&tm-t0<target/30*1000+2800)requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
    paused=true
    if(last<frames-1)play.click()
    const stop=performance.now(),at=tc.textContent.split(':').map(Number),wanted=30*at[2]+at[3]
    let pausedSamples
    do{
      await new Promise(r=>setTimeout(r,40))
      pausedSamples=sample()
    }while((!pausedSamples.every(x=>x===wanted%240)||(orig||smart)&&pauseFeeds.filter(x=>x.includes('3840x2160')).length<9)&&performance.now()-stop<4500)
    const pause={wanted,pausedSamples,originalFeeds:pauseFeeds.filter(x=>x.includes('3840x2160')).length,waitMs:Math.round(performance.now()-stop)}
    const cold=[]
    if(seek){
       const bar=document.querySelector('.seek-mini'),rect=bar.getBoundingClientRect()
       const jump=fraction=>{
         const coords={clientX:rect.x+rect.width*fraction,clientY:rect.top+3,button:0,bubbles:true,pointerId:4}
         bar.dispatchEvent(new PointerEvent('pointerdown',coords))
         window.dispatchEvent(new PointerEvent('pointerup',coords))
       }
       const display=()=>{const n=tc.textContent.split(':').map(Number);return n[2]*30+n[3]}
       const wait=ms=>new Promise(r=>setTimeout(r,ms))
       for(const group of [[.01],[.77],[.34],[.16,.94,.54,.1,.76,.26,.02],[.98,.16,.29,.72,.55],[.033],[.365],[.888]]){
         for(const z of group.slice(0,-1)){jump(z);await wait(22)}
         const t=performance.now()
         jump(group.at(-1))
         await wait(5)
         const expected=display()
         let firstRight
         while(performance.now()-t<8000){
           const right=layout.filter(x=>x===expected).length===9
           if(right&&firstRight==null)firstRight=Math.round(performance.now()-t)
           if(right&&pauseFeeds.filter(x=>x.includes('3840x2160')).length===9)break
           await wait(12)
         }
         const elapsed=Math.round(performance.now()-t)
         const samples=sample()
         await wait(group.length>1?380:48)
         const late=sample()
         const feeds=pauseFeeds.filter(x=>x.includes('3840x2160')).length
         cold.push({expected,firstRight,elapsed,feeds,actual:layout,changes:group.length,samples,late})
       }
    }
    ctx.drawImage=draw;ctx.fillRect=fill
    return {cold,stats,sources,pause,slots:window.decodeSlots,width:canvas.width,height:canvas.height}
 },{seek:args.includes('seek'),timing,target,frames,smart,orig,ids:files.map((_,i)=>stamp(i))}).finally(()=>monitor?.kill())
 if(args.includes('gate'))console.log('gateTrace',JSON.stringify(await w.evaluate(()=>window.gateTrace)))
 const {stats,sources,width,height}=data
 const p95=arr=>arr.sort((a,b)=>a-b)[Math.floor(arr.length*.95)]
 const expected=x=>timing?x.f:x.f%240
 const errors=stats.filter(x=>x.values.some(q=>q!==expected(x)))
 const skipped=stats.at(-1).f+1-stats.length
 const wrong=errors.reduce((sum,x)=>sum+x.values.filter(q=>q!==expected(x)).length,0)
 const missing=stats.reduce((sum,x)=>sum+x.values.filter((q,i)=>q===-stamp(i)).length,0)
 const peakDrift=Math.max(...stats.flatMap(x=>x.values.filter(q=>q>=0).map(q=>Math.abs(q-expected(x)))))
 const cacheHits=stats.filter(x=>x.cache).length
 const missed=stats.filter(x=>(!x.cache&&x.f!==0&&Array.from({length:9},(_,i)=>x.layout[i]).some(f=>f!==x.f))||x.layout.some(f=>f!==x.f))
 const transferErrors=stats.filter(x=>!timing&&x.layout.length===9&&x.layout.some((f,i)=>f%240!==x.values[i]))
 const submission={missed:missed.length,transferErrors:transferErrors.length,drawCallUs:p95(stats.map(x=>x.drawUs)),paintUs:p95(stats.map(x=>x.wallUs)),scheduledUs:p95(stats.map(x=>x.elapsed)),formats:stats.at(12).formats}
 if(orig)for(let i=0;i<Math.ceil(target/120);i++){
   const a=stats.filter(x=>x.f>=i*120&&x.f<i*120+120)
   if(!a.length)continue
   console.log('SEG',a[0].f,a.length,'p95 us',...['drawUs','wallUs','cost','elapsed'].map(k=>p95(a.map(x=>x[k]))),'delays',...idsBySlot(a))
 }
 function idsBySlot(a){return Array.from({length:9},(_,i)=>a.filter(x=>x.layout[i]!==x.f).length)}
 const result={variant,long,timing,software,submission,slots:data.slots,pause:data.pause,sources,width,height,displayed:stats.length,skipped,errorFrames:errors.length,wrongTiles:wrong,missing,peakDrift,cacheHits,p95ms:p95(stats.slice(1).map((x,i)=>x.t-stats[i].t)),readbackUs:p95(stats.map(x=>x.cost)),duration:stats.at(-1).t}
 if(gpu.length)console.log('GPU',gpu.join(''))
 console.log('PERF',JSON.stringify(result),'first errors',JSON.stringify(errors.slice(0,4)))
 fs.writeFileSync(path.join(bench,'9路4K-'+variant+(long?'-long':'')+(timing?'-timing'+software:'')+'.json'),JSON.stringify({result,stats,gpu}))
 if(data.cold.length){
   console.log('SEEK',JSON.stringify(data.cold))
   assert(new Set(data.cold.map(x=>x.expected)).size>=7)
   if(orig||smart)assert(data.cold.every(x=>x.feeds===9&&x.firstRight!=null&&x.elapsed<8000&&x.actual.filter(v=>v===x.expected).length===9),'跳转后原片未完全就绪')
   assert(data.cold.every(x=>x.samples.concat(x.late).every(f=>f===x.expected%240)),'停止后机位帧号不一致')
 }
 assert.equal(width,1920);assert.equal(height,1080)
 assert(stats.at(-1).f>=target)
 assert(data.pause.pausedSamples.every(x=>x===data.pause.wanted%240))
 if(orig||smart)assert.equal(data.pause.originalFeeds,9)
 if(args.includes('failure')){
   assert.equal(data.slots.simulated,1)
   assert(data.slots['prefer-software']>0,'未回退到窗口解码')
 }
 if(args.includes('strict')){assert.equal(skipped,0);assert.equal(errors.length,0);assert.equal(missed.length,0)}
 assert.equal(missing,0)
 if(orig){assert(Object.keys(sources).some(x=>x.includes('3840x2160')))}
 else if(cached){assert(cacheHits>=.97*stats.length);assert(errors.length<=3)}
 else{assert(!Object.keys(sources).some(x=>x.includes('3840x2160')));assert(errors.length<=4);assert(skipped<=5)}
}
