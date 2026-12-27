
import {type Project,type Asset,type Word,type Transcript,clamp,assert,type CatalogHit,type CatalogQuery} from '../core/model'
import {analyze,withLines,distinctCandidates,type Shot,type Analysis} from './analyze'
import {available,think,objectSchema,type Client,str} from './brain'
import {mediaFile,Media,extractJPEG} from '../desktop/media'
import {readJson,atomic,exists,log,reportError} from '../desktop/system'
import {Job} from '../desktop/jobs'
import {transcript} from '../desktop/speech'

type Tags=Record<string,string>
async function describe(a:Asset,shots:Shot[],job:Job,progress:(v:number)=>void){
 const file=mediaFile(a,'tags')
 const known=await readJson<Tags>(file,{})
 const selected=distinctCandidates(shots,96).filter(x=>!known[String(x.start)]&&x.score>0)
 if(!selected.length)return Object.keys(known).length
 if(!await available())throw Error('未检测到本地视觉模型')
 const client:Client={signal:job.signal,calls:0,maxCalls:32,note:message=>job.say(message)}
 const src=await exists(mediaFile(a,'proxy'))?mediaFile(a,'proxy'):a.path
 for(let i=0;i<selected.length;i+=6){
   await job.checkpoint()
   const part=selected.slice(i,i+6)
   const pictures=[]
   for(const shot of part)pictures.push({id:'画面 '+(pictures.length+1),data:await extractJPEG(a,shot.point,360,256,client.signal,src)})
   progress(i/selected.length)
   // A fixed property per frame prevents a repeated array from exhausting
   // the budget when several adjacent pictures are visually very similar.
   const keys=pictures.map((_,i)=>'f'+(i+1))
   const sample=JSON.stringify(Object.fromEntries(keys.map(k=>[k,'可见事物 颜色 景别'])))
   const schema=objectSchema(Object.fromEntries(keys.map(k=>[k,{type:'string',maxLength:42}])))
   const result=await think(client,`下面的 ${part.length} 张图依次对应 ${keys.join('、')}。每张图写 3 到 6 个具体的中文检索词，用空格分开。只描述实际可见事物、环境、色彩或构图。不要记录人名、个人身份或敏感信息。类似画面允许复用标签。严格按这个 JSON 对象输出 ${sample}`,pictures,schema,100+part.length*65)
   for(const [i,k] of keys.entries()){
     const tags=typeof result[k]==='string'?result[k].trim().replace(/\\s+/g,' ').slice(0,90):''
     if(tags)known[String(part[i].start)]=tags
   }
   await atomic(file,JSON.stringify(known))
   progress(Math.min(1,(i+6)/selected.length))
 }
 return Object.keys(known).length
}
export async function indexCatalog(list:Asset[],media:Media,job:Job,options:{speech?:boolean;vision?:boolean;language:string}){
 let shots=0,words=0,tags=0
 const bad:string[]=[]
 for(const [i,a] of list.entries()){
   await job.checkpoint()
   const status=(part:number,txt:string)=>job.update((i+part)/list.length,`${txt} · ${i+1} / ${list.length} · ${a.name}`)
   try{
     status(0,'读取素材')
     const result=await analyze(a,job.signal,v=>status(v*.36,'划分候选镜头'))
     job.check()
     if(a.kind!=='audio'){shots+=result.shots.length;media.update(a,{analysis:true})}
     if(options.speech&&a.audio){
       await job.checkpoint()
       const tr=await transcript(a,options.language,job.signal,(v,d)=>status(.36+v*.32,d))
       words+=tr.lines.length;media.update(a,{words:true})
     }
     if(options.vision&&a.kind!=='audio'){
       await job.checkpoint()
       status(.68,'本机识别画面关键词')
       tags+=await describe(a,result.shots,job,v=>status(.68+v*.32,'识别画面关键词'))
       media.update(a,{tags:true})
     }
   }catch(e){job.check();bad.push(a.name+' · '+reportError(e));job.say(bad.at(-1)!)}
 }
 if(bad.length===list.length&&!shots&&!words)throw Error(bad[0]||'没有可用于检索的媒体')
 return {bad,message:`已索引 ${shots} 段画面、${words} 段对白`+(options.vision?'，'+tags+' 段有视觉标签':'')+(bad.length?'，'+bad.length+' 份待检查':'')}
}

