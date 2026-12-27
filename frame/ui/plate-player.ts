import {uid,type Project} from '../core/model'
import type {World} from '../core/world'
import {plateQueries,type PlateFrame,type PlateQuery} from '../core/plates'
import {call} from './store'

type Batch={active:string[];data:PlateFrame[]}
type Search={rows:PlateQuery[];key:string;show:(b:Batch)=>void;fail:(e:unknown)=>void}
/** One in flight, one replaceable request. Avoid queuing dozens of FFmpeg
 * seeks while dragging. Reuse raw pictures through pure transform changes. */
export class PlatePlayer{
 private token=uid()
 private assets
 private last?:{key:string;batch:Batch}
 private pending?:Search
 private loading=false
 private started=false
 private stopped=false
 constructor(private p:Project){this.assets=new Map(p.media.map(a=>[a.id,a]))}
 request(d:World,f:number,edge:number,show:Search['show'],fail:Search['fail']){
    this.pending=undefined
    if(this.stopped)return
    let rows:PlateQuery[]
    try{rows=plateQueries(d,f,this.assets,edge)}catch(e){fail(e);return}
    const key=JSON.stringify(rows)
    if(this.last?.key===key){show(this.last.batch);return}
    if(!rows.length){show({active:[],data:[]});return}
    this.pending={rows,key,show,fail}
    if(!this.loading)void this.advance()
 }
 async advance(){
   this.loading=true
   while(!this.stopped&&this.pending){
     const wanted=this.pending;this.pending=undefined
     try{
       this.started=true
       const batch=await call<Batch>('world-plates',{project:this.p.id,session:this.token,rows:wanted.rows})
       if(this.stopped)return
       this.last={key:wanted.key,batch}
       // The current callback decides whether an old gesture has expired.
       wanted.show(batch)
     }catch(e){if(!this.stopped)wanted.fail(e)}
   }
   this.loading=false
 }
 close(){
   this.pending=this.last=undefined;this.stopped=true
   if(this.started)void call('world-plates',{project:this.p.id,session:this.token}).catch(()=>{})
 }
}
