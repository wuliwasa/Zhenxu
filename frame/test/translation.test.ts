import assert from 'node:assert/strict'
import {setup} from './util'
import {active,mainTrack,makeClip,uid} from '../core/model'
import {Projects} from '../desktop/projects'
import {translationRequest} from '../core/languages'
import {translatedVersion} from '../agent/translation'
import {Job} from '../desktop/jobs'
import {unload} from '../agent/brain'
async function main(){
 setup()
 assert.equal(translationRequest('把所有字幕做成中英双语')?.to,'en')
 assert.equal(translationRequest('英文字幕翻译成中文')?.to,'zh')
 const repo=new Projects(()=>{})
 await repo.create({name:'字幕翻译 '+uid(),w:640,h:360,fps:30})
 const p=()=>repo.require(),t=()=>mainTrack(active(p()),'text')
 const rows=['我叫林雨。','明天 8 点在车站见。','我们带 17 个箱子。','你能来吗？','后面的这一句锁定。']
 await repo.edit(rows.map((text,i)=>({op:'text',start:60*i,len:60,caption:true,text})),'文字',p().revision)
 await repo.edit([{op:'lock',id:t().clips.at(-1)!.id,value:true}],'锁定',p().revision,'test',true)
 const before=p()
 const job=()=>new Job('translate','翻译',e=>{if(e.logs.length)console.log(e.detail)})
 const {count,warnings}=await translatedVersion(repo,p(),{track:t().id,plan:{to:'en',dual:true,targetFirst:false,glossary:'林雨 = Lin Yu'}},job())
 const output=t().clips.map(x=>x.text!)
 console.log(output)
 assert.equal(count,4);assert.equal(warnings,0)
 assert(output.slice(0,-1).every((text,i)=>text.startsWith(rows[i]+'\n')&&/[a-zA-Z]/.test(text)))
 assert(output[2].split('\n')[1].includes('17'))
 assert.equal(output[4],rows[4])
 assert.equal(before.sequences[0].tracks[0].clips[0].text,rows[0])
 const restore=await translatedVersion(repo,p(),{track:t().id,selected:[t().clips[0].id,t().clips[1].id],plan:{to:'zh',dual:false,targetFirst:false}},job())
 assert.equal(restore.count,2);console.log(t().clips.map(x=>x.text))
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(unload)
