import {setup} from './util'
import {Projects} from '../desktop/projects'
import {apply,validate} from '../core/edit'
import {active,findClip,uid,mediaBy,newKey} from '../core/model'
import {figure,figureSVG,shapes,type FigureKind,dimensionsOf} from '../core/figure'
import {commitFigure} from '../desktop/figure'
import assert from 'node:assert/strict'
async function main(){
 setup()
 const repo=new Projects(()=>{})
 await repo.create({name:'图形 '+uid(),w:640,h:360,fps:30})
 const p=()=>repo.require(),seq=()=>active(p()),opt={size:1024,start:5,len:60,scale:.5}
 for(const kind of Object.keys(shapes) as FigureKind[]){
  const d=figure(kind)
  const {ids}=await commitFigure(repo,p(),{...opt,figure:d})
  const c=findClip(seq(),ids[0])!.c,a=mediaBy(p(),c.asset)!
  assert.deepEqual(a.figure,d)
  const {w,h}=dimensionsOf(d,1024)
  assert.equal(a.w,w);assert.equal(a.h,h)
  assert(a.size>350)
  assert.equal(c.start,opt.start);assert.equal(c.len,opt.len)
  const key=newKey(c,59);key.opacity=.25
  await repo.edit([{op:'set',id:c.id,patch:{keys:[newKey(c,0),key]}}],'动画',p().revision)
  const next={...d,fill:'#3fe9a2',width:.022,gradient:true,dash:true}
  const updated=await commitFigure(repo,p(),{...opt,id:c.id,figure:next})
  assert.equal(c.id,updated.ids[0])
  const after=findClip(seq(),c.id)!.c
  assert.notEqual(after.asset,c.asset)
  assert.deepEqual(after.keys.at(-1),key)
  validate(p())
  const data=apply(p(),[{op:'speed',id:c.id,value:4}]).p
  const k=findClip(active(data),c.id)!.c
  assert.equal(k.keys.at(-1)!.f,k.len-1)
  assert.equal(k.keys.at(-1)!.opacity,.25)
 }
 assert.throws(()=>figureSVG({...figure(),fill:'<svg onload="1"/>'}))
 assert.throws(()=>figureSVG({...figure(),points:[[1,1],[0,NaN]]}))
 assert.throws(()=>apply(p(),[{op:'figure',asset:p().media[0]}]))
 console.log('图形',Object.keys(shapes).length,'种已栅格化，副本、参数、关键帧与校验通过')
}
main().catch(e=>{console.error(e);process.exitCode=1})
