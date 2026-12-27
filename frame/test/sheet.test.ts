import assert from 'node:assert/strict'
import {setup} from './util'
import {project,active,mainTrack,makeClip,seqClone,uid} from '../core/model'
import {sheetRows,splitCaption,mergeCaption,sheetTiming,batchSheet} from '../core/sheet'
import {apply,validate} from '../core/edit'
import {runAgent} from '../agent/director'
import {Projects} from '../desktop/projects'
import {Media} from '../desktop/media'
import {Job,Jobs} from '../desktop/jobs'
import {unload} from '../agent/brain'
async function main(){
 setup()
 const p=project('字幕批量'),s=active(p),t=mainTrack(s,'text')
 const a=makeClip(undefined,0,30,{caption:true,text:'今天是周一',len:60,cues:[{from:0,to:2,at:0,end:10},{from:2,to:5,at:28,end:60}],marks:[{from:3,to:5,fill:'#ffed90'}]})
 const b=makeClip(undefined,52,30,{caption:true,text:'今天',len:29})
 const c=makeClip(undefined,120,30,{caption:true,locked:true,text:'今天',len:38})
 t.clips=[a,b,c]
 let rows=sheetRows(t)
 const r=splitCaption(rows,a.id,2)
 assert.equal(r.rows[0].len,28);assert.equal(r.rows[1].marks?.[0].from,1)
 const run=(rows:any)=>apply(p,[{op:'cueSheet',track:t.id,rows}]).p
 assert.equal(mainTrack(active(run(r.rows)),'text').clips[1].text,'是周一')
 rows=mergeCaption(r.rows,a.id)
 assert.deepEqual(rows[0].cues,a.cues);assert.deepEqual(rows[0].marks,a.marks)
 const q=batchSheet(rows,'今天','replace','明天')
 assert.equal(q.changed,2);assert.equal(q.skipped,1)
 assert.throws(()=>batchSheet(rows,'','shift',-1))
 const y=batchSheet(q.rows,'','overlap','')
 assert.equal(y.changed,1);assert.equal(y.rows[0].len,52)
 assert.throws(()=>run(y.rows.slice(0,2)))
 const z=sheetTiming(y.rows,b.id,60,48)
 validate(run(z))
 assert.equal(z[2].text,'今天')
 const many=Array.from({length:15000},(_,i)=>({...a,id:'s'+i,start:i*60}))
 console.time('15000条全局替换')
 const batch=batchSheet(many,'周一','replace','周二')
 console.timeEnd('15000条全局替换');assert.equal(batch.changed,many.length)
 const repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'字幕助手 '+uid(),w:720,h:480,fps:30})
 const view=()=>mainTrack(active(repo.require()),'text').clips
 await repo.edit([{op:'text',start:0,len:60,caption:true,text:'明天 8 点在车站见。'},{op:'text',start:61,len:60,caption:true,text:'请给我 12 个。'}],'字幕',repo.require().revision)
 const j=new Job('agent','审稿',()=>{})
 const result=await runAgent(repo,media,{mode:'auto',prompt:'已有字幕做成中英双语，字幕逐词高亮，标红',ids:[],useAI:true,export:false},{maxFrames:3,language:'auto'},j)
 console.log(result.notes,view().map(c=>c.text))
 assert(view()[0].text?.includes('\n'));assert(view()[1].style?.light==='moving');assert.equal(view()[1].style?.accent,'#ff6269')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
