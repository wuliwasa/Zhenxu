
import {assert} from './model'
import {modelLimit,type ModelRef} from './world'
/** Inspect a data-only binary scene before the renderer sees it. No external
 * URLs, extension callbacks, user shader source or supplemental files. */
export type GeoInfo={vertices:number;triangles:number;clips:string[];textures:number}
export const encapsulated=['KHR_materials_unlit','KHR_materials_clearcoat','KHR_materials_emissive_strength','KHR_materials_transmission','KHR_materials_volume','KHR_materials_specular','KHR_materials_ior','KHR_materials_iridescence','KHR_materials_sheen','KHR_materials_anisotropy','KHR_mesh_quantization','KHR_texture_transform','KHR_lights_punctual','KHR_materials_variants']
const integer=(x:any,a:number,b:number)=>Number.isSafeInteger(x)&&a<=x&&x<=b
function imageSize(src:Uint8Array,mime:string){
 const d=new DataView(src.buffer,src.byteOffset,src.byteLength)
 if(mime==='image/png'&&src.length>=24&&d.getUint32(0)===0x89504e47&&d.getUint32(12)===0x49484452)return [d.getUint32(16),d.getUint32(20)]
 if(mime==='image/jpeg'&&src.length>4&&d.getUint16(0)===0xffd8){
   for(let pos=2;pos+9<src.length;){
     if(src[pos]!==255)break
     if(src[pos+1]===255){pos++;continue}
     const id=src[pos+1],n=d.getUint16(pos+2)
     if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(id))return [d.getUint16(pos+7),d.getUint16(pos+5)]
     if(n<2||id===218||id===217)break
     pos+=2+n
   }
 }
 throw Error('GLB 仅支持内嵌、可辨认尺寸的 PNG 和 JPEG 贴图')
}
function dictionary(root:any){
 let nodes=0
 const visit=(v:any,depth:number)=>{
    assert(depth<=48&&++nodes<=600000,'模型数据结构过深或过大')
    if(v==null||typeof v!=='object')return
    for(const [k,a] of Object.entries(v)){
       assert(!['uri','url','__proto__','prototype','constructor','isObject3D','isMesh'].includes(k),'三维文件包含外部引用或特殊属性。请导出只含内嵌资源的 GLB。')
       if(k==='extensions'&&a&&typeof a==='object'){
          for(const e of Object.keys(a))assert(encapsulated.includes(e),'不支持此 GLB 扩展 · '+e.slice(0,64)+'。请导出未压缩的 glTF 2.0 二进制文件。')
       }
       visit(a,depth+1)
    }
 }
 visit(root,0)
}
function glb(src:Uint8Array):GeoInfo{
 const v=new DataView(src.buffer,src.byteOffset,src.byteLength)
 assert(src.length>=40&&v.getUint32(0,true)===0x46546c67&&v.getUint32(4,true)===2&&v.getUint32(8,true)===src.length,'请选择完整的 glTF 2.0 二进制模型')
 const len=v.getUint32(12,true),end=20+len
 assert(end+8<=src.length&&len<=12*1024*1024&&len%4===0&&v.getUint32(16,true)===0x4e4f534a&&v.getUint32(end+4,true)===0x004e4942&&end+8+v.getUint32(end,true)===src.length,'GLB 数据区不完整，或需要额外资源')
 const json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(src.subarray(20,end)))
 dictionary(json)
 const bin=src.subarray(end+8)
 assert(json.asset?.version==='2.0'&&json.buffers?.length===1&&integer(json.buffers[0].byteLength,1,bin.length),'请使用内嵌单一缓冲区的 GLB 2.0')
 const list=(k:string,max:number):any[]=>{
   const a=json[k]??[]
   assert(Array.isArray(a)&&a.length<=max,'模型项目过多 · '+k)
   return a
 }
 const views=list('bufferViews',20000),acc=list('accessors',25000),meshes=list('meshes',2500),nodes=list('nodes',5000),images=list('images',128),animations=list('animations',512)
 for(const ext of [...list('extensionsRequired',100),...list('extensionsUsed',100)])assert(encapsulated.includes(ext),'需要将 GLB 转为普通网格和内嵌 PNG 或 JPEG 贴图，暂不支持扩展 '+String(ext).slice(0,40))
 const resource=(i:number)=>{
    assert(integer(i,0,views.length-1),'GLB 数据索引无效')
    const section=views[i]
    return bin.subarray(section.byteOffset||0,(section.byteOffset||0)+section.byteLength)
 }
 for(const s of views){
    assert(s.buffer===0&&integer(s.byteOffset??0,0,bin.length)&&integer(s.byteLength,1,bin.length-(s.byteOffset??0))&&(s.byteStride===undefined||integer(s.byteStride,4,252)),'GLB 数据区间无效')
 }
 const unit:Record<number,number>={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4},size:Record<string,number>={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}
 let data=0
 for(const a of acc){
    assert(a&&!a.sparse&&integer(a.bufferView,0,views.length-1)&&Object.hasOwn(unit,a.componentType)&&Object.hasOwn(size,a.type)&&integer(a.count,1,12000000),'GLB 使用不支持的数据类型、稀疏数据或过多顶点')
    const s=views[a.bufferView],w=unit[a.componentType]*size[a.type],stride=s.byteStride??w
    assert(stride>=w&&integer(a.byteOffset??0,0,s.byteLength-(a.count-1)*stride-w),'顶点或动画的数据长度不正确')
    data+=a.count*w
    assert(data<320*1024**2,'解包后的顶点数据过大')
 }
 let pixels=0
 for(const img of images){
    const [w,h]=imageSize(resource(img.bufferView),img.mimeType)
    pixels+=w*h
    assert(w>=1&&h>=1&&Math.max(w,h)<=8192&&pixels<=64*1024**2,'单张贴图最大 8192，合计最多约 6400 万像素')
 }
 const costs=meshes.map(m=>{
    let vertices=0,triangles=0
    assert(Array.isArray(m.primitives)&&m.primitives.length&&m.primitives.length<=1024,'GLB 网格分组过多')
    for(const p of m.primitives){
      const a=acc[p.attributes?.POSITION],n=p.indices==null?a?.count:acc[p.indices]?.count
      assert(a&&a.type==='VEC3'&&a.count&&integer(n,1,12000000)&&[4,5,6].includes(p.mode??4),'当前支持三角形网格，请先移除线框、点云和空对象几何')
      vertices+=a.count;triangles+=p.mode===5||p.mode===6?n-2:Math.ceil(n/3)
    }
    return {vertices,triangles,draw:m.primitives.length}
 })
 let triangles=0,vertices=0,draw=0
 const children=new Set<number>()
 for(const node of nodes){
   if(node.mesh!=null){
     assert(integer(node.mesh,0,meshes.length-1),'网格编号不存在')
     const m=costs[node.mesh]
     vertices+=m.vertices;triangles+=m.triangles;draw+=m.draw
   }
   assert(node.children===undefined||Array.isArray(node.children),'模型层级数据异常')
   for(const i of node.children||[]){
     assert(integer(i,0,nodes.length-1)&&!children.has(i),'模型层级中存在重复子节点')
     children.add(i)
   }
 }
 assert(vertices>0&&triangles>0&&vertices<=4000000&&triangles<=2400000&&draw<=4000,'模型为空或过重，请减至 240 万个三角形和 4000 个网格组以内')
 const visited=new Set<number>()
 function walk(i:number,depth:number){
    assert(depth<128&&!visited.has(i),'模型层级过深或循环引用')
    visited.add(i)
    for(const c of nodes[i].children||[])walk(c,depth+1)
 }
 for(let i=0;i<nodes.length;i++)if(!children.has(i))walk(i,0)
 assert(visited.size===nodes.length,'模型节点之间循环引用')
 const scenes=list('scenes',64)
 assert(scenes.length&&integer(json.scene??0,0,scenes.length-1),'GLB 没有可用的默认场景')
 for(const scene of scenes){
    const roots=scene.nodes||[]
    assert(Array.isArray(roots)&&new Set(roots).size===roots.length&&roots.every(n=>integer(n,0,nodes.length-1)&&!children.has(n)),'请核对模型的根节点')
 }
 return {triangles,vertices,clips:animations.map((m,i)=>typeof m?.name==='string'&&m.name?m.name.slice(0,100):'动作 '+(i+1)),textures:images.length}
}
export function objText(src:Uint8Array){
 assert(src.byteLength<=64*1024*1024,'OBJ 文件最多 64 MB')
 return new TextDecoder('utf-8').decode(src).replace(/^(?:\s*)(?:mtllib|usemtl|call|csh|maplib|usemap)[ \t].*$/gmi,'')
}
function obj(src:Uint8Array){
 const text=objText(src)
 let triangles=0,vertices=0,groups=0,coordinates=0
 assert(!text.includes('\u0000'),'请选择文本格式 OBJ 模型')
 for(const line of text.split(/\r?\n/)){
   const v=line.trim()
   if(!v||v[0]==='#')continue
   assert(v.length<=65536,'单个 OBJ 面或名称过长')
   if(/^v(?:t|n)?\s/.test(v)){
      const a=v.split(/\s+/)
      if(a[0]==='v')vertices++
      assert(++coordinates<=4000000&&a.length>=3&&a.slice(1,a[0]==='vt'?3:4).every(x=>Number.isFinite(+x)&&Math.abs(+x)<1e12),'OBJ 顶点异常或过多')
   }else if(/^f\s/.test(v)){
      const args=v.split('#')[0].trim().split(/\s+/).slice(1)
      triangles+=args.length-2
      assert(args.length>=3&&args.length<=2048&&triangles<=800000,'OBJ 面过多或过大，请精简到 80 万个三角形以内')
      for(const part of args){
         const k=Number(part.split('/',1)[0])
         assert(integer(k,-vertices,vertices)&&k!==0,'OBJ 面引用了无效的顶点')
      }
   }else if(/^(?:g|o)\s/.test(v)){assert(++groups<4000,'OBJ 分组过多')}
   else if(!/^s\s/.test(v))throw Error('仅支持含顶点、法线和多边形面的 OBJ 文本')
 }
 assert(triangles&&vertices,'模型没有三角面')
 return {vertices,triangles,clips:[],textures:0}
}
export function examine(file:ModelRef,bytes:Uint8Array):GeoInfo{
 assert(bytes instanceof Uint8Array&&bytes.length===file.bytes&&bytes.length<=modelLimit,'三维模型与记录的文件大小不同')
 try{return file.kind==='glb'?glb(bytes):obj(bytes)}catch(e){
   if(e instanceof SyntaxError||e instanceof RangeError||e instanceof TypeError)throw Error('模型数据不完整，建议重新导出为 GLB 2.0 或 OBJ。')
   throw e
 }
}
