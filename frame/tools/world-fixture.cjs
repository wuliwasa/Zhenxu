
/** Procedural test grid and two-key animation. No external models. */
const {BoxGeometry}=require('three')
const {createCanvas}=require('@napi-rs/canvas')
module.exports=function fixture(modify){
 const canvas=createCanvas(64,64),c=canvas.getContext('2d')
 for(let y=0;y<4;y++)for(let x=0;x<4;x++){
    c.fillStyle=(x+y)%2?'#1e82bc':'#ffca24'
    c.fillRect(16*x,16*y,16,16)
 }
 const texture=canvas.toBuffer('image/png')
 const box=new BoxGeometry(2,1.6,1.2)
 const parts=[],bufferViews=[],accessors=[]
 let offset=0
 const part=(src)=>{
    const data=Buffer.from(src.buffer,src.byteOffset,src.byteLength)
    parts.push(data)
    bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})
    offset+=data.length
    if(offset%4){parts.push(Buffer.alloc(4-offset%4));offset+=4-offset%4}
    return bufferViews.length-1
 }
 const attr=(raw,type,count,min,max)=>{
    const bufferView=part(raw)
    accessors.push({bufferView,componentType:raw instanceof Uint16Array?5123:5126,count,type,min,max})
    return accessors.length-1
 }
 const POSITION=attr(box.attributes.position.array,'VEC3',24,[-1,-.8,-.6],[1,.8,.6])
 const NORMAL=attr(box.attributes.normal.array,'VEC3',24),TEXCOORD_0=attr(box.attributes.uv.array,'VEC2',24)
 const indices=attr(box.index.array,'SCALAR',36)
 const input=attr(new Float32Array([0,1]),'SCALAR',2,[0],[1])
 const output=attr(new Float32Array([0,0,0,1,0,Math.SQRT1_2,0,Math.SQRT1_2]),'VEC4',2)
 const images=[{mimeType:'image/png',bufferView:part(texture)}]
 const json={asset:{version:'2.0',generator:'zx-tests'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,name:'标定体'}],
   meshes:[{primitives:[{attributes:{POSITION,NORMAL,TEXCOORD_0},indices,material:0}]}],
   materials:[{pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:.62,baseColorTexture:{index:0}}}],
   animations:[{name:'向右旋转',samplers:[{input,output,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:0,path:'rotation'}}]}],
   textures:[{source:0}],images,accessors,bufferViews,buffers:[{byteLength:offset}]}
 modify?.(json)
 const raw=Buffer.from(JSON.stringify(json)),meta=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)])
 const head=Buffer.alloc(20),bh=Buffer.alloc(8)
 head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+meta.length+offset,8)
 head.writeUInt32LE(meta.length,12);head.write('JSON',16)
 bh.writeUInt32LE(offset,0);bh.write('BIN',4)
 return Buffer.concat([head,meta,bh,...parts])
}
