import assert from 'node:assert/strict'
import {sample} from './util'
import {active,mainTrack,makeClip,project,track,JobSpec} from '../core/model'
import {versions} from '../agent/style'
import {planEdit,parseGoal} from '../agent/cutter'
import {eraseRequest} from '../agent/erase'
import {validate} from '../core/edit'

async function main(){
 const p=project('剪辑助手修改范围',960,540,25),s=active(p)
 p.media=await sample()
 const v=mainTrack(s,'video'),c=makeClip(p.media[0],0,25,{len:100}),d=makeClip(p.media[0],100,25,{len:100,offset:5})
 v.clips=[c,d]
 d.effects=[{kind:'vignette',amount:.34,mix:.2},{kind:'grain',amount:.4}]
 d.mask.shape='ellipse'
 const t=track('text','对白')
 s.tracks.unshift(t)
 t.clips=[makeClip(undefined,0,25,{caption:true,text:'第一句',len:50}),makeClip(undefined,111,25,{text:'标题',len:15}),makeClip(undefined,130,25,{caption:true,text:'第二句',len:50})]
 validate(p)
 const goal=(prompt:string,custom:Partial<JobSpec>={})=>parseGoal({prompt,mode:'auto',ids:[],selected:[d.id],frame:120,...custom},s)
 const change=async(prompt:string,custom?:Partial<JobSpec>)=>{
   const g=goal(prompt,custom);assert.equal(g.mode,'edit',prompt)
   const q=await planEdit(p,g)
   validate({...p,active:q.s.id,sequences:[q.s]})
   const list=mainTrack(q.s,'video').clips
   return {...q,list,c:list[1],words:q.s.tracks[0].clips}
 }
 for(const prompt of ['删除特效','删除选中片段的特效','删掉所有特效','清空特效','移除全部特效','去掉特效']){
   const q=await change(prompt)
   assert.equal(q.list.length,2,prompt);assert.deepEqual(q.c.effects,[],prompt)
 }
 for(const prompt of ['删除标题','删除字幕','移除选中的暗角','移除蒙版','去掉蒙版','删除滤镜','删除选中片段的蒙版','移除胶片颗粒','关闭降噪']){
   assert.equal(eraseRequest(prompt),undefined,prompt)
   assert.equal((await change(prompt)).list.length,2,prompt)
 }
 assert.deepEqual((await change('移除暗角')).c.effects,[d.effects[1]])
 assert.equal((await change('删除选中片段的蒙版')).c.mask.shape,'none')
 assert.deepEqual((await change('删除标题')).words.map(c=>c.text),['第一句','第二句'])
 assert.deepEqual((await change('移除字幕')).words.map(c=>c.text),['第一句','标题'])
 assert.deepEqual((await change('移除全部字幕')).words.map(c=>c.text),['标题'])
 for(const prompt of ['删除选中片段','删除第二个镜头','删掉第2段','删除','把选中的片段删除']){
   const q=await change(prompt)
   assert.equal(q.list.length,1,prompt);assert.equal(q.list[0].offset,0)
 }
 for(const prompt of ['删除前2秒的特效','删除标记','取消关键帧','删除选中镜头中的瑕疵','别删除第二段','禁止删除片段','移除片段里的噪声','删除全部效果动画']){
   assert.equal(eraseRequest(prompt),undefined,prompt)
   await assert.rejects(()=>planEdit(p,goal(prompt)))
 }
 assert.equal((await change('去掉开头2秒')).c.len,50)
 assert.equal((await change('剪掉最后5帧')).c.len,95)
 assert.equal((await change('给选中片段的暗角设置逐渐增强')).c.effects![0].keys?.[1].v,1)
 const u=(await change('暗角闪现')).c.effects![0]
 assert.equal(u.amount,.34);assert.equal(u.mix,.2);assert.deepEqual(u.keys?.map(x=>x.v),[0,1,0])
 const test=goal('选中片段跟随主体，横竖版')
 const draft=await planEdit(p,test),pair=versions(p,[draft.s],test,[],draft.picked)
 assert.equal(pair.length,2)
 for(const q of pair)assert.deepEqual(mainTrack(q,'video').clips.map(c=>draft.picked.has(c.id)),[false,true])
 assert.equal(v.clips.length,2);assert.equal(d.effects.length,2);assert.equal(t.clips.length,3)
 console.log('删除和否定句保护、标题与字幕、效果动画、横竖版选区通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
