import assert from 'node:assert/strict'
import {promises as f} from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import {timeline,base} from './util'
import {active,makeClip,mainTrack,lengthOf,uid} from '../core/model'
import {primaryCuts,exchangeData} from '../core/handoff'
import {handoff} from '../desktop/handoff'
import {aeScript} from '../desktop/ae-handoff'
import {Job} from '../desktop/jobs'
import {cfg,run} from '../desktop/system'

function simulate(js:string){
 const events:string[]=[],comps:any[]=[],layers:any[]=[],warnings:string[]=[]
 const prop=():any=>({value:{},setValue(){},setValueAtTime(){},property:prop})
 function layer(item:any){
   const value={item,property:prop,sourceRectAtTime:()=>({left:-50,top:-8,width:100,height:16})}
   layers.push(value)
   return value
 }
 function File(this:any,name:string){this.fsName=name;this.parent={fsName:'D:/demo'};this.exists=true}
 const app={beginUndoGroup(){events.push('begin')},endUndoGroup(){events.push('end')},
   project:{importFile:()=>({hasAudio:true,width:640,height:360}),items:{addFolder:()=>({}),addComp:(name:string,w:number,h:number,aspect:number,duration:number,fps:number)=>{
      const c={name,w,h,duration,fps,openInViewer(){},markerProperty:prop(),layers:{add:layer,addText:layer}}
      comps.push(c);return c
   }}}}
 const host={app,File,MarkerValue:function(){},ImportOptions:function(){},ParagraphJustification:{},$:{fileName:'D:/demo/a.jsx'},alert:(m:string)=>warnings.push(m)}
 vm.runInNewContext(js,host,{timeout:2000,contextCodeGeneration:{strings:false,wasm:false}})
 assert.deepEqual(warnings,[])
 assert.deepEqual(events,['begin','end'])
 return {comps,layers}
}
async function test(){
 const p=await timeline(),s=active(p),v=mainTrack(s,'video'),a=mainTrack(s,'audio')
 s.fps=30000/1001
 a.clips.push(makeClip(p.media[3],28,s.fps,{len:50,offset:.1}))
 const cue=mainTrack(s,'text').clips[0]
 cue.text='时光 "A"\\B\n第二行'
 s.marks.push({id:uid(),text:'起点',frame:15,kind:'note'})
 const cuts=primaryCuts(s)
 assert.deepEqual(cuts.map(x=>[x.start,x.stop]),[[0,75],[75,135],[135,160]])
 const overlap=structuredClone(s);mainTrack(overlap,'video').clips[1].start-=8
 const parts=primaryCuts(overlap)
 assert.equal(parts[0].stop,71)
 assert.equal(parts.reduce((n,c)=>n+c.stop-c.start,0),lengthOf(overlap))
 const before=JSON.stringify(p),dest=path.join(base,'交接导出验收')
 const job=()=>new Job('exchange','测试',()=>{})
 const pack=await handoff(p,dest,{target:'jianying',source:false},job())
 const video=pack.files.filter(x=>x.endsWith('.mp4')),audio=pack.files.filter(x=>x.endsWith('.wav'))
 assert.deepEqual(video.map(x=>path.basename(x)),['0001.mp4','0002.mp4','0003.mp4'])
 assert(audio.length>=2)
 assert.equal(pack.files.length,3+audio.length+1)
 const srt=await f.readFile(pack.files.at(-1)!,'utf8')
 assert(srt.includes('00:00:00,601 --> 00:00:03,604'))
 assert(srt.includes(cue.text))
 const draft=await handoff(p,dest,{target:'draft',source:false},job())
 const root=path.dirname(draft.file)
 assert.equal(path.basename(draft.file),'draft_content.json')
 const doc=JSON.parse(await f.readFile(draft.file,'utf8'))
 const meta=JSON.parse(await f.readFile(path.join(root,'draft_meta_info.json'),'utf8'))
 assert.equal(meta.draft_id,doc.id)
 assert.equal(meta.draft_name,path.basename(root))
 assert.equal(doc.duration,Math.round(160*1e6/s.fps))
 assert((await f.stat(path.join(root,meta.draft_cover))).size>0)
 const spans=doc.tracks[0].segments.map((x:any)=>x.target_timerange)
 const us=(frame:number)=>Math.round(frame*1e6/s.fps)
 assert.deepEqual(spans,cuts.map(c=>({start:us(c.start),duration:us(c.stop)-us(c.start)})))
 const wav=doc.tracks.filter((t:any)=>t.type==='audio')
 assert.equal(wav.length,audio.length)
 for(const t of wav)assert.deepEqual(t.segments[0].target_timerange,{start:0,duration:doc.duration})
 for(const m of [...doc.materials.videos,...doc.materials.audios])assert(draft.files.includes(path.normalize(m.path)))
 assert.deepEqual(doc.materials.texts.map((t:any)=>JSON.parse(t.content).text),[cue.text])
 assert.equal(doc.tracks.find((t:any)=>t.type==='text').segments[0].target_timerange.start,us(cue.start))
 await assert.rejects(handoff(p,root,{target:'draft',source:false},job()),/草稿总目录/)
 const ae=await handoff(p,dest,{target:'ae',source:false},job())
 const jsx=await f.readFile(ae.files.find(x=>x.endsWith('.jsx'))!,'utf8')
 const mock=simulate(jsx)
 assert.equal(mock.comps.length,1);assert.equal(mock.layers.length,pack.stems+4)
 assert.equal(mock.layers.at(-1).item,cue.text.replace('\n','\r'))
 assert.equal(mock.layers.at(-2).outPoint,v.clips[0].len/s.fps)
 assert(!jsx.includes(JSON.stringify(p.media[0].path).slice(1,-1)))
 const hashes=async(file:string)=>{
   const {stdout}=await run(cfg.ff,['-hide_banner','-loglevel','error','-i',file,'-an','-fps_mode','passthrough','-f','framemd5','pipe:1'],{timeout:30000})
   return stdout.toString().split('\n').filter(v=>/^0,/.test(v)).map(v=>v.split(',').at(-1)?.trim())
 }
 const full=await hashes(ae.file),split=(await Promise.all(video.map(hashes))).flat()
 assert.equal(full.length,160);assert.equal(split.length,160)
 assert.equal(JSON.stringify(p),before)
 const data=exchangeData(p,'01 画面.mp4',[],true)
 data.text[0].text='"\n#include "x.jsx"\u2028})(); alert("BAD"); //'
 const layers=simulate(aeScript(data))
 assert.equal(layers.comps.length,2)
 assert.equal(layers.layers.length,8)
 const q=structuredClone(p),silent=active(q)
 for(const t of silent.tracks){t.muted=true;if(t.type==='text')t.hidden=true}
 mainTrack(silent,'video').clips.splice(1)
 const noSound=await handoff(q,dest,{target:'jianying',source:false},job())
 assert.equal(noSound.stems,0);assert(noSound.files.every(x=>x.endsWith('.mp4')))
 assert.notEqual(noSound.file,pack.file)
 const cancelled=job();cancelled.cancel()
 await assert.rejects(handoff(p,dest,{target:'ae',source:false},cancelled))
 console.log('交接通过，29.97 fps，主画面 / 分镜解码',full.length,split.length,'WAV',audio.length,'剪映草稿与可编辑文字，SRT 换行，AE 双合成脚本模拟，静音、无字幕、同名保护与取消')
 console.log(pack.file,ae.file)
}
test().catch(err=>{console.error(err);process.exitCode=1})
