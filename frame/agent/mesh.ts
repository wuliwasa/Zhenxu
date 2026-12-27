import {active,audition,assert,mediaBy,end,type Project,type Asset,type Sequence,type Clip} from '../core/model'
import {apply,type Op} from '../core/edit'
import {resizeMesh} from '../core/mesh'
import {meshPlan,meshReport} from '../core/deform'
import {type Projects,checkAssets} from '../desktop/projects'
import {type Job} from '../desktop/jobs'
import {bakeMesh,MeshConflict,meshOp,sameDeform} from '../desktop/deform'
import type {Goal} from './intents'
import {applyMeshPlan,type MeshTask} from './mesh-command'
import {reviewRounds} from './review-guard'
import type {TimeStaging} from './retime'
/** Work on isolated draft sequences. Validate every frame before committing
 * any media. A retry may coarsen an automatic grid, never move a user pin. */
export async function animateMesh(p:Project,seqs:Sequence[],task:MeshTask,goal:Goal,repo:Projects,work:TimeStaging,job:Job,notes:string[],picked?:Set<string>){
 const epoch=repo.epoch,projectFile=repo.file
 const can=(a:Asset)=>!goal.ids.length||goal.ids.includes(a.id)||work.added.some(x=>x.id===a.id)
 const jobs:{s:Sequence;c:Clip}[]=[]
 const tables=new Map<Sequence,Op[]>()
 for(const s of seqs){
   const seq=s.tracks.filter(t=>t.type==='video'&&!t.locked&&!t.hidden)
   for(const t of seq)for(const c of t.clips){
     if(c.locked||c.adjustment||c.hidden||c.repair||goal.mode==='edit'&&(!picked||!picked.has(c.id)))continue
     if(goal.mode==='edit'&&goal.range)assert(c.start>=goal.range[0]&&end(c)<=goal.range[1],'网格动画影响选中片段的全长。请先分割到指定区间。')
     const a=mediaBy(p,c.asset)
     if(!a||task.reset&&(c.freeze||!a.deform))continue
     const {source}=meshPlan(p,c,s.fps)
     assert(can(a)&&can(source),'请同时授权该片段及其网格变形前的原片')
     jobs.push({s,c})
   }
 }
 assert(jobs.length,task.reset?'选中片段没有可撤下的网格变形。':'请选中未锁定的视频、定格或图层')
 const cache=new Map<string,Asset>()
 let repeated=0,attempts=0
 for(const [i,{s,c}] of jobs.entries()){
   const a=mediaBy(p,c.asset)!
   const {source,options,prior}=meshPlan(p,c,s.fps)
   work.dependencies.add(source.id);work.dependencies.add(a.id)
   const check=async()=>{
      job.check()
      assert(repo.epoch===epoch&&repo.p?.id===p.id,'变形期间已切换工程，未覆盖现有剪辑')
      for(const input of [a,source])assert(work.added.some(q=>q.id===input.id)||mediaBy(repo.p!,input.id)?.hash===input.hash,'网格动画原片已改变')
      const files=[{...a},{...source}]
      await checkAssets(files)
      assert(files.every(v=>!v.changed&&!v.offline),'请检查变形前的原片链接')
   }
   await job.checkpoint();await check()
   const ops=tables.get(s)||[]
   tables.set(s,ops)
   if(task.reset){ops.push(meshOp(c,source,options,true));continue}
   const base=applyMeshPlan(task,options,c,source,s.fps)
   const key=JSON.stringify({...base,mesh:{...base.mesh,pins:base.mesh.pins.map(({id,...pin})=>pin)}})
   let out=cache.get(key)||p.media.find(x=>can(x)&&sameDeform(x,base))
   if(out){
      const current={...out};await checkAssets([current])
      if(current.offline||current.changed)out=undefined
   }
   if(out){
     assert(!out.deform?.report?.flipped||task.allowFold,'原网格存在翻折，未自动采用')
     repeated++
   }else{
     const rounds=task.count||prior&&!task.fresh||task.actions.some(a=>a.kind==='area')?0:reviewRounds(goal)
     for(let pass=0;pass<=rounds;pass++){
       const plan=pass?{...base,mesh:resizeMesh(base.mesh,source.w/source.h,pass===1?14:8)}:base
       const desc='网格动画 '+(i+1)+' / '+jobs.length
       const progress={check:()=>job.check(),signal:job.signal,update:(v:number,d?:string)=>job.update(.54+.06*(i+v)/jobs.length,desc+' · '+d)}
       try{
         await job.checkpoint()
         out=await bakeMesh(projectFile,source,plan,progress,check,task.allowFold?'fold':true)
         p.media.push(out);work.added.push(out);cache.set(key,out)
         break
       }catch(e){
         if(!(e instanceof MeshConflict)||pass>=rounds)throw e
         const msg='网格复检 · '+(pass+1)+' 次返工。'+meshReport(e.plan)+'。保持控制点位置，改用长边 '+(pass===0?14:8)+' 格。'
         job.say(msg);notes.push(msg);attempts++
       }
     }
   }
   assert(out?.deform,'网格动画未完成，未覆盖原工程。')
   const report=meshReport(out.deform)
   if(report||i<5)notes.push('网格复检 · '+c.name.slice(0,38)+'，'+out.deform.mesh.pins.length+' 个点，'+out.deform.count+' 帧，'+(report||'未检出翻折、挤压或越界')+'。')
   ops.push(meshOp(c,out,options))
 }
 for(const [s,ops] of tables){
    const changed=apply(audition(p,s),ops,'剪辑助手','网格动画',true).p
    seqs[seqs.indexOf(s)]=active(changed)
 }
 const msg=task.reset?'撤下 '+jobs.length+' 段网格动画，保留其他剪辑。':'网格动画 · '+jobs.length+' 段，复用 '+repeated+' 段，自动返工 '+attempts+' 次。可从「网格变形」调整控制点、硬度和姿势。'
 notes.push(msg);job.say(msg)
}
