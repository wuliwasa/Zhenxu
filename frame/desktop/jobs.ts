
import { Task,clamp,uid } from '../core/model'
import { abortError,reportError,log } from './system'
export class Job {
  recording?:import('./journal').Writer
  preview?:(view:import('../core/gestures').Glance)=>void
  abort=new AbortController()
  state:Task
  sent=0
  private resume?:()=>void
  constructor(kind:string,title:string,private event:(j:Task)=>void){
    this.state={id:uid(),kind,title,state:'queued',progress:0,detail:'等待处理',logs:[],when:Date.now(),updated:Date.now(),pausable:['agent','index','translate','batch','playcache'].includes(kind)}
  }
  get signal(){return this.abort.signal}
  get id(){return this.state.id}
  check(){if(this.signal.aborted)throw abortError()}
  async checkpoint(){this.check();if(this.state.state==='paused')await new Promise<void>(r=>this.resume=r);this.check()}
  push(force=false){
    const t=Date.now();if(!force&&t-this.sent<110)return
    this.sent=t;this.state.updated=t;this.event({...this.state})
  }
  private part?:{from:number;to:number;label:string}
  async phase<T>(from:number,to:number,label:string,fn:()=>Promise<T>){
    const saved=this.part
    this.part={from,to,label}
    try{await this.checkpoint();return await fn()}finally{this.part=saved}
  }
  update(pct:number,detail?:string){
    const slot=this.part
    this.state.progress=slot?Math.max(this.state.progress,slot.from+(slot.to-slot.from)*clamp(pct/.67,0,1)):clamp(pct,0,1)
    if(detail)this.state.detail=(slot?.label||'')+detail
    this.push()
  }
  say(detail:string){
    this.recording?.log(detail)
    this.state.logs.push(detail);if(this.state.logs.length>100)this.state.logs.shift()
    this.state.detail=detail;this.push(true)
  }
  cancel(){this.abort.abort();this.resume?.();this.state.state='cancelled';this.state.detail='操作已取消';this.push(true)}
  pause(){
    if(!this.state.pausable)return
    if(this.state.state==='paused'){this.state.state='running';this.resume?.();this.resume=undefined}
    else if(this.state.state==='running')this.state.state='paused'
    this.push(true)
  }
}
export type Work=(job:Job)=>Promise<any>
export class Jobs {
  all=new Map<string,Job>()
  running=new Map<string,number>()
  queue:{job:Job;work:Work;lane:string}[]=[]
  constructor(private listener:(e:Task)=>void){}
  get tasks(){return [...this.all.values()].map(x=>x.state).reverse()}
  get busy(){return this.queue.length>0||Array.from(this.running.values()).some(n=>n>0)}
  start(kind:string,title:string,work:Work,lane=kind,context?:Task['checking']){
    const j=new Job(kind,title,this.listener)
    if(context)j.state.checking=context
    this.all.set(j.id,j);this.queue.push({job:j,work,lane});j.push(true)
    if(this.all.size>120)for(const [id,v] of this.all)if(['done','cancelled','error'].includes(v.state.state)){this.all.delete(id);break}
    this.pump();return j.id
  }
  control(id:string,act:string){
    const j=this.all.get(id);if(!j)throw Error('任务不存在')
    if(act==='dismiss'){if(['done','error','cancelled'].includes(j.state.state))this.all.delete(id);return}
    if(!['running','queued','paused'].includes(j.state.state))return
    if(act==='pause')j.pause()
    if(act==='cancel'){this.queue=this.queue.filter(x=>x.job!==j);j.cancel();this.pump()}
  }
  private pump(){
    for(const x of [...this.queue]){
      const {lane,job,work}=x
      const count=this.running.get(lane)||0
      if(count>=(lane==='thumb'?3:lane==='normal'?2:1))continue
      this.running.set(lane,count+1);this.queue.splice(this.queue.indexOf(x),1)
      const task=job.state;task.state='running';task.detail='正在准备';job.push(true)
      Promise.resolve().then(()=>work(job)).then(value=>{
        job.check();task.result=value;task.progress=1;task.state='done';task.detail=value?.message||'已完成'
      }).catch(e=>{
        if(job.signal.aborted){task.state='cancelled';task.detail='操作已取消'}
        else {task.state='error';task.detail=reportError(e);log('任务失败',task.title,e)}
      }).finally(()=>{job.push(true);this.running.set(lane,(this.running.get(lane)||1)-1);this.pump()})
    }
  }
}
