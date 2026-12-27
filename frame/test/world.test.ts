
import assert from 'node:assert/strict'
import path from 'node:path'
import {promises as fs} from 'node:fs'
import {openFonts,matchFont,resolveFont} from '../core/fonts'
import {setup} from './util'
import {ff,run,makeTemp,discardTemp} from '../desktop/system'
import {probe} from '../desktop/media'
import {stampWorld,readWorld,withOutlines,glyphs,systemFonts,closeGlyphs} from '../desktop/world-data'
import {worldOps} from '../desktop/world'
import {atPose,shift3d,checkWorld,validThree,worldSize,patch3d,move3d,parents,key3d,cameraId,rescaleWorld,worldLimits,type ModelRef,type World} from '../core/world'
import {newThing,light3d,startWorld,pose3d} from '../core/world-kit'
import {examine} from '../core/scene-model'
import {primaryInput,project,makeClip,active,uid,mainTrack} from '../core/model'
import {validate,apply} from '../core/edit'
const fixture=require('../tools/world-fixture.cjs')
async function test(){
 setup()
 const folder=await makeTemp()
 try{
   const opts=[{family:'Microsoft YaHei',bold:false,italic:false,text:'日出\n08:08'},{family:'SimSun',bold:true,italic:false,text:'乾坤'}]
   const [a,b,fonts]=await Promise.all([glyphs(opts),glyphs(opts),systemFonts()])
   assert.deepEqual(a,b)
   assert(a[0].lines.length===2&&a[1].lines[0].length>1&&fonts.length>2)
   assert.throws(()=>glyphs([{...opts[0],text:'  '}]))
   const faces=openFonts.flatMap(f=>f.files.map(face=>({text:f.kind==='西文'?'A8':'光日',family:f.family,bold:face.weight===700,italic:false})))
   assert.equal(faces.length,16)
   const mixed=await glyphs([opts[0],...faces,opts[1]])
   assert.deepEqual(mixed[0],a[0]);assert.deepEqual(mixed.at(-1),a[1])
   for(const [i,f] of faces.entries()){
     assert.equal(mixed[i+1].family,f.family)
     assert(mixed[i+1].lines[0].length>=3)
     assert.equal(resolveFont(f.family),f.family)
     assert.equal(matchFont('使用'+f.family)?.family,f.family)
     if(f.bold)assert.notDeepEqual(mixed[i].lines,mixed[i+1].lines)
   }
   const [italic]=await glyphs([{...faces[0],text:'前框\n\nZX 50',italic:true}])
   assert.equal(italic.lines.length,3);assert.equal(italic.lines[1].length,0)
   assert.throws(()=>resolveFont('E:/test.ttf'))
   console.log('立体字混排 · 13 个开源字族、16 个字重文件、两种本机字体与多行斜体通过')
   const all=[]
   for(const [w,h] of [[1920,1080],[1080,1920],[720,720],[8192,4320]])for(let i=0;i<7;i++)for(const frames of [1,4,90]){
      const size=worldSize(w,h)
      const d=await withOutlines(startWorld(size.w,size.h,30000/1001,frames,i))
      checkWorld(d,true)
      checkWorld(rescaleWorld(d,1),true)
      checkWorld(rescaleWorld(d,18000),true)
      all.push(d)
   }
   const d=all[2]
   const root=d.nodes[0]
   const k=atPose(root.keys,44.5)
   assert.equal(k.ry,-7)
   const before=structuredClone(d)
   const changed=patch3d(d,root.id,45,{x:3})
   const next=move3d(changed,root.id,45,11)
   assert.equal(next.nodes[0].keys[1].x,3)
   assert.equal(next.nodes[0].keys[1].f,11)
   const offset=shift3d(next,root.id,11,{x:10,scale:2})
   assert.deepEqual(offset.nodes[0].keys.map(k=>k.x),[7,10,7])
   assert.deepEqual(offset.nodes[0].keys.map(k=>k.scale),[2,2,2])
   assert.equal(move3d(next,root.id,11,0),next)
   assert.equal(patch3d(next,cameraId,36,{lens:72}).camera[1].lens,72)
   assert.deepEqual(d,before)
   const lamp=light3d()
   const extra={...d,lights:[...d.lights,lamp]}
   assert.equal(patch3d(extra,lamp.id,5,{intensity:3}).lights.at(-1)!.keys[1].intensity,3)
   assert.equal(atPose([pose3d(0,{ease:'hold'}),pose3d(36,{rx:270})],35.99).rx,0)
   const child={...newThing('sphere',d.frames),parent:root.id}
   const grand={...newThing('empty',d.frames),parent:child.id}
   const mult={...d,nodes:[root,child,grand]}
   assert.equal(parents(mult,root.id).length,0)
   assert.throws(()=>checkWorld({...mult,nodes:[{...root,parent:grand.id},child,grand]}))
   assert.throws(()=>checkWorld({...mult,nodes:[child,grand]}))
   assert.throws(()=>checkWorld({...d,nodes:[root,root]}))
   assert.throws(()=>checkWorld({...mult,camera:[{...d.camera[0],distance:Infinity}]}))
   assert.throws(()=>checkWorld({...mult,camera:[{...d.camera[0],ease:[2,5]}]}))
   assert.throws(()=>checkWorld({...mult,lights:[light3d(),light3d(),light3d(),light3d()]}))
   assert(!validThree({world:startWorld(1920,1080,30,100),models:[]}))
   const obj=Buffer.from('mtllib ignored.mtl\nv 1 2 3\nv 0 0 0\nv 5 1 7\nf 1 2 3\n')
   const glb=fixture()
   const file=(src:Uint8Array,kind:ModelRef['kind']='glb'):ModelRef=>({kind,bytes:src.length,name:'模型.'+kind,paint:false,key:uid(),offset:0,rate:1,loop:true,clip:kind==='glb'?0:-1})
   const first=file(obj,'obj'),second=file(glb)
   assert.deepEqual(examine(second,glb),{triangles:12,vertices:24,clips:['向右旋转'],textures:1})
   assert.equal(examine(first,obj).triangles,1)
   for(const bytes of [fixture((q:any)=>q.images[0].uri='file:///image.png'),fixture((q:any)=>q.nodes[0].children=[0]),fixture((q:any)=>q.accessors[0].count=89999999),fixture((q:any)=>q.extensionsRequired=['KHR_draco_mesh_compression']),glb.subarray(0,50)]){
     assert.throws(()=>examine(file(bytes),bytes))
   }
   for(const text of ['v 1 2 3\nf 1 1 2','v 1 NaN 3\nf 1 1 1','v 1 2 3\nf 0 1 1','mtllib outside.mtl']){
      const bytes=Buffer.from(text)
      assert.throws(()=>examine(file(bytes,'obj'),bytes))
   }
   const world=await withOutlines(startWorld(320,180,30,3))
   world.nodes.push({...newThing('model',3),file:first},{...newThing('model',3),file:second},{...newThing('model',3),file:second})
   const raw=path.join(folder,"测试·编辑素材's.mov")
   await ff(['-f','lavfi','-i','color=size=320x180:rate=30:duration=0.1','-an','-pix_fmt','rgba','-c:v','png',raw])
   const models=await stampWorld(raw,world,new Map([[first.key,obj],[second.key,glb]]))
   const asset=await probe(raw)
   asset.world={world,models}
   assert(models.length===2&&validThree(asset.world)&&!primaryInput(asset)&&asset.alpha)
   const p=project('测试',320,180,30)
   p.media=[asset]
   const s=active(p),v=mainTrack(s,'video')
   assert.equal(worldOps(p,asset,0).length,2)
   const c=makeClip(asset,0,30)
   v.clips.push(c);validate(p)
   assert.equal(worldOps(p,asset,0,c.id).length,1)
   v.locked=true;assert.throws(()=>worldOps(p,asset,0,c.id));v.locked=false
   const bytes=await readWorld(asset)
   assert(glb.equals(bytes.get(second.key)!)&&obj.equals(bytes.get(first.key)!))
   const out=path.join(folder,'普通成片.mp4')
   await ff(['-i',raw,'-an','-c:v','libx264','-pix_fmt','yuv420p',out])
   const movie=await fs.readFile(out)
   assert(!movie.includes(glb)&&!movie.includes(obj))
   const b0=await fs.readFile(raw)
   b0[b0.length-5]^=33
   await fs.writeFile(raw,b0)
   await assert.rejects(()=>readWorld({...asset,stamp:0}),/离线|更改/)
   const st=await fs.stat(raw)
   await assert.rejects(()=>readWorld({...asset,stamp:st.mtimeMs}),/校验失败/)
   console.log('三维场景',all.length,'种组合 · 字体',fonts.length,'种，轮廓、父级、动作、模型校验、源文件内嵌与成片分离通过')
 }finally{closeGlyphs();await discardTemp(folder)}
}
test().catch(e=>{console.error(e);process.exitCode=1})
