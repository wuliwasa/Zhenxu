import {sample} from './util'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import {templateCommand,recipeNames} from '../core/template-command'
import {builtins,builtinRecipe} from '../core/template-styles'
import {type JobSpec,active,uid,lengthOf} from '../core/model'
import {orderPreview,runAgent} from '../agent/director'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media,probe} from '../desktop/media'
import {archiveRecipe,saveRecipe} from '../desktop/templates'
import {validate} from '../core/edit'
async function main(){
 for(const id of builtins()){
    const title=recipeNames[id]
    assert.equal(builtinRecipe(id).title,title)
    for(const prompt of ['使用「'+title+'」模板','套用模板“'+title+'”','使用'+title+'模板','按模板'+title]){
       assert.equal(templateCommand(prompt)?.id,id,prompt)
    }
 }
 for(const denied of ['标题改为「使用人物访谈模板」','不要用竖屏模板','别用模板“电影预告”','不要删除标题，别用「产品画册」模板'])assert(!templateCommand(denied),denied)
 const list=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),media=new Media(repo,jobs,()=>{})
 await repo.create({name:'Agent套版 '+uid(),w:1080,h:1920,fps:30})
 const run=async(prompt:string,opts:Partial<JobSpec>={})=>{
    const spec:JobSpec={prompt,ids:[],mode:'auto',captions:false,export:false,useAI:false,...opts}
    const parsed=orderPreview(repo.require(),spec)
    console.log(parsed.summary,parsed.notes)
    assert(parsed.modeLabel.startsWith('模板'))
    const r=await runAgent(repo,media,spec,{language:'en',maxFrames:8},new Job('agent','套版任务',()=>{}))
    console.log(r.message,r.notes.slice(0,5));validate(repo.require())
    return r
 }
 const seq=()=>active(repo.require()),clips=()=>seq().tracks.flatMap(t=>t.clips)
 const t=await run('套用章节标题模板，标题改为「停止时钟」，章节名改为「剪辑测试」，强调色换成 #f03d20，复检并导出',{export:true})
 assert.equal(lengthOf(seq()),120)
 assert(clips().find(c=>c.text==='停止时钟'))
 assert(clips().find(c=>c.text==='剪辑测试'&&c.style?.fill==='#f03d20'))
 assert(t.file.endsWith('.mp4'))
 assert.equal(t.report.frames,120)
 assert(t.snapshot&&JSON.parse((await fs.readFile(t.snapshot,'utf8')).replace(/^\ufeff/,'')).media)
 const local=await saveRecipe(repo.require(),{title:'立春'+uid()})
 const request='使用模板「'+local.item.title+'」，第1条文字改为「一号」'
 await assert.rejects(()=>run(request,{externalRequest:true}),/外部/)
 await run(request)
 assert(clips().find(c=>c.text==='一号'))
 await archiveRecipe(local.item.id)
 await repo.edit([{op:'import',media:list}],'素材',repo.require().revision)
 await run('用人物访谈模板，姓名写「陈远」，身份改成「制片人」，识别对白字幕。',{captions:true,ids:[list[0].id]})
 assert(clips().find(c=>c.text==='陈远'))
 assert(clips().find(c=>c.text==='制片人'))
 assert(clips().find(c=>c.caption))
 assert(clips().some(c=>c.asset===list[0].id))
 await assert.rejects(()=>run('套用双画面对照模板',{ids:[list[2].id]}),/允许复用/)
 await run('用「双画面对照」模板，允许复用，左标注「完成」，右标注「原片」。',{ids:[list[2].id],externalRequest:true})
 assert.equal(clips().filter(c=>c.asset===list[2].id).length,2)
 await run('套用双画面对照模板，左画面用「'+list[1].name+'」，右画面用「'+list[0].name+'」',{ids:[list[0].id,list[1].id]})
 assert.equal(seq().tracks.find(t=>t.name==='左侧')?.clips[0].asset,list[1].id)
 assert.equal(seq().tracks.find(t=>t.name==='右侧')?.clips[0].asset,list[0].id)
 await assert.rejects(()=>run('套用章节标题模板',{useCloud:true}),/本机/)
}
main().catch(e=>{console.error(e);process.exitCode=1})
