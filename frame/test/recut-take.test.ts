import assert from 'node:assert/strict'
import {statSync} from 'node:fs'
import path from 'node:path'
import {active,makeClip,lengthOf,project,uid,type Asset,type Sequence} from '../core/model'
import {buildRecut,type Change} from '../core/recut'
import type {RecutRequest} from '../core/recut-scope'
import type {Permission} from '../core/access'
import {Recuts} from '../desktop/recut'
import {Jobs} from '../desktop/jobs'
import type {Projects} from '../desktop/projects'

// The invitation only stats media. Use the test's own source files as
// harmless stand-ins, without creating projects or decoding a real video.
function asset(file:string,name:string,patch:Partial<Asset>={}):Asset{
 const location=path.resolve(__dirname,'..',file),info=statSync(location)
 return {id:uid(),hash:uid(),name,path:location,size:info.size,stamp:info.mtimeMs,
   kind:'video',w:640,h:360,duration:12,fps:30,audio:true,rate:48000,codec:'h264',acodec:'aac',...patch}
}

async function test(){
 const p=project('测试邀请',640,360,30),s=active(p)
 const a=asset('test/recut-take.test.ts','主画面'),b=asset('core/recut.ts','反应'),c=asset('desktop/recut.ts','环境')
 const hidden=asset('core/model.ts','不可透露的名字'),reference=asset('core/model.ts','参考',{reference:true})
 const offline=asset('core/model.ts','离线',{offline:true}),changed=asset('core/model.ts','变更',{changed:true})
 const music=asset('core/model.ts','配乐',{kind:'audio'}),photo=asset('core/model.ts','照片',{kind:'image',duration:0})
 p.media.push(a,b,c,hidden,reference,offline,changed,music,photo)
 const main=s.tracks[2],v=makeClip(a,15,s.fps,{len:140,offset:1.25,speed:1.5})
 main.clips.push(v)
 const original=structuredClone(p)
 const q:RecutRequest={project:p.id,sequence:p.active,revision:p.revision,ids:[v.id],range:[30,135],variant:0,prompt:'两个反应镜头',
  comments:[{from:30,to:58,frame:40,text:'看反应'},{from:90,to:135,frame:97,text:'交代环境'}]}
 const first:Change={kind:'take',id:v.id,from:30,to:58,offset:2,asset:b.id}
 const second:Change={kind:'take',id:v.id,from:94,to:120,offset:1,asset:c.id}
 const build=(request:RecutRequest,change:Change,ids?:string[])=>buildRecut(p,
    {request,changes:[change],notes:[],summary:'双镜头重剪',vision:false},ids?new Set(ids):undefined)
 assert.throws(()=>build(q,first),/alternatives/)
 assert.throws(()=>build(q,{...first,asset:music.id},[music.id]))
 assert.throws(()=>build(q,{...first,asset:photo.id,offset:0},[photo.id]))
 assert.throws(()=>build(q,{...first,asset:reference.id},[reference.id]))
 assert.throws(()=>build(q,{...first,asset:a.id},[a.id]))
 assert.throws(()=>build(q,{...first,offset:11.5},[b.id]),/长度/)
 assert.throws(()=>build({...q,source:b.id},second,[c.id]),/已指定/)
 assert.throws(()=>build({...q,source:b.id},{kind:'detail',id:v.id,from:30,to:58,x:50,y:50,strength:8}),/已指定/)
 assert.equal(build({...q,source:photo.id},{...first,asset:undefined,offset:0}).tracks[2].clips[0].asset,photo.id)
 const permission=():Permission=>({on:true,edit:true,words:true,frames:true,export:false,
   ids:[a,b,c,reference,offline,changed,music,photo].map(m=>m.id)})
 const jobs=new Jobs(()=>{})
 let job='',adopted:Sequence|undefined
 const repo={p,require:()=>p,epoch:2,edit:async(ops:{sequences:Sequence[]}[])=>{
   adopted=ops[0].sequences[0];return {revision:p.revision+1}
 }} as unknown as Projects
 const recuts=new Recuts(repo,jobs,(_,id)=>job=id)
 const invite=(perm:Permission,request=q)=>recuts.offer(request,perm,()=>true)
 const info=(ticket:string)=>{
   const ctx=recuts.propose({ticket})
   assert('targets' in ctx&&ctx.targets)
   return ctx
 }
 const send=(ticket:string,...changes:Change[])=>recuts.propose({ticket,changes})
 const finish=async(state='done')=>{
   for(let i=0;i<120&&jobs.busy;i++)await new Promise(r=>setTimeout(r,10))
   const j=jobs.all.get(job)
   assert.equal(j?.state.state,state,j?.state.detail)
 }
 assert.throws(()=>invite({...permission(),words:false}))
 assert.throws(()=>invite({...permission(),edit:false}))
 assert.throws(()=>invite({...permission(),ids:[b.id]}))
 assert.throws(()=>invite({...permission(),ids:[a.id]},{...q,source:b.id}))
 const scoped=invite({...permission(),frames:false})
 assert(!scoped.text.includes('zx_contact'))
 const scope=info(scoped.key)
 assert(!scope.canPreview&&!scope.alternatives?.length)
 assert(!('offset' in scope.targets![0]))
 assert.throws(()=>send(scoped.key,first))
 const pinned=invite({...permission(),frames:false},{...q,source:b.id})
 const pin=info(pinned.key)
 assert.equal(pin.source?.id,b.id)
 assert(!pin.source?.name&&!pin.alternatives?.length)
 assert.throws(()=>send(pinned.key,second))
 send(pinned.key,{...first,asset:undefined})
 await finish()
 assert.equal(recuts.preview(job).seq.tracks[2].clips[0].asset,b.id)
 recuts.withdraw(pinned.key)
 const grant=permission(),ticket=invite(grant)
 assert(ticket.text.includes('zx_frame')&&ticket.text.includes('zx_contact')&&ticket.text.includes('comments'))
 grant.ids.push(hidden.id)
 const context=info(ticket.key),target=context.targets![0]
 assert(context.canPreview)
 assert.deepEqual(context.alternatives?.map(m=>m.id),[b.id,c.id])
 for(const danger of [hidden.name,hidden.id,a.path,b.path,c.path])assert(!JSON.stringify(context).includes(danger))
 assert.deepEqual([target.start,target.offset,target.speed],[15,1.25,1.5])
 assert.deepEqual(target.windows,[[30,58],[90,135]])
 assert.deepEqual(context.comments,q.comments)
 for(const asset of [hidden.id,offline.id,changed.id,reference.id,music.id,photo.id,undefined,'other'])
   assert.throws(()=>send(ticket.key,{...first,asset}))
 assert.throws(()=>send(ticket.key,{...first,from:52,to:100}),/意见/)
 assert.throws(()=>send(ticket.key,{...first,from:59,to:64}),/意见/)
 assert.throws(()=>send(ticket.key,{...first,from:27}))
 assert.throws(()=>send(ticket.key,{...first,offset:-1}))
 assert.throws(()=>send(ticket.key,first,first),/重叠/)
 send(ticket.key,first,second)
 await finish()
 const candidate=recuts.preview(job).seq
 assert.equal(lengthOf(candidate),lengthOf(s))
 assert.deepEqual(candidate.tracks[2].clips.map(d=>[d.start,d.len,d.asset,d.offset,d.muted]),
   [[30,28,b.id,2,true],[94,26,c.id,1,true]])
 assert.deepEqual({...candidate.tracks[3].clips[0],id:v.id},v)
 assert.deepEqual(p,original)
 assert.throws(()=>recuts.preview(job,[]))
 assert.throws(()=>recuts.preview(job,[5]))
 assert.deepEqual(recuts.preview(job,[0]).seq.tracks[2].clips.map(c=>c.asset),[b.id])
 assert.deepEqual(recuts.preview(job,[1]).seq.tracks[2].clips.map(c=>c.asset),[c.id])
 assert.equal(recuts.preview(job,[0,1]).seq.tracks[2].clips.length,2)
 grant.ids=grant.ids.filter(id=>id!==c.id)
 await assert.rejects(recuts.adopt(job),/连接/)
 assert(!adopted)
 const disk=invite(permission())
 send(disk.key,first,second);await finish()
 const stamp=c.stamp
 c.stamp=stamp-3000
 await assert.rejects(recuts.adopt(job),/磁盘/)
 assert(!adopted)
 const stale=invite(permission())
 send(stale.key,second);await finish('error')
 assert.throws(()=>recuts.preview(job))
 c.stamp=stamp
 const valid=invite(permission())
 send(valid.key,first,second);await finish()
 const pending=recuts.preview(job)
 await recuts.adopt(job)
 assert.equal(adopted,pending.seq)
 assert.deepEqual(p,original)
 assert(!recuts.guarded)
 console.log('选区换镜复核通过 · 逐处换入、未授权隐藏、临时邀请、指定镜头、原声与区间、撤销授权和源文件变更')
}
test().catch(error=>{console.error(error);process.exitCode=1})
