
/* On-demand module shared by the interactive viewport and the local render
 * window. All geometry and images come from the supplied in-memory data. */
import * as T from 'three'
import {FilmSurface} from './plate-mesh'
import type {PlateFrame} from '../core/plates'
import {ParticleBatch} from './particles3d'
import {handoff} from '../core/field3d'
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {OBJLoader} from 'three/examples/jsm/loaders/OBJLoader.js'
import {clone as skeletonCopy} from 'three/examples/jsm/utils/SkeletonUtils.js'
import {examine,objText,type GeoInfo} from '../core/scene-model'
import {atPose,type World,type Thing,type Light3D,type Resources,type ModelRef,type CameraKey,type NodeKey,type Caption3D,type Surface3D} from '../core/world'
import {clamp} from '../core/model'
const rad=Math.PI/180
type V=T.Vector2
type Loop={points:V[];area:number;box:T.Box2;parent?:Loop;shape?:T.Shape;depth:number}
function inside(v:V,points:V[]){
 let result=false
 for(let i=0,j=points.length-1;i<points.length;j=i++){
   const a=points[i],b=points[j]
   if((a.y>v.y)!==(b.y>v.y)&&v.x<(b.x-a.x)*(v.y-a.y)/(b.y-a.y)+a.x)result=!result
 }
 return result
}
export function textContours(q:Caption3D){
 if(!q.paths)throw Error('文字轮廓尚未就绪')
 const shapes:T.Shape[]=[]
 for(const [i,raw] of q.paths.lines.entries()){
    const box=new T.Box2(),k=q.size/4096
    const rings:Loop[]=raw.map((part)=>{
       const points:V[]=[],bounds=new T.Box2()
       for(let j=0;j<part.length;j+=2){
          const p=new T.Vector2(part[j]*k,part[j+1]*k-i*q.size*q.leading)
          if(points.length&&points.at(-1)!.distanceToSquared(p)<1e-10)continue
          points.push(p);bounds.expandByPoint(p)
       }
       box.union(bounds)
       return {points,box:bounds,area:Math.abs(T.ShapeUtils.area(points)),depth:0}
    }).filter(t=>t.area>1e-6).sort((a,b)=>b.area-a.area)
    const offset=q.align==='left'?box.min.x:q.align==='right'?box.max.x:(box.min.x+box.max.x)*.5
    // Assign holes by nesting parity. CJK fonts do not all use the same
    // winding convention, and letters can contain more than one counter.
    for(const [j,r] of rings.entries()){
       for(let m=j-1;m>=0;m--){
          const a=rings[m]
          if(a.box.containsBox(r.box)&&inside(r.points[0],a.points)){
            r.parent=a;r.depth=a.depth+1;break
          }
       }
       const path=r.points.map(p=>new T.Vector2(p.x-offset,p.y))
       if(r.depth%2&&r.parent?.shape)r.parent.shape.holes.push(new T.Path(path))
       else{r.shape=new T.Shape(path);shapes.push(r.shape)}
    }
 }
 if(!shapes.length)throw Error('没有可绘制的文字轮廓，请更换字体')
 return shapes
}
function solid(d:Thing){
 const {w,h,d:depth}=d
 let geom:T.BufferGeometry
 switch(d.kind){
  case 'text':{
    const font=d.text!,bevel=Math.min(font.size*.04,depth*.38,font.bevel)
    geom=new T.ExtrudeGeometry(textContours(font),{depth:depth-bevel*2,steps:1,bevelEnabled:bevel>.001,bevelSegments:3,bevelSize:bevel,bevelThickness:bevel,curveSegments:2})
    geom.center()
    break
  }
  case 'brick':geom=d.round>0?new RoundedBoxGeometry(w,h,depth,6,Math.min(w/2,h/2,depth/2,d.round)):new T.BoxGeometry(w,h,depth);break
  case 'tube':geom=new T.CylinderGeometry(w/2,w/2,h,96,1);geom.scale(1,1,depth/w);break
  case 'cone':geom=new T.ConeGeometry(w/2,h,96,1);geom.scale(1,1,depth/w);break
  case 'crystal':geom=new T.IcosahedronGeometry(w/2,0);geom.scale(1,h/w,depth/w);break
  case 'plane':geom=new T.PlaneGeometry(w,h);break
  case 'torus':geom=new T.TorusGeometry(w/2,depth/2,36,148);break
  case 'knot':geom=new T.TorusKnotGeometry(w/2,depth/2,220,28);break
  default:geom=new T.SphereGeometry(w/2,76,44);break
 }
 return geom
}
function studioEnvironment(renderer:T.WebGLRenderer){
 const env=new T.Scene()
 // An original studio lighting environment. Softbox cards are deliberately
 // off-axis; different reflection bands describe the bevels in motion.
 const panel=(x:number,y:number,z:number,w:number,h:number,color:number,power:number)=>{
    const face=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(color).multiplyScalar(power),side:T.DoubleSide}))
    face.position.set(x,y,z);face.lookAt(0,0,0);env.add(face)
 }
 env.background=new T.Color(.085,.09,.105)
 panel(-4,4,3,4.3,4.8,0xfff4df,4.8)
 panel(4.2,1.8,.4,1.2,6,0xaed5ff,3.6)
 panel(.7,5,-2,5.8,1.6,0xf3faff,5)
 panel(-.6,-2.8,3,6,.7,0xffeed1,2.2)
 panel(0,-3.7,-4.5,6,5.2,0x83acc9,.68)
 panel(0,1,5,3.7,.43,0xfff3ec,2.7)
 panel(0,2.7,-4,8,1.3,0xffe6cc,2.7)
 const gen=new T.PMREMGenerator(renderer)
 const texture=gen.fromScene(env,.038,.1,25)
 gen.dispose();dispose(env,true)
 return texture
}
type Face=T.Mesh|T.Line|T.Points
const materials=(m:Face)=>Array.isArray(m.material)?m.material:[m.material]
function dispose(root:T.Object3D,geometry:boolean){
 const geos=new Set<T.BufferGeometry>(),materialsSet=new Set<T.Material>(),textures=new Set<T.Texture>()
 root.traverse(v=>{
   const m=v as Face
   if(m.geometry&&geometry)geos.add(m.geometry)
   if(m.material)for(const a of materials(m))if(a){
      materialsSet.add(a)
      if(geometry)for(const t of Object.values(a) as any[])if(t?.isTexture)textures.add(t)
   }
   if((v as T.SkinnedMesh).isSkinnedMesh)(v as T.SkinnedMesh).skeleton?.dispose()
 })
 geos.forEach(a=>a.dispose());materialsSet.forEach(a=>a.dispose())
 textures.forEach(a=>{a.dispose();const image=a.image as ImageBitmap|undefined;image?.close?.()})
}
type RawModel={group:T.Group;clips:T.AnimationClip[];info:GeoInfo}
async function unpack(file:ModelRef,bytes:Uint8Array):Promise<RawModel>{
 const info=examine(file,bytes)
 if(file.kind==='obj'){
    const m=new OBJLoader().parse(objText(bytes))
    m.traverse(a=>{
       if((a as T.Mesh).isMesh){
         const v=(a as T.Mesh).geometry.getAttribute('position')
         for(let i=0;i<v.count;i++)if(!Number.isFinite(v.getX(i)+v.getY(i)+v.getZ(i)))throw Error('OBJ 的几何坐标含无效数值')
       }
    })
    return {group:m,clips:[],info}
 }
 const manager=new T.LoadingManager()
 let missing=false
 manager.setURLModifier(v=>{if(!v.startsWith('blob:'))throw Error('三维合成只读取内嵌纹理');return v})
 manager.onError=()=>{missing=true}
 const loader=new GLTFLoader(manager)
 const data=bytes.buffer instanceof ArrayBuffer&&bytes.byteOffset===0&&bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:new Uint8Array(bytes).buffer
 const gltf=await loader.parseAsync(data,'')
 if(missing)throw Error('模型内嵌贴图解码失败。请确认贴图可用。')
 const remove:T.Object3D[]=[]
 gltf.scene.traverse(n=>{if((n as T.Light).isLight||(n as T.Camera).isCamera)remove.push(n)})
 for(const n of remove)n.removeFromParent()
 return {group:gltf.scene,clips:gltf.animations,info}
}
function paint(mat:T.MeshPhysicalMaterial,a:Surface3D,side:boolean){
 const color=side?a.edge:a.front
 mat.color.set(color);mat.emissive.set(color);mat.emissiveIntensity=a.glow
 mat.metalness=a.metal;mat.roughness=a.rough
 if(!!mat.clearcoat!==!!a.clear)mat.needsUpdate=true
 mat.clearcoat=a.clear;mat.clearcoatRoughness=a.rough*.38;mat.wireframe=a.wire
}
function keyOf(q:Thing){
 if(q.field)return JSON.stringify([q.kind,q.field.count,q.field.shape])
 return JSON.stringify([q.kind,q.w,q.h,q.d,q.round,q.text,q.file?.key,q.file?.paint,q.plate])
}
type Mat={m:T.Material;opacity:number;transparent:boolean;write:boolean}
type Entry={film?:FilmSurface;cloud?:ParticleBatch;base:T.Group;draw:T.Group;key:string;front?:T.MeshPhysicalMaterial;edge?:T.MeshPhysicalMaterial;faces:Face[];mats:Mat[];model?:RawModel;mixer?:T.AnimationMixer;action?:T.AnimationAction;clip?:number}
function object(q:Thing,model?:RawModel):Entry{
 const base=new T.Group(),draw=new T.Group(),key=keyOf(q)
 base.name=q.id;draw.name='local';base.add(draw)
 const r:Entry={base,draw,key,mats:[],faces:[]}
 if(q.kind==='empty')return r
 if(q.kind==='particles'){r.cloud=new ParticleBatch(draw,q);return r}
 if(q.plate){
    const film=r.film=new FilmSurface(q)
    const mesh=film.mesh
    draw.add(mesh);mesh.userData.zxThing=q.id;r.faces.push(mesh)
    r.mats.push({m:mesh.material,opacity:1,transparent:true,write:true})
    return r
 }
 const own=!model||q.file?.paint
 if(own)r.front=new T.MeshPhysicalMaterial({side:q.kind==='plane'||model?T.DoubleSide:T.FrontSide})
 if(model){
   r.model=model
   const group=skeletonCopy(model.group)
   const box=new T.Box3().setFromObject(group,true)
   const span=box.getSize(new T.Vector3())
   const unit=Math.max(span.x,span.y,span.z)
   if(!Number.isFinite(unit)||unit<1e-10)throw Error('模型没有可测量的几何尺寸')
   const center=box.getCenter(new T.Vector3())
   const anchor=new T.Group()
   anchor.add(group);anchor.position.copy(center).negate()
   draw.add(anchor);draw.scale.setScalar(q.h/unit)
   const copies=new Map<T.Material,T.Material>()
   group.traverse(z=>{
     const mesh=z as Face
     if(!mesh.material)return
     const mat=(v:T.Material)=>{
       if(r.front)return r.front
       if(!copies.has(v))copies.set(v,v.clone())
       return copies.get(v)!
     }
     mesh.material=Array.isArray(mesh.material)?mesh.material.map(mat):mat(mesh.material)
   })
   if(model.clips.length)r.mixer=new T.AnimationMixer(group)
 }else{
   if(q.kind==='text')r.edge=new T.MeshPhysicalMaterial()
   draw.add(new T.Mesh(solid(q),r.edge?[r.front!,r.edge]:r.front))
 }
 const set=new Set<T.Material>()
 draw.traverse(node=>{
   const m=node as Face
   m.userData.zxThing=q.id
   if(!m.material)return
   r.faces.push(m)
   for(const a of materials(m))if(!set.has(a)){set.add(a);r.mats.push({m:a,transparent:a.transparent,opacity:a.opacity,write:a.depthWrite})}
 })
 return r
}
function erase(entry:Entry){
 entry.cloud?.dispose()
 entry.base.removeFromParent()
 entry.action?.stop();entry.mixer?.stopAllAction()
 if(entry.mixer)entry.mixer.uncacheRoot(entry.mixer.getRoot() as T.Object3D)
 dispose(entry.draw,!entry.model)
}
function applyPose(q:Thing,r:Entry,at:number,tps:number,parentAlpha:number){
 const a=atPose(q.keys,at),alpha=clamp(a.opacity*parentAlpha,0,1)
 r.base.visible=!q.off&&at>=q.first&&at<q.last+1&&alpha>.0001
 if(!r.base.visible)return 0
 r.base.position.set(a.x,a.y,a.z)
 r.base.rotation.set(a.rx*rad,a.ry*rad,a.rz*rad,'YXZ')
 r.base.scale.setScalar(clamp(a.scale,.0001,100))
 if(r.mixer&&r.model?.clips.length){
   const ref=q.file!,id=ref.clip
   if(r.clip!==id){
     r.action?.stop();r.action=undefined;r.clip=id
     const clip=r.model.clips[id]
     if(clip){
       r.action=r.mixer.clipAction(clip)
       r.action.setLoop(T.LoopOnce,1);r.action.clampWhenFinished=true;r.action.play()
     }
   }
   const duration=r.action?.getClip().duration||0
   if(r.action&&duration>0){
      const t=(at-q.first)/tps*ref.rate+ref.offset
      r.action.paused=true
      r.action.time=ref.loop?((t%duration)+duration)%duration:clamp(t,0,duration)
      r.mixer.update(0)
   }
 }
 r.draw.visible=true
 if(r.film)r.film.paint(q)
 if(r.front)paint(r.front,q.material,false)
 if(r.edge)paint(r.edge,q.material,true)
 for(const {m,transparent,opacity,write} of r.mats){
    m.opacity=opacity*alpha;m.depthWrite=write&&alpha>.998
    const value=transparent||alpha<.9999
    if(m.transparent!==value){m.transparent=value;m.needsUpdate=true}
 }
 for(const m of r.faces){m.castShadow=q.cast&&alpha>.2;m.receiveShadow=q.receive}
 return alpha
}

