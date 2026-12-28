import {activities,type Activity,recLabel} from '../core/journal'
import type {Journal,Writer} from './journal'
import type {Project} from '../core/model'
import {log} from './system'

/** Compact evidence of requested tool outputs. It never reads the clipboard,
 * captures a desktop, or fetches original assets by itself. Only the pictures
 * already returned through the authorised connection may be included. */
export class Inspections{
 private waiting:Activity[]=[]
 private last=''
 private task=new Map<string,string>()
 constructor(private session:string){}
 attach(w?:Writer){
   if(!w){this.last='';this.waiting=[];return}
   if(w.card.session!==this.session)return
   for(const row of this.waiting){
      if(!w.library.keepsImages)delete row.picture
      w.detail.log.push(row)
   }
   this.waiting=[]
   this.last=w.id
   if(w.card.job)this.task.set(w.card.job,w.id)
 }
 async keep(journal:Journal|undefined,p:Project,cmd:string,args:any,out:any){
   if(!journal?.enabled){this.waiting=[];return}
   if(!['script','media','music','search','timeline','frame','contact','screen','transcribe','output','report','conform'].includes(cmd))return
   let detail=''
   switch(cmd){
     case 'script':detail='读取 '+out.text.length+' 字';break
     case 'music':detail=out.items.length+' 首候选';break
     case 'media':detail=out.length+' 份';break
     case 'search':detail='按授权范围读取匹配项';break
     case 'timeline':detail='读取 '+(out.clips?.length||0)+' 个片段';break
     case 'screen':detail=out.shots.length+' 镜 · '+out.samples.length+' 帧';break
     case 'contact':detail=out.samples.length+' 个采样点';break
     case 'frame':detail=args.asset?'原片 '+Number(args.seconds||0).toFixed(3)+' 秒':'时间线 F'+args.frame;break
     case 'output':detail='第 '+((args.index||0)+1)+' 条交付，F'+args.frame;break
     case 'transcribe':detail=args.ids.length+' 份音视频';break
     case 'conform':detail='已发起本地逐帧检查';break
     case 'report':detail='读取成片或验版结果';break
   }
   const text=recLabel('v'+p.revision+' · '+activities[cmd]+' · '+detail)
   const row:Activity={time:Date.now(),text}
   const media=cmd==='contact'||cmd==='screen'?out.preview:cmd==='output'||cmd==='frame'?out:undefined
   if(journal.keepsImages&&media?.mimeType==='image/jpeg'&&media.data?.length<819900&&media.data.startsWith('/9j/'))row.picture='data:image/jpeg;base64,'+media.data
   const id=this.task.get(args.job)||this.last
   if(id&&['frame','contact','screen','output','report','conform','transcribe'].includes(cmd)){
     try{if(await journal.addObservation(id,this.session,row))return}
     catch(e){log('补记外部取样',e)}
   }
   // Repeated polls are not separate editing decisions. Retain a bounded
   // prelude and associate it with the next operation in the same session.
   if(!row.picture&&this.waiting.at(-1)?.text===row.text)return
   this.waiting.push(row)
   while(this.waiting.length>90||this.waiting.reduce((n,v)=>n+(v.picture?.length||0),0)>4000000)this.waiting.shift()
 }
}
