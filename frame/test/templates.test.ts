import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {base,sample,timeline} from './util'
import {active,project,lengthOf,uid,makeClip,mainTrack,mediaBy,type Asset} from '../core/model'
import {validate} from '../core/edit'
import {type Choices,wordSlots,userSlots,autoPick,statusRecipe,captureRecipe,bindRecipe,checkRecipe,visuals,inks} from '../core/templates'
import {builtinRecipe,builtins} from '../core/template-styles'
import {archiveRecipe,listRecipes,saveRecipe,getRecipe,focusRecipe,previewRecipe,importRecipe,exportRecipe,useRecipe} from '../desktop/templates'
import {frame} from '../desktop/render'
import {Job,Jobs} from '../desktop/jobs'
import {Projects} from '../desktop/projects'
import {Media,probe} from '../desktop/media'
import {cfg,makeTemp,discardTemp} from '../desktop/system'
import {audit} from '../core/quality'
import {commitArt} from '../desktop/stage'
import {type Program,vector,pose} from '../core/stage'
async function test(){
 const media=await sample(),repo=new Projects(()=>{}),jobs=new Jobs(()=>{}),m=new Media(repo,jobs,()=>{})
 const job=()=>new Job('template','模板测试',()=>{})
 await repo.create({name:'复用模板 '+uid(),w:1280,h:720,fps:30})
 const root=await makeTemp()
 const p=()=>repo.require(),now=()=>active(p())
 const still=path.resolve(base,'../check-portraits/astronaut.png')
 const picture=await fs.stat(still).then(()=>probe(still)).catch(()=>media[2])
 const posters=path.resolve(base,'套版预览')
 await fs.mkdir(posters,{recursive:true})
 try{
  await repo.edit([{op:'import',media:media.concat(picture===media[2]?[]:[picture])}],'素材',1)
  const list=await listRecipes()
  assert.equal(list.items.filter(x=>x.builtin).length,builtins().length)
  for(const id of builtins()){
    const d=builtinRecipe(id)
    checkRecipe(JSON.parse(JSON.stringify(d)))
    const x=autoPick(d,[picture,media[3],media[0],media[1],media[2],media[4]],undefined,{ordered:true})
    const {errors,notes}=statusRecipe(d,x,p().media)
    console.log(id,d.title,inks(d),errors,notes)
    assert(!errors.length)
    const at=Math.round(lengthOf(d.seq)*(id==='trailer'?.77:id==='portrait'?.2:id==='chapter'?.44:.14))
    if(id==='portrait'||id==='diary'){
       const focus=await focusRecipe(p(),d,x,job())
       console.log('本机重新取景',focus)
       if(picture!==media[2])assert(Object.values(focus).length>0)
       for(const [key,v] of Object.entries(focus))x.picks[key].pan=v
    }
    const image=await previewRecipe(p(),d,x,at,job().signal)
    const bytes=Buffer.from(image.split(',')[1],'base64')
    await fs.writeFile(path.join(posters,id+'.jpg'),bytes)
    assert(bytes.length>1000)
    const old=now(),count=p().media.length
    const run=await useRecipe(repo,m,p(),id,[x],job())
    assert.equal(now().id,run.sequences[0]);assert.equal(now().name,d.title)
    validate(p())
    const report=audit(p())
    if(report.issues.length)console.log(report.issues.slice(0,3).map(x=>[x.name,x.detail]))
    assert(!report.issues.some(x=>x.kind==='block'))
    const current=await frame(p(),at,Math.min(470,880*Math.min(d.seq.w,d.seq.h)/Math.max(d.seq.w,d.seq.h)))
    console.log('预览 / 时间线',bytes.length,current.length)
    assert(current.length>1000)
    const snap=JSON.stringify(p())
    await repo.restore('undo')
    assert.equal(now().id,old.id);assert.equal(p().media.length,count)
    await repo.restore('redo')
    assert.equal(now().id,run.sequences[0])
  }
  const last=now()
  const opt={title:'商品 图文模板',description:'可替换内容',captions:'drop' as const}
  const res=await saveRecipe(p(),opt)
  const item=await getRecipe(res.item.id)
  assert.equal(userSlots(item).length,3)
  const file=await exportRecipe(res.item.id,root)
  const str=await fs.readFile(file,'utf8')
  for(const a of p().media){
     assert(!str.includes(a.path)&&!str.includes(a.hash)&&!str.includes(JSON.stringify(a.path)),'不外带绝对路径和指纹')
  }
  const fresh=await importRecipe(file)
  await archiveRecipe(fresh.id)
  await assert.rejects(()=>getRecipe(fresh.id))
  const next=autoPick(item,[media[4],picture,media[1]],undefined,{ordered:true})
  const c=wordSlots(item)[0]
  next.text[c.id]='帧序'
  const tone=inks(item).find(x=>x==='#e44930')!
  next.colors[tone]='#600d91'
  const before=JSON.stringify(item)
  assert(visuals(item,next).some(v=>v.figure?.fill==='#600d91'))
  const result=await useRecipe(repo,m,p(),res.item.id,[next,{...next,name:'第 2 版'}],job())
  assert.equal(result.sequences.length,2)
  assert.equal(wordSlots({...item,seq:now()})[0].text,'帧序')
  assert.equal(before,JSON.stringify(item))
  await assert.rejects(()=>useRecipe(repo,m,p(),res.item.id,[{...next,picks:{}}],job()))
  const invalid=path.join(root,'非法.zxtpl')
  await fs.writeFile(invalid,JSON.stringify({...item,filename:'x'}))
  await assert.rejects(()=>importRecipe(invalid))
  await archiveRecipe(res.item.id)
  const temp=project('配对验证')
  temp.media=[media[0]]
  const seq=active(temp),v=mainTrack(seq,'video'),a=mainTrack(seq,'audio')
  const vid=makeClip(media[0],0,30,{offset:1,len:100})
  v.clips.push(vid,makeClip(media[0],110,30,{offset:5,len:48}))
  a.clips.push({...vid,id:uid(),type:'audio',audioOnly:true})
  const one=captureRecipe(temp,{title:'配对'}).d
  assert.equal(userSlots(one).length,2)
  assert(userSlots(one)[0].audio)
  const pair=captureRecipe(temp,{title:'关联',group:true}).d
  assert.equal(userSlots(pair).length,1)
  const newPick=autoPick(pair,[picture,media[0]])
  assert.equal(Object.values(newPick.picks)[0].asset,media[0].id)
  const arr=bindRecipe(pair,temp,newPick)
  const bv=mainTrack(arr.s,'video'),ba=mainTrack(arr.s,'audio')
  assert.equal(bv.clips[0].offset,ba.clips[0].offset)
  assert.equal(bv.clips[1].offset-bv.clips[0].offset,4)
  const q=structuredClone(newPick)
  Object.values(q.picks)[0].at=media[0].duration-.001;Object.values(q.picks)[0].align='custom'
  assert(statusRecipe(pair,q,temp.media).errors.length>0)
  const a0=await saveRecipe(p(),{title:'文字脱敏',titles:false})
  const blank=await getRecipe(a0.item.id)
  assert(wordSlots(blank).every(v=>v.text?.startsWith('标题')))
  await archiveRecipe(a0.item.id)
  const pg:Program={version:1,w:384,h:216,frames:30,fps:30,name:'测试旋转',layers:[vector(30,'star',{w:200,h:200,colors:['#ad4400'],keys:[pose(),pose(29,{rot:60})]})]}
  await commitArt(repo,m,p(),{program:pg,start:0},job())
  const a1=await saveRecipe(p(),{title:'图形复用'})
  const multi=await getRecipe(a1.item.id)
  const u=autoPick(multi,p().media.slice(0,6))
  u.colors['#ad4400']='#857c33'
  assert(visuals(multi,u).some(v=>v.art?.layers[0].colors[0]==='#857c33'))
  const preview=await previewRecipe(p(),multi,u,15,job().signal)
  assert(preview.length>2000)
  await useRecipe(repo,m,p(),a1.item.id,[u],job())
  assert(p().media.some(v=>v.art?.layers[0].colors[0]==='#857c33'))
  await archiveRecipe(a1.item.id)
  console.log('八套时间线、换片、预览、恢复、配对、隐私检查和图层改色通过。')
 }finally{await discardTemp(root)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