type Emitter=T.SpotLight|T.DirectionalLight|T.PointLight
function lamp(q:Light3D):Emitter{
 const light=q.kind==='bulb'?new T.PointLight():q.kind==='direction'?new T.DirectionalLight():new T.SpotLight()
 light.name=q.id;light.userData.zxLamp=q.kind
 light.shadow.mapSize.setScalar(q.kind==='bulb'?512:1536)
 light.shadow.bias=-.00009;light.shadow.normalBias=.75;light.shadow.radius=2
 const c=light.shadow.camera
 c.near=1;c.far=100000
 if(c instanceof T.OrthographicCamera){
   c.left=c.bottom=-1280;c.right=c.top=1280;c.far=18000
 }
 c.updateProjectionMatrix()
 if(light instanceof T.SpotLight)light.penumbra=.48
 return light
}
function setLamp(q:Light3D,r:Emitter,at:number){
 const k=atPose(q.keys,at)
 r.visible=!q.off
 r.castShadow=q.shadow
 r.color.set(q.color);r.intensity=Math.max(0,k.intensity)*(r instanceof T.DirectionalLight?1:1e6)
 r.position.set(k.x,k.y,k.z)
 if(r instanceof T.SpotLight)r.angle=clamp(k.angle,2,89)*rad
 if('target' in r){
    r.target.position.set(k.tx,k.ty,k.tz)
    if(r instanceof T.DirectionalLight){
       const direction=r.position.sub(r.target.position)
       if(direction.lengthSq()<1e-10)direction.set(0,1,0)
       r.position.copy(direction.setLength(5600)).add(r.target.position)
    }
 }
}
function setLens(c:T.PerspectiveCamera,k:CameraKey,w:number,h:number,dx=0,dy=0){
 const lens=clamp(k.lens,8,320),distance=clamp(k.distance,15,80000)
 const target=new T.Vector3(k.x,k.y,k.z)
 const direction=new T.Vector3(0,0,distance).applyEuler(new T.Euler(-clamp(k.pitch,-89.9,89.9)*rad,k.yaw*rad,0,'YXZ'))
 c.fov=2*Math.atan(12/lens)/rad;c.aspect=w/h
 c.position.copy(target).add(direction);c.lookAt(target);c.rotateZ(k.roll*rad)
 if(dx||dy){
   const mul=h*lens/24/Math.max(1,k.focus||distance)
   c.translateX(dx);c.translateY(dy);c.setViewOffset(w,h,-dx*mul,dy*mul,w,h)
 }else c.clearViewOffset()
 c.updateMatrixWorld()
}
class Integrate{
 readonly shot:T.WebGLRenderTarget
 readonly sum:T.WebGLRenderTarget
 readonly view=new T.Scene()
 readonly ortho=new T.OrthographicCamera(-1,1,1,-1,.1,10)
 readonly quad:T.Mesh<T.PlaneGeometry,T.ShaderMaterial>
 readonly add:T.ShaderMaterial
 readonly output:T.ShaderMaterial
 constructor(w:number,h:number,msaa:number){
    this.shot=new T.WebGLRenderTarget(w,h,{samples:msaa,type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter,depthTexture:new T.DepthTexture(w,h,T.UnsignedIntType)})
    this.sum=new T.WebGLRenderTarget(w,h,{depthBuffer:false,type:T.HalfFloatType,generateMipmaps:false})
    const vertexShader=`varying vec2 pixel;
       void main(){pixel=uv;gl_Position=vec4(position.xy,0.,1.);}`
    this.add=new T.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader,toneMapped:false,
      transparent:true,premultipliedAlpha:true,blending:T.AdditiveBlending,uniforms:{im:{value:this.shot.texture},weight:{value:1},zbuf:{value:this.shot.depthTexture},lens:{value:new T.Vector4()},texel:{value:new T.Vector2()}},
      fragmentShader:`varying vec2 pixel;uniform sampler2D im;
        uniform float weight;uniform sampler2D zbuf;
        uniform vec4 lens;uniform vec2 texel;
        void main(){
           // Reconstruct each tap over its share of the aperture. The
           // circle of confusion is zero at focus, even for a wide iris.
           float z=texture2D(zbuf,pixel).x;
           float invZ=z>=1.?lens.z:(1.-z)/.75+z/180000.;
           float diameter=lens.x*abs(lens.y-invZ);
           vec4 sampleValue;
           if(diameter<1.01)sampleValue=textureLod(im,pixel,0.);
           else{
              float lod=log2(diameter);
              vec2 off=diameter*.43*texel;
              sampleValue=(textureLod(im,pixel+off,lod)+textureLod(im,pixel-off,lod)
                +textureLod(im,pixel+vec2(-off.x,off.y),lod)+textureLod(im,pixel+vec2(off.x,-off.y),lod))*.2
                +textureLod(im,pixel,lod)*.2;
           }
           gl_FragColor=sampleValue*weight;
        }`})
    this.output=new T.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader,blending:T.NoBlending,uniforms:{im:{value:this.sum.texture}},
       fragmentShader:`varying vec2 pixel;uniform sampler2D im;
       void main(){
          vec4 p=texture2D(im,pixel);
          gl_FragColor=vec4(p.rgb/max(.00001,p.a),clamp(p.a,0.,1.));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb*=gl_FragColor.a;
       }`})
    this.ortho.position.z=2
    this.quad=new T.Mesh(new T.PlaneGeometry(2,2),this.add)
    this.quad.frustumCulled=false
    this.view.add(this.quad)
 }
 start(r:T.WebGLRenderer,w:number,h:number,n:number){
    this.shot.setSize(w,h);this.sum.setSize(w,h)
    this.add.uniforms.weight.value=1/n
    r.setRenderTarget(this.sum);r.setClearColor(0,0);r.clear()
 }
 aperture(k:CameraKey,w:number,h:number,samples:number){
    const radius=Math.abs(k.iris)*h*clamp(k.lens,8,320)/24
    const distance=Math.max(15,k.distance)
    this.add.uniforms.lens.value.set(radius/Math.sqrt(samples)*.95,1/Math.max(1,k.focus||distance),1/distance,0)
    this.add.uniforms.texel.value.set(1/w,1/h)
 }
 transfer(r:T.WebGLRenderer,show=false){
    r.setRenderTarget(show?null:this.sum)
    this.quad.material=show?this.output:this.add
    r.render(this.view,this.ortho)
 }
 dispose(){
    this.output.dispose();this.add.dispose()
    this.quad.geometry.dispose();this.shot.dispose();this.sum.dispose()
 }
}
export class Viewport{
 private scene=new T.Scene()
 private camera=new T.PerspectiveCamera(45,16/9,.75,180000)
 private renderer:T.WebGLRenderer
 private environment:T.WebGLRenderTarget
 private hemi=new T.HemisphereLight(0xffffff,0xe4eaff,0)
 private solidFloor=new T.MeshStandardMaterial({roughness:.8})
 private shade=new T.ShadowMaterial({opacity:.34,transparent:true})
 private floor=new T.Mesh<T.PlaneGeometry,T.Material>(new T.PlaneGeometry(120000,120000),this.solidFloor)
 private objects=new Map<string,Entry>()
 private lights=new Map<string,Emitter>()
 private library=new Map<string,RawModel>()
 private integrator?:Integrate
 private gone=false
 private grid?:T.GridHelper
 private ready=0
 private disposed=false
 private lastError=''
 constructor(readonly canvas:HTMLCanvasElement){
   if(!canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:true,premultipliedAlpha:true,powerPreference:'high-performance'}))throw Error('无法打开 WebGL 2，请先启用图形加速，检查显卡驱动')
   const r=this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,preserveDrawingBuffer:true,premultipliedAlpha:true,powerPreference:'high-performance'})
   r.autoClear=false
   r.outputColorSpace=T.SRGBColorSpace
   r.toneMapping=T.ACESFilmicToneMapping
   r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap
   r.debug.onShaderError=(gl,program,a,b)=>{this.lastError='显卡无法编译当前材质，尝试减少灯光或更换材质。'+(gl.getProgramInfoLog(program)||gl.getShaderInfoLog(a)||gl.getShaderInfoLog(b)||'').slice(0,300)}
   this.environment=studioEnvironment(r)
   this.scene.environment=this.environment.texture
   this.floor.rotation.x=-Math.PI*.5;this.floor.receiveShadow=true
   this.scene.add(this.hemi,this.floor)
   this.canvas.addEventListener('webglcontextlost',this.lost)
 }
 private lost=()=>{this.gone=true}
 private ensure(){
    if(this.gone||this.disposed||this.renderer.getContext().isContextLost())throw Error('三维图形上下文已中断，请重新打开三维合成。')
    if(this.lastError){const msg=this.lastError;this.lastError='';throw Error(msg)}
 }
 async configure(d:World,files:Resources){
    this.ensure()
    const id=++this.ready
    const needed=new Set<string>()
    let faces=0,cost=0
    for(const n of d.nodes)if(n.kind==='model'&&n.file){
       const file=n.file,key=file.key
       needed.add(key)
       if(!this.library.has(key)){
         const bytes=files.get(key)
         if(!bytes)throw Error('请重新导入模型 · '+file.name)
         const model=await unpack(file,bytes)
         if(id!==this.ready||this.disposed){dispose(model.group,true);return false}
         this.library.set(key,model)
       }
       const a=this.library.get(key)!
       faces+=a.info.triangles;cost+=a.info.vertices
    }
    if(faces>4800000||cost>8000000)throw Error('导入模型总计最多 480 万个三角形和 800 万顶点，建议减面后使用')
    const byId=new Map(d.nodes.map(q=>[q.id,q]))
    for(const r of this.objects.values())r.base.removeFromParent()
    for(const [k,r] of this.objects){
       const q=byId.get(k)
       if(!q||r.key!==keyOf(q)){erase(r);this.objects.delete(k)}
    }
    for(const [k,r] of this.library)if(!needed.has(k)){dispose(r.group,true);this.library.delete(k)}
    for(const q of d.nodes)if(!this.objects.has(q.id))this.objects.set(q.id,object(q,q.file&&this.library.get(q.file.key)))
    for(const q of d.nodes){
       const parent=q.parent?this.objects.get(q.parent)?.base:this.scene
       if(!parent)throw Error('三维父节点不存在')
       parent.add(this.objects.get(q.id)!.base)
    }
    for(const q of d.nodes)if(q.field){
       const g=q.field.source?this.objects.get(q.field.source)?.faces[0]?.geometry:undefined
       this.objects.get(q.id)?.cloud?.prepare(q,d,g)
    }
    for(const [k,r] of this.lights)if(!d.lights.some(q=>q.id===k&&r.userData.zxLamp===q.kind)){
        if('target' in r)r.target.removeFromParent()
        r.removeFromParent();r.dispose();this.lights.delete(k)
    }
    for(const q of d.lights)if(!this.lights.has(q.id)){
        const r=lamp(q);this.lights.set(q.id,r);this.scene.add(r)
        if('target' in r)this.scene.add(r.target)
    }
    return true
 }
 plates({active,data}:{active:string[];data:PlateFrame[]}){
    for(const [id,row] of this.objects)if(row.film)row.film.update(active.includes(id),data.find(f=>f.id===id))
 }
 modelInfo(key:string){return this.library.get(key)?.info}
 private animate(d:World,frame:number){
    const alphas=new Map<string,number>()
    const visit=(q:Thing):number=>{
       const alpha=alphas.get(q.id)
       if(alpha!==undefined)return alpha
       const a=q.parent?visit(d.nodes.find(n=>n.id===q.parent)!):1
       const k=applyPose(q,this.objects.get(q.id)!,frame,d.fps,a)
       alphas.set(q.id,k);return k
    }
    d.nodes.forEach(visit)
    // Use only the drawable part for the crossfade. Keeping the transform
    // group alive lets a letter carry children even after the glyph fades.
    for(const q of d.nodes)if(q.field){
       let opacity=alphas.get(q.id)||0
       if(opacity<=.0001)continue
       const part=this.objects.get(q.id)!.cloud!
       const f=q.field
       const source=f.source&&d.nodes.find(it=>it.id===f.source)
       if(f.reveal&&source&&!source.locked&&!source.off){
          const other=this.objects.get(source.id)!
          const alpha=handoff(f,(frame-q.first)/d.fps)
          other.draw.visible=alpha>.0001
          if(alpha<.99999&&other.draw.visible){
            for(const {m} of other.mats){
                m.opacity*=alpha;m.depthWrite=false
                if(!m.transparent){m.transparent=true;m.needsUpdate=true}
            }
            for(const m of other.faces)m.castShadow=source.cast&&alpha>.48
          }
          opacity*=1-alpha
       }
       part.draw(q,d,frame,opacity)
    }
    for(const t of d.lights)setLamp(t,this.lights.get(t.id)!,frame)
 }

 draw(d:World,frame:number,w:number,h:number,final=false,guides=false){
    this.ensure()
    const r=this.renderer,c=this.camera,f=clamp(frame,0,d.frames-1)
    if(this.canvas.width!==w||this.canvas.height!==h)r.setSize(w,h,false)
    const key=atPose(d.camera,f)
    const samples=final&&(key.iris>0||d.shutter>0)?d.samples:1
    r.toneMappingExposure=d.exposure
    this.hemi.intensity=d.ambient;this.scene.environmentIntensity=d.studio
    this.solidFloor.color.set(d.floorColor)
    this.floor.visible=d.ground!=='off';this.floor.position.y=d.floor
    this.floor.material=d.ground==='shadow'?this.shade:this.solidFloor
    if(guides&&!this.grid){
       const grid=this.grid=new T.GridHelper(3600,36,0x59cfb0,0x8497aa)
       grid.material.transparent=true;grid.material.opacity=.5
       grid.material.depthWrite=false;this.scene.add(grid)
    }
    if(this.grid){this.grid.position.y=d.floor+1;this.grid.visible=guides}
    const integrate=samples>1
    if(integrate){
       if(!r.extensions.has('EXT_color_buffer_float'))throw Error('当前显卡不支持景深和快门多次采样，请切回 1 次采样。')
       this.integrator??=new Integrate(w,h,Math.min(2,r.capabilities.maxSamples))
       this.integrator.start(r,w,h,samples)
    }
    let calls=0,triangles=0
    for(let i=0;i<samples;i++){
       const t=clamp(f+((i+.5)/samples-.5)*d.shutter/360,0,d.frames-1)
       const k=t===f?key:atPose(d.camera,t)
       const radius=integrate?Math.sqrt((i+.5)/samples)*Math.max(0,k.iris):0
       const a=i*2.399963229728653
       setLens(c,k,w,h,radius*Math.cos(a),radius*Math.sin(a))
       this.animate(d,t)
       r.setRenderTarget(integrate?this.integrator!.shot:null)
       r.setClearColor(d.transparent?0:d.bg,d.transparent?0:1)
       r.clear()
       r.render(this.scene,c)
       calls+=r.info.render.calls;triangles+=r.info.render.triangles
       if(integrate){this.integrator!.aperture(k,w,h,samples);this.integrator!.transfer(r)}
    }
    if(integrate){
       this.integrator!.transfer(r,true)
       setLens(c,key,w,h)
       this.animate(d,f);this.scene.updateMatrixWorld()
    }
    this.ensure()
    return {calls,triangles:Math.round(triangles/samples),samples}
 }
 audit(d:World,frame:number){
    const w=Math.round(Math.min(312,312*d.w/d.h)),h=Math.round(Math.min(312,312*d.h/d.w))
    this.draw({...d,transparent:true,ground:'off'},frame,w,h)
    const gl=this.renderer.getContext(),data=new Uint8Array(w*h*4)
    gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
    let l=w,r=0,t=h,b=0,count=0,edges=0,lum=0
    for(let i=0;i<data.length;i+=4)if(data[i+3]>16){
       const x=(i>>2)%w,y=h-1-Math.floor((i>>2)/w)
       l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
       if(x===0||x===w-1||y===0||y===h-1)edges++
       lum+=(.213*data[i]+.715*data[i+1]+.072*data[i+2])/data[i+3]
       count++
    }
    return {frame,edges,coverage:count/w/h,brightness:count?lum/count:0,box:count?[l/w,t/h,(r+1)/w,(b+1)/h]:[]}
 }
 pick(x:number,y:number){
    const caster=new T.Raycaster(),meshes:Face[]=[]
    caster.setFromCamera(new T.Vector2(x*2-1,1-y*2),this.camera)
    for(const a of this.objects.values())if(a.base.visible)a.draw.traverseVisible(n=>{if((n as T.Mesh).isMesh&&!(n as T.InstancedMesh).isInstancedMesh)meshes.push(n as T.Mesh)})
    return caster.intersectObjects(meshes,false)[0]?.object.userData.zxThing as string|undefined
 }
 anchor(id:string){
    const b=this.objects.get(id)?.base
    if(!b?.visible)return
    const p=b.getWorldPosition(new T.Vector3()).project(this.camera)
    if(p.z>1||p.z< -1||!Number.isFinite(p.x+p.y))return
    return [(p.x+1)*.5,(1-p.y)*.5]
 }
 dragAxis(id:string){
    // Freeze the camera and local axes at pointer-down so the drag cannot
    // accumulate transforms across re-renders or orbiting parents.
    const cam=this.camera.clone(),q=this.objects.get(id)
    const point=q?q.base.getWorldPosition(new T.Vector3()):new T.Vector3()
    const plane=new T.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new T.Vector3()),point)
    const inv=q?.base.parent?.matrixWorld.clone().invert()||new T.Matrix4()
    const at=(x:number,y:number)=>{
       const ray=new T.Raycaster()
       ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),cam)
       return (ray.ray.intersectPlane(plane,new T.Vector3())||point.clone()).applyMatrix4(inv)
    }
    return (x:number,y:number,u:number,v:number)=>{
       const delta=at(u,v).sub(at(x,y))
       return {x:delta.x,y:delta.y,z:delta.z}
    }
 }
 dispose(){
    if(this.disposed)return
    this.disposed=true;this.ready++
    this.canvas.removeEventListener('webglcontextlost',this.lost)
    this.objects.forEach(erase);this.objects.clear()
    this.library.forEach(m=>dispose(m.group,true));this.library.clear()
    this.lights.forEach(t=>t.dispose());this.lights.clear()
    this.grid?.dispose();this.integrator?.dispose()
    this.floor.geometry.dispose();this.shade.dispose();this.solidFloor.dispose()
    this.environment.dispose()
    this.scene.clear();this.renderer.dispose()
    this.renderer.forceContextLoss()
 }
}
