import assert from 'node:assert/strict'
import {active,end,lengthOf,mainTrack,frameAt,type JobSpec,type Project,uid,makeClip} from '../core/model'
import {apply,validate} from '../core/edit'
import {accents} from '../core/accent'
import {layerIntent,layerOptions,foleyFor,beats,selectBeats,onExisting,baseTrack} from '../agent/layer-plan'
import {cutaway,relevance,clearWindow,insertsFor} from '../agent/layer-inserts'
import {applyVotes} from '../agent/layer-cut'
import {separateOriginal,foleyPCM} from '../agent/layer-foley'
import {orderPreview,runAgent} from '../agent/director'
import {External} from '../desktop/external'
import {Journal} from '../desktop/journal'
import {Jobs,Job} from '../desktop/jobs'
import {Media} from '../desktop/media'
import {Projects} from '../desktop/projects'
import {timeline} from './util'
import {makeTemp,discardTemp} from '../desktop/system'

async function run(){
 const p=await timeline(),s=active(p),t=mainTrack(s,'video'),[a]=t.clips
 const original=structuredClone(p)
 for(const prompt of ['不要分层精剪','标题“多轨精剪”','把分层运镜快门角度改成 180','只做字幕'])assert(!layerIntent(prompt))
 assert(layerIntent('分层精剪，保留原声，突出动作。'))
 assert(!layerOptions('不要拟音，不要特效').foley)
 assert(!layerOptions('保留原声，不要特效').fx)
 assert(!layerOptions('声音不变').separate)
 assert(!layerOptions('分层精剪，动作漫剧，只做特写').fx)
 assert(!layerOptions('动作漫剧，不要特效，不用分屏，不要插镜').insert)
 assert(!layerOptions('仅用已有素材').stock)
 assert(!layerOptions('只在标记处做特写').foley&&layerOptions('只在标记处做特写').markersOnly)
 assert(!layerOptions('只要原声').foley)
 assert(onExisting('在当前时间线上分层精剪，按剧本突出重点',true,'auto'))
 assert(!onExisting('从素材组片，分层精剪',true,'auto'))
 assert(!foleyFor({...p.media[0],kind:'audio',name:'气流音乐BGM.mp3',duration:3}))
 const opt=layerOptions('分层精剪，动作漫剧')
 const first={op:'accent',id:a.id,start:7,len:16,kind:'push',x:51,y:33}
 for(const kind of Object.keys(accents)){
   const q=apply(p,[{...first,kind}],'外部','特写',false,true).p
   const shot=active(q).tracks.find(v=>!s.tracks.some(t=>t.id===v.id))!.clips[0]
   assert(shot.muted&&shot.keys.length>2&&shot.id!==a.id)
   if(kind==='panel')assert(active(q).tracks.some(t=>t.name==='分屏边线'&&t.clips.some(c=>c.group&&c.group===shot.group&&c.muted)))
   else assert(!shot.group)
   assert(Math.abs(frameAt(shot,12,s.fps)-frameAt(a,kind==='echo'?12-Math.min(7-a.start,Math.max(1,Math.round(s.fps*.08))):12,s.fps))<1e-10)
   assert.equal(lengthOf(active(q)),lengthOf(s));validate(q)
   assert.deepEqual(p,original)
 }
 for(const prop of [{kind:'toString'},{x:101},{len:0},{len:200},{start:-1},{path:'p'},{id:'$last'},{y:NaN}]){
   assert.throws(()=>apply(p,[first,{...first,...prop}],'外部','特写',false,true))
   assert.deepEqual(p,original)
 }
 t.locked=true;assert(!baseTrack(s));assert.throws(()=>apply(p,[first],'外部'));t.locked=false
 s.marks.push({id:uid(),frame:36,kind:'note',text:'命中'})
 const options=beats(s,t,a,p.media[0],{},opt)
 const chosen=selectBeats(s,options,opt)
 assert.equal(chosen[0].at,36)
 assert.equal(applyVotes(chosen,[{id:0,x:12,y:12,kind:'detail',why:'越界'},{id:1,kind:'pass',x:-10,y:8,why:'越界'}]),0)
 assert.equal(applyVotes(chosen,[{id:1,x:23,y:29,kind:'action',why:'目标动作'}]),1)
 assert.equal(chosen[0].x,23)
 const insert={...p.media[1],tag:'插镜 陆沉'}
 const beat={...chosen[0],why:'插镜 陆沉',kind:'mark' as const}
 assert(cutaway(insert)&&!cutaway({...insert,reference:true}))
 assert(relevance(insert,beat)>=12)
 assert(!relevance({...insert,hash:beat.a.hash},beat))
 assert(!relevance({...insert,tag:'插镜 其他人'},beat))
 const lo=clearWindow({profile:[[0,.9,'',0,true],[.5,.8,'',0,true],[1.3,.9,'',0,false],[2,.9,'',0,false],[2.9,.8,'',0,false]],rows:[{sec:1,n:1,kind:'cut',score:1,from:.94,to:1}],frames:90,start:0,stop:3},0,3,.78)
 assert(lo!=null&&lo>=1&&lo+.78<=3)
 assert.equal(clearWindow({profile:[[0,.7,'',0,true],[1,.9,'',0,true]],rows:[],frames:60,start:0,stop:2},0,2,.6),undefined)
 const testProject=structuredClone(p),editSeq=active(testProject)
 const main=mainTrack(editSeq,'video');main.clips=main.clips.slice(0,1)
 const old=structuredClone(main),used=new Set<string>()
 const alt=await insertsFor(editSeq,[beat],[insert],layerOptions('分层精剪，匹配反应镜头时插镜'),new Job('agent','匹配补镜',()=>{}),[],used)
 assert.equal(alt.size,1);assert(used.has(insert.id))
 assert(alt.get(beat)?.muted&&alt.get(beat)!.asset===insert.id)
 assert.deepEqual(main,old)
 validate(testProject)
 const top=s.tracks.find(x=>x.name==='叠加')!
 top.clips.push(makeClip(p.media[1],26,s.fps,{len:30}))
 assert(!beats(s,t,a,p.media[0],{},opt).some(b=>b.at>=26&&b.at<56))
 const test=structuredClone(s),base=mainTrack(test,'video')
 const extracted=separateOriginal(test,base,new Map(p.media.map(a=>[a.id,a])),new Set([a.id]))
 assert.equal(extracted?.clips.length,1)
 assert(base.clips[0].muted&&!extracted!.clips[0].muted)
 assert.equal(extracted!.clips[0].offset,a.offset)
 for(const kind of ['air','hit'] as const){
   const pcm=foleyPCM(kind)
   assert.equal(pcm.toString('ascii',0,4),'RIFF')
   assert.equal(pcm.readUInt32LE(40),pcm.length-44)
   assert.equal(pcm.readInt16LE(44),0);assert.equal(pcm.readInt16LE(pcm.length-2),0)
 }
 const dir=await makeTemp()
 try{
   const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
   await repo.create({name:'分层测试',w:640,h:360,fps:30,dir})
   const proj=()=>repo.require(),seq=()=>active(proj()),v=()=>mainTrack(seq(),'video')
   const source=p.media[0]
   await repo.edit([{op:'import',media:[source]},{op:'add',asset:source.id,start:0,len:146},{op:'marker',frame:34,text:'动作'},
    {op:'text',start:14,len:39,caption:true,text:'来不及了！'}],'底片',1)
   const initial=structuredClone(proj())
   const ext=new External(repo,jobs,()=>{throw Error('不委托')},()=>{})
   const perm:typeof ext.permission={on:true,edit:true,words:true,frames:false,export:false,ids:[source.id],directOnly:true}
   ext.permission=perm
   const request={project:initial.id,sequence:initial.active,revision:initial.revision,ops:[{...first,id:v().clips[0].id}]}
   const direct=(name:string)=>ext.execute(name,request,perm) as Promise<any>
   perm.words=false;await assert.rejects(direct('edit'),/授权/);perm.words=true
   assert.equal((await direct('simulate')).committed,false);assert.deepEqual(proj(),initial)
   const saved=await direct('edit');assert.equal(saved.revision,initial.revision+1)
   await ext.execute('undo',{revision:saved.revision},perm)
   const old=structuredClone(seq())
   const journal=repo.journal=new Journal(repo,{read:()=>({stills:false})})
   const spec=(prompt:string):JobSpec=>({mode:'auto',prompt,ids:[source.id],useAI:false,faceCheck:false,captions:false,export:false,repairs:0})
   const execute=async(prompt:string)=>{
      const req=spec(prompt),job=new Job('agent','精剪',()=>{}),writer=journal.begin(proj(),{title:req.prompt,source:'assistant'})!
      const result=await writer.wrap(()=>runAgent(repo,media,req,{language:'auto',maxFrames:4,fast:true},job),()=> 'done',job)
      return {result,writer}
   }
   const prompt='在当前时间线上分层精剪，动作漫剧，特写、分屏、拟音、强调字幕。'
   assert.equal(orderPreview(proj(),spec(prompt)).modeLabel,'分层精剪')
   assert.equal(orderPreview(proj(),spec(prompt)).mode,'edit')
   const {writer}=await execute(prompt)
   assert(!!writer.detail.steps.find(s=>s.title.includes('落点')))
   const edited=seq()
   assert.equal(lengthOf(edited),146);assert.equal(edited.tracks.flatMap(x=>x.clips).filter(c=>c.caption).length,1)
   assert(edited.tracks.some(t=>t.clips.some(c=>c.adjustment)))
   assert(edited.tracks.some(t=>t.name==='分屏特写'))
   assert(edited.tracks.some(t=>t.name==='动作留影'))
   assert(edited.tracks.some(t=>t.name==='同期原声'))
   assert(edited.tracks.some(t=>t.name==='对白强调'))
   assert(edited.tracks.filter(t=>t.name.includes('拟音')).length>=1)
   for(const t of edited.tracks)for(const c of t.clips)assert(end(c)<=146)
   assert.deepEqual(proj().sequences.find(x=>x.id===old.id),old)
   validate(proj())
   assert.throws(()=>orderPreview(proj(),{...spec('在当前时间线上分层精剪，只处理选中画面'),selected:[edited.tracks[0].clips[0].id]}),/选择/)
   const plain='从素材组片，分层精剪，保留原声，克制叙事，按素材顺序，不要拟音，不要特效，不要字幕。'
   assert.equal(orderPreview(proj(),spec(plain)).mode,'story')
   await execute(plain)
   assert(!seq().tracks.some(t=>t.name.includes('拟音')||t.clips.some(c=>c.adjustment)))
   assert(seq().tracks.some(t=>t.name==='细节特写'));validate(proj())
   console.log('分层实测',edited.tracks.map(t=>t.name+t.clips.length).join(' · '),writer.card.count+' 个回放节点，原片、时长、直剪、预演、撤销、独立组片已通过')
 }finally{await discardTemp(dir)}
}
run().catch(e=>{console.error(e);process.exitCode=1})
