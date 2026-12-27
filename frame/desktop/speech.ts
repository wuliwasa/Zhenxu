
import {promises as f} from 'node:fs'
import path from 'node:path'
import {Asset,Word,Clip,Transcript,Sequence,Project,Track,active,clamp,end,track,makeClip,uid,sorted,assert} from '../core/model'
import {mapWords} from '../core/paper'
export {mapWords} from '../core/paper'
import {capLines,speechRows,type CaptionLine} from '../core/caption'
import {cfg,ff,run,atomic,mediaDir,Serial,readJson,makeTemp,discardTemp,progressArgs,abortError,log} from './system'
import {mediaFile,Media,inputArgs} from './media'
import {Projects,checkAssets} from './projects'
import {Job} from './jobs'
const recognition = new Serial()
export const asrTools=()=>({python:path.join(cfg.speech,'python.exe'),script:path.join(cfg.speech,'speech.py'),model:path.join(cfg.speech,'model','model.bin')})
type Progress=(pct:number,step:string)=>void
export async function transcript(a:Asset,language:string,signal:AbortSignal,on:Progress,force=false){
  if(!a.audio)throw Error('素材不含音频')
  if(!['auto','zh','en','ja','ko','de','fr','es','ru','it','pt','yue'].includes(language))language='auto'
  if(language==='yue')language='zh'
  return recognition.do(async()=>{
    if(signal.aborted)throw abortError()
    const file=mediaFile(a,'words')
    const check=async()=>{
      const entry={...a};await checkAssets([entry])
      assert(!entry.offline&&!entry.changed,'素材位置或内容已变化，请先重连 '+a.name)
    }
    await check()
    const old=await readJson<Transcript|null>(file,null)
    if(!force&&old&&old.words&&(old.language===language||language==='auto'))return old
    const {python,script,model}=asrTools()
    if(!await f.access(model).then(()=>true,()=>false))throw Error('未安装本机语音模型。源码版请在仓库根目录运行 npm run setup -- --python，完成后重新启动。安装版请核验安装文件。')
    const temp=await makeTemp()
    const chunk=180,overlap=2
    const checkpoint=path.join(mediaDir(a.hash),'识别进度-'+language+'.json')
    type Part={at:number;words:Word[];language:string}
    let saved=force?null:await readJson<Part|null>(checkpoint,null)
    if(saved&&(!Number.isInteger(saved.at)||saved.at<chunk||saved.at>=a.duration||!Array.isArray(saved.words)||typeof saved.language!=='string'))saved=null
    const first=saved?.at||0,base=Math.max(0,first-overlap)
    let pending=Promise.resolve()
    try{
      const label=first?'从 '+first+' 秒接续转写':'正在提取人声'
      on(.01,label)
      const wave=path.join(temp,'voice.pcm')
      await ff([...(base?['-ss',String(base)]:[]),...inputArgs(a.path),'-map','0:a:0','-vn','-af','aresample=16000:async=1:first_pts=0','-ac','1','-ar','16000','-c:a','pcm_s16le','-progress','pipe:1','-f','s16le',wave],{signal,line:progressArgs(v=>on(v*.04,label),a.duration-base),nice:true})
      let lang=saved?.language||language,done=false,position=first
      const words:Word[]=saved?.words??[]
      const mark=(time:number)=>.05+.94*clamp((time-first)/Math.max(.01,a.duration-first),0,1)
      try{
        await run(python,['-I','-B','-X','utf8',script,wave,lang,...[base,first,chunk,overlap].map(String)],{signal,nice:true,timeout:Math.max(a.duration*4000,3600000),line:row=>{
          const message=JSON.parse(row)
          if(message.step)on(mark(message.position??position),message.step+(a.duration>chunk?' · '+Math.round(message.position??position)+' 秒':''))
          if(message.language&&message.language!=='auto')lang=message.language
          if(message.words){
            for(const word of message.words as Word[]){
              const prev=words.at(-1)
              if(prev&&prev.t.trim()===word.t.trim()&&prev.e>word.s+.015)continue
              const s=Math.max(prev?.e||0,word.s),e=Math.min(a.duration,word.e)
              if(e>s+.002&&word.t.trim())words.push({...word,s,e})
            }
            position=message.end
            on(mark(position),'本地识别 · '+Math.round(position)+' / '+Math.ceil(a.duration)+' 秒')
          }
          if(message.checkpoint){
            position=message.checkpoint
            const data=JSON.stringify({at:position,language:lang,words})
            pending=pending.then(()=>atomic(checkpoint,data)).catch(e=>log('保存中间转写',e))
            on(mark(position),'保存转写进度 · '+position+' 秒')
          }
          if(message.done)done=true
        }})
      }finally{await pending}
      if(!done)throw Error('识别过程提前结束')
      await check()
      const value={language:lang,words,lines:capLines(words)}
      await atomic(file,JSON.stringify(value))
      await f.unlink(checkpoint).catch(()=>{})
      return value
    }finally{await discardTemp(temp)}
  })
}
export function createCaptions(s:Sequence,source:Map<string,Transcript>,ids?:string[],range?:[number,number]){
  const phrases:CaptionLine[]=[]
  for(const t of s.tracks){
    if(t.type==='text'||t.muted)continue
    for(const c of t.clips){
      if(ids?.length&&!ids.includes(c.id)||c.muted||!c.asset||!source.has(c.asset))continue
      const words=mapWords(c,source.get(c.asset)!.words,s.fps)
      const lines=capLines(range?words.filter(w=>w.s*s.fps>=range[0]-.00001&&w.e*s.fps<=range[1]+.00001):words,s.w>=s.h?23:16,4.5,true)
      for(const w of lines){
        w.e=Math.min(w.e,end(c)/s.fps,range?range[1]/s.fps:Infinity)
        if(w.e>w.s+.035)phrases.push(w)
      }
    }
  }
  phrases.sort((a,b)=>a.s-b.s)
  // Drop near-identical overlaps caused by simultaneous camera audio tracks.
  const unique=phrases.filter((r,i)=>!i||r.t!==phrases[i-1].t||r.s>=phrases[i-1].e)
  const t=track('text','识别字幕')
  t.clips=speechRows(s,unique)
  return t
}
export async function recognizeJob(repo:Projects,media:Media,job:Job,ids:string[],clips:string[],language:string,add:boolean,force=false){
  const p=repo.require(),s=active(p)
  const list=p.media.filter(a=>a.audio&&ids.includes(a.id))
  if(!list.length)throw Error('请选择包含人声的音视频')
  const map=new Map<string,Transcript>()
  for(const [i,a] of list.entries()){
    const tr=await transcript(a,language,job.signal,(v,label)=>job.update((i+v)/list.length,label+' · '+a.name),force)
    media.update(a,{words:true});map.set(a.id,tr)
  }
  job.check()
  if(add){
    const t=createCaptions(s,map,clips)
    if(!t.clips.length)throw Error('没有识别到对白，请确认待处理片段有声音且未静音')
    const ops:any[]=[{op:'newTrack',type:'text',name:'识别字幕'}]
    for(const c of t.clips)ops.push({op:'text',start:c.start,len:c.len,caption:true,text:c.text,patch:{cues:c.cues}})
    await repo.edit(ops,'生成识别字幕',p.revision,'语音识别',true,p.id)
    return {message:`已添加 ${t.clips.length} 条可编辑字幕`}
  }
  return {message:`已索引 ${map.size} 份人声素材`}
}
