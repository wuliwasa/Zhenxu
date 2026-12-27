
const fs=require('node:fs'),path=require('node:path'),exec=require('node:child_process').execFileSync
module.exports=async({w,app,assert,size,init,invoke,btn,shot,assets,importFixtures,click,screen,bench,args})=>{
 const root=path.resolve(__dirname,'../../deps/media')
 const ff=path.join(root,fs.readdirSync(root)[0],'bin','ffmpeg.exe')
 const create=(a,s)=>exec(ff,['-v','error','-y','-nostdin',...a],{windowsHide:true,maxBuffer:20e6})
 const file=path.join(bench,'帧对齐.mp4')
 const words=path.join(bench,'recognition-test.wav')
 const high=args.includes('4k')
 const source=high?path.join(bench,'帧对齐4K.mp4'):file
 const box=Array.from({length:10},(_,i)=>"drawbox=color=white:x=iw*"+i+"/10:y=0:w=iw/10:h=ih*.2:t=fill:enable='eq(mod(floor(n/"+(1<<i)+"),2),1)'").join(',')
 if(!fs.existsSync(source))create(['-f','lavfi','-i','testsrc2=size='+(high?'3840x2160':'1280x720')+':rate=30:duration=11','-i',words,'-vf',"drawbox=c=black:y=0:x=0:w=iw:h=ih*.2:t=fill,"+box,...(high?['-c:v','hevc_nvenc','-preset','p3','-tag:v','hvc1']:['-c:v','libx264','-preset','fast','-threads','6']),'-g','45','-bf','3','-c:a','aac','-b:a','180k','-ar','48000','-pix_fmt','yuv420p',source])
 const ref=create(['-i',source,'-vn','-ar','48000','-ac','1','-f','f32le','pipe:1'])
 const reference=new Float32Array(ref.buffer,ref.byteOffset,ref.byteLength/4)
 await size(1460,900)
 await importFixtures([source])
 const get=async()=>(await init()).snapshot.project
 const p=await get(),s=p.sequences[0],a=p.media[0]
 if(high)for(let i=0;i<240;i++){if((await init()).info[a.hash]?.proxy)break;await w.waitForTimeout(130)}
 const len=Number(args[1])||9,count=Math.ceil(210/len)
 const offsets=Array.from({length:count},(_,i)=>args.includes('order')?i*len:(i*83+6)%(330-len))
 const lens=args.includes('lens')
 const countFX=args.includes('heavy')?10:4
 let patch
 if(lens){
   const pack=path.resolve('build/lenses.perf.cjs')
   require('esbuild').buildSync({entryPoints:['core/optics.ts'],bundle:true,platform:'node',outfile:pack})
   const {freshEffect}=require(pack)
   const optics=['bloom','flare','haze','star','beam','iris','wave','leak','chroma','hatch'].slice(0,countFX).map(k=>{
     const x=freshEffect(k,undefined,55)
     x.local=2
     x.v.splice(-6,6,50,60,145,78,0,8)
     return x
   })
   patch={optics}
 }
 const ops=[{op:'sequence',patch:lens?{w:1920,h:1080}:{w:1280,h:720}},...offsets.map((x,i)=>({op:'add',asset:a.id,len,offset:x/30,start:i*len,patch}))]
 await invoke('edit',{id:p.id,revision:p.revision,label:'帧对齐测试',ops})
 const cached=args.includes('cached')
 if(cached){
   const project=await get(),hi=len*offsets.length
   const id=await invoke('cache-pictures',{lo:0,hi,project:project.id,revision:project.revision,sequence:project.active,quality:720})
   let check
   for(let k=0;k<550;k++){
     check=(await invoke('tasks')).find(t=>t.id===id)
     if(['error','cancelled','done'].includes(check?.state))break
     await w.waitForTimeout(110)
   }
   console.log('缓存范围',check.detail)
   assert.equal(check.state,'done')
   await w.locator('.cached-bar').first().waitFor()
 }
 await w.waitForTimeout(1010)
 const data=await w.evaluate(async({len,offsets})=>{
    const canvas=document.querySelector('.output-canvas'),tc=document.querySelector('.monitor-time .tc'),play=document.querySelector('.main-play')
    const ctx=canvas.getContext('2d')
    const sm=document.createElement('canvas')
    sm.width=10;sm.height=1
    const cg=sm.getContext('2d',{willReadFrequently:true})
    let marker=0,media=0,at=0
    const srcs={}
    const draw=ctx.drawImage
    ctx.drawImage=function(...a){
      const v=a[0],w=v.videoWidth||v.displayWidth||v.width
      const id=v.constructor.name
      if(id!=='HTMLImageElement'&&w){
        srcs[id]=(srcs[id]||0)+1
        cg.drawImage(v,0,3,w,4,0,0,10,1)
        const rgb=cg.getImageData(0,0,10,1).data
        marker=0
        for(let i=0;i<10;i++)if(rgb[4*i]>120)marker+=1<<i
        media=v.currentTime!=null?(v.currentTime*30).toFixed(2):v.timestamp!=null?(v.timestamp/1e6*30).toFixed(2):null
        at=performance.now()
      }
      return draw.apply(this,a)
    }
    // The project contains a local QA recording. Capture the app's own
    // master signal in the AudioWorklet thread (no system or microphone capture).
    const orig=AudioNode.prototype.connect
    const records=[]
    const points=[]
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){points.push([...args,this.context.currentTime]);return start.apply(this,args)}
    const ctor=window.AudioContext
    const ac=new ctor({sampleRate:48000,latencyHint:'interactive'})
    await ac.audioWorklet.addModule('./voice-worklet.js')
    await ac.resume()
    window.AudioContext=class extends ctor{constructor(){return ac}}
    const rec=new AudioWorkletNode(ac,'zx-record',{numberOfInputs:1,numberOfOutputs:1})
    const done=new Promise(resolve=>{
      rec.port.onmessage=({data})=>{
        if(data==='ended')resolve()
        if(data?.data){
          const a=new Uint8Array(data.data)
          const b=new Float32Array(a.length/3)
          for(let i=0,j=0;i<b.length;i++,j+=3)b[i]=((a[j]<<8|a[j+1]<<16|a[j+2]<<24)>>8)/8388608
          records.push(b)
        }
      }
    })
    AudioNode.prototype.connect=function(...a){
      if(a[0]===this.context.destination&&this instanceof GainNode&&this.context===ac){
        orig.call(this,rec);orig.call(rec,this.context.destination)
        rec.port.postMessage('record')
      }
      return orig.apply(this,a)
    }
    const stats=[],t0=performance.now()
    let last=-1
    play.click()
    await new Promise(resolve=>{
      const tick=(tm)=>{
        const k=tc.textContent.split(':').map(Number)
        const frame=k[2]*30+k[3]
        if(frame!==last){
          const expected=offsets[Math.floor(frame/len)]+frame%len
          stats.push([frame,expected,marker,marker-expected,+media,Math.round(performance.now()-at),Math.round(tm-t0),Number(canvas.dataset.cached)])
          last=frame
        }
        if(frame<202&&tm-t0<8000)requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
    play.click();ctx.drawImage=draw
    await new Promise(r=>setTimeout(r,120))
    AudioNode.prototype.connect=orig
    AudioBufferSourceNode.prototype.start=start
    window.AudioContext=ctor
    rec.port.postMessage('stop')
    await Promise.race([done,new Promise(r=>setTimeout(r,420))])
    rec.disconnect()
    const capture=[]
    for(const row of records)for(let i=0;i<row.length;i+=4)capture.push(row[i])
    return {stats,srcs,capture,points}
 },{len,offsets})
 const {stats,srcs,capture,points}=data,errors=stats.map(x=>x[3])
 const skipped=stats.at(-1)[0]+1-stats.length
 const wrong=errors.filter(x=>x!==0).length
 const mis=errors.filter(x=>Math.abs(x)>1).length
 const ticks=stats.map(x=>x[6])
 const p95=ticks.slice(1).map((x,i)=>x-ticks[i]).sort((a,b)=>a-b)[Math.floor((ticks.length-1)*.95)]
 const audio=[]
 for(let i=0;i<offsets.length;i++){
   const start=i*len*400,stop=Math.min(start+len*400,200*400),size=stop-start
   if(size<1000||!capture.length)continue
   const delta=offsets[i]*1600
   let best=0,bias=0,zero=0,den=0,rate=0
   for(let k=0;k<size;k+=4){
     const v=reference[delta+k*4]
     den+=v*v
   }
   if(den<.00001)continue
   for(let lag=-900;lag<3600;lag++){
     let dot=0,level=0,blank=0
     for(let k=0;k<size;k+=4){
       const v=capture[start+lag+k]||0
       dot+=reference[delta+k*4]*v;level+=v*v
       if(Math.abs(v)<1e-7)blank++
     }
     const corr=dot/Math.sqrt(den*level+.0000001)
     if(corr>best){best=corr;bias=lag;zero=blank;rate=level}
   }
   audio.push([i,+best.toFixed(3),+(bias/12).toFixed(2),+(100*zero*4/size).toFixed(2)])
 }
 const ncache=stats.filter(s=>s[7]===1).length
 const results={len,high,ncache,srcs,draws:stats.length,skipped,wrong,mis,p95,errMode:Object.entries(errors.reduce((o,v)=>(o[v]=(o[v]||0)+1,o),{})).sort((a,b)=>b[1]-a[1]).slice(0,6),capture:capture.length,audio}
 console.log(results)
 if(lens)console.log('PERF',JSON.stringify({optics:countFX,...results,audio:undefined}))
 console.log('采样安排',points.slice(0,5),points.at(-1))
 fs.writeFileSync(path.join(screen,'playback-'+Date.now()+'.json'),JSON.stringify({...results,stats,points},null,2))
 if(cached)assert(ncache>=stats.length-1,'缓存帧数不足')
 if(args.includes('strict'))assert.equal(skipped,0)
 assert(stats.length>187)
 if(len>=9){assert.equal(wrong,0,'存在错帧');assert(audio.length>=1&&audio.every(x=>x[1]>.98),'切点相关性过低');assert(new Set(audio.map(x=>x[2])).size===1,'音频漂移')}
}