const normalized=(s:string)=>s.toLowerCase().normalize('NFKC').replace(/[\s\p{P}]/gu,'')
export async function searchCatalog(assets:Asset[],q:CatalogQuery){
 const terms=(q.query||'').slice(0,180).split(/\s+/).map(normalized).filter(Boolean)
 const matches=(v:string)=>{if(!terms.length)return true;const full=normalized(v);return terms.every(t=>full.includes(t))}
 const kind=q.mode||'all',from=Math.max(0,(q.offset||0)|0),count=clamp((q.limit||48)|0,1,120)
 let ready=0,words=0,tagged=0
 const hits:CatalogHit[]=[],seen=new Map<string,number>()
 const add=(x:CatalogHit,sig?:string)=>{
  if(sig){const n=seen.get(sig)||0;seen.set(sig,n+1);if(n)x.similar=true}
  hits.push(x)
 }
 for(let i=0;i<assets.length;i+=8){
   const rows=await Promise.all(assets.slice(i,i+8).map(async a=>{
     const [visual,spoken,tags]=await Promise.all([
       a.kind==='image'?Promise.resolve({shots:[{a:a.id,start:0,end:4,point:0,score:1,motion:0,line:'',sig:a.hash}],black:[],frames:1,step:1}):a.kind==='video'?readJson<Analysis|null>(mediaFile(a,'analysis'),null):null,
       a.audio?readJson<Transcript|null>(mediaFile(a,'words'),null):null,
       a.kind!=='audio'?readJson<Tags>(mediaFile(a,'tags'),{}):{} as Tags
     ])
     return {a,visual,spoken,tags}
   }))
   for(const {a,visual,spoken,tags} of rows){
    if(visual)ready++
    if(spoken)words++
    const meta=[a.name,a.notes,a.tag].join(' ')
    if(kind==='words'||kind==='all')for(const x of spoken?.lines||[]){
       if(matches(meta+' '+x.t))add({id:a.id,type:'words',s:x.s,e:x.e,point:(x.s+x.e)/2,text:x.t})
    }
    if(visual){
      for(const x of visual.shots){
        const desc=tags[String(x.start)]||''
        if(desc)tagged++
        if(kind==='words'||kind==='black')continue
        if(kind==='motion'&&x.motion<.05||kind==='still'&&x.motion>=.05)continue
        const motion=x.motion<.05?'平稳':'运动'
        const other=[desc,motion,meta].join(' ')
        if(!matches(other))continue
        add({id:a.id,type:'shot',s:x.start,e:x.end,point:x.point,text:desc,motion:x.motion,score:x.score},x.sig)
      }
      if(kind==='black')for(const x of visual.black)if(matches(meta+' 黑场 纯色'))add({id:a.id,type:'black',s:x.s,e:Math.min(x.e,a.duration),point:(x.s+x.e)/2,text:'疑似纯黑或纯白画面'})
    }
   }
 }
 const results=kind==='similar'?hits.filter(x=>x.similar):hits
 if(q.sort==='duration')results.sort((a,b)=>b.e-b.s-a.e+a.s)
 else if(q.sort==='motion')results.sort((a,b)=>(b.motion||0)-(a.motion||0))
 else if(q.sort==='quality')results.sort((a,b)=>(b.score||0)-(a.score||0))
 return {total:results.length,ready,words,tagged,items:results.slice(from,from+count)}
}
export class Thumbnails{
 private running=0
 private pending:{epoch:number;resolve:()=>void}[]=[]
 private epoch=0
 private abort=new AbortController()
 private saved=new Map<string,string>()
 reset(){
   this.abort.abort();this.abort=new AbortController();this.saved.clear();this.epoch++
   this.pending.splice(0).forEach(x=>x.resolve())
 }
 async thumb(a:Asset,point:number){
   const key=a.hash+'-'+point.toFixed(3),epoch=this.epoch
   if(this.saved.has(key))return this.saved.get(key)
   if(this.pending.length>=48)return
   if(this.running>=2)await new Promise<void>(resolve=>this.pending.push({resolve,epoch}))
   if(this.epoch!==epoch)return
   this.running++
   try{
     const proxy=mediaFile(a,'proxy'),src=await exists(proxy)?proxy:a.path
     if(this.epoch!==epoch)return
     const data=await extractJPEG(a,point,200,125,this.abort.signal,src)
     if(this.epoch!==epoch)return
     if(this.saved.size>=240)this.saved.delete(this.saved.keys().next().value!)
     const img='data:image/jpeg;base64,'+data.toString('base64')
     this.saved.set(key,img);return img
   }catch{return}finally{this.running--;this.pending.shift()?.resolve()}
 }
}
