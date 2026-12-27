import type {MeshSolver} from '../core/mesh-solver'
export type SurfaceSource=HTMLVideoElement|HTMLImageElement|HTMLCanvasElement
type Geometry=Pick<MeshSolver,'rest'|'indices'>
export type Surface={
 upload:(v:SurfaceSource)=>void
 paint:(g:Geometry,p:Float32Array,w:number,h:number)=>void
 dispose:()=>void
}
function size(c:HTMLCanvasElement,w:number,h:number){
 if(w!==c.width)c.width=w
 if(h!==c.height)c.height=h
}
export function gpuSurface(canvas:HTMLCanvasElement):Surface{
 const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,premultipliedAlpha:true,preserveDrawingBuffer:true})
 if(!gl)throw Error('请切换为兼容预览')
 const program=gl.createProgram()!
 function shader(type:number,code:string){
    const x=gl!.createShader(type)!
    gl!.shaderSource(x,code);gl!.compileShader(x)
    if(!gl!.getShaderParameter(x,gl!.COMPILE_STATUS))throw Error('网格预览编译失败')
    gl!.attachShader(program,x);gl!.deleteShader(x)
 }
 shader(gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec2 rest;
 layout(location=1) in vec2 position;
 out vec2 uv;
 void main(){
    uv=rest;
    gl_Position=vec4(position.x*2.0-1.0,1.0-2.0*position.y,0.0,1.0);
 }`)
 shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float;
 uniform sampler2D source;
 in vec2 uv;
 out vec4 pixel;
 void main(){pixel=texture(source,uv);}`)
 gl.linkProgram(program)
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('网格着色器不可用')
 gl.useProgram(program)
 const texture=gl.createTexture()
 gl.bindTexture(gl.TEXTURE_2D,texture)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE)
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
 gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
 gl.disable(gl.BLEND);gl.disable(gl.CULL_FACE);gl.disable(gl.DITHER)
 const rest=gl.createBuffer(),posed=gl.createBuffer(),order=gl.createBuffer()
 for(const [index,b] of [rest,posed].entries()){
    gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(index)
    gl.vertexAttribPointer(index,2,gl.FLOAT,false,0,0)
 }
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,order)
 gl.clearColor(0,0,0,0)
 let uploaded:Geometry|undefined,ready=false
 return {
   upload(v){
     gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,v)
     if(gl.getError()!==gl.NO_ERROR)throw Error('画面纹理超出显卡限制')
     ready=true
   },
   paint(g,p,w,h){
     if(!ready)return
     if(gl.isContextLost())throw Error('显卡预览已中断')
     size(canvas,w,h);gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT)
     if(g!==uploaded){
       gl.bindBuffer(gl.ARRAY_BUFFER,rest);gl.bufferData(gl.ARRAY_BUFFER,g.rest,gl.STATIC_DRAW)
       gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,g.indices,gl.STATIC_DRAW)
       uploaded=g
     }
     gl.bindBuffer(gl.ARRAY_BUFFER,posed)
     gl.bufferData(gl.ARRAY_BUFFER,p,gl.DYNAMIC_DRAW)
     gl.drawElements(gl.TRIANGLES,g.indices.length,gl.UNSIGNED_SHORT,0)
   },
   dispose(){gl.deleteBuffer(rest);gl.deleteBuffer(posed);gl.deleteBuffer(order);gl.deleteTexture(texture);gl.deleteProgram(program);gl.getExtension('WEBGL_lose_context')?.loseContext()}
 }
}
/** Bounded single-frame fallback for machines with WebGL disabled. Use
 * pixel centre coverage, never per-triangle canvas clips (those leave seams). */
export function cpuSurface(canvas:HTMLCanvasElement):Surface{
 const ctx=canvas.getContext('2d')!,src=document.createElement('canvas')
 const row=src.getContext('2d',{willReadFrequently:true})!
 let image:ImageData|undefined
 return {
   upload(v){
     const w=v instanceof HTMLVideoElement?v.videoWidth:v instanceof HTMLImageElement?v.naturalWidth:v.width
     const h=v instanceof HTMLVideoElement?v.videoHeight:v instanceof HTMLImageElement?v.naturalHeight:v.height
     const k=Math.min(1,1152/Math.max(w,h)),x=Math.max(1,Math.round(w*k)),y=Math.max(1,Math.round(h*k))
     size(src,x,y);row.clearRect(0,0,x,y);row.drawImage(v,0,0,x,y);image=row.getImageData(0,0,x,y)
   },
   paint(g,p,w,h){
     if(!image)return
     const k=Math.min(1,1000/Math.max(w,h))
     w=Math.max(1,Math.round(w*k));h=Math.max(1,Math.round(h*k))
     size(canvas,w,h)
     const frame=ctx.createImageData(w,h),out=frame.data,tex=image.data,tw=image.width,th=image.height
     const {rest:r,indices:idx}=g
     for(let i=0;i<idx.length;i+=3){
       const a=idx[i]*2,b=idx[i+1]*2,c=idx[i+2]*2
       const x=p[a]*w-.5,y=p[a+1]*h-.5
       const l=p[b]*w-.5,m=p[b+1]*h-.5,n=p[c]*w-.5,q=p[c+1]*h-.5
       const det=(l-x)*(q-y)-(n-x)*(m-y)
       if(Math.abs(det)<1e-10)continue
       const x0=Math.max(0,Math.ceil(Math.min(x,l,n))),x1=Math.min(w-1,Math.floor(Math.max(x,l,n)))
       const y0=Math.max(0,Math.ceil(Math.min(y,m,q))),y1=Math.min(h-1,Math.floor(Math.max(y,m,q)))
       for(let j=y0;j<=y1;j++)for(let t=x0;t<=x1;t++){
          const s=((t-x)*(q-y)-(j-y)*(n-x))/det
          const v=((j-y)*(l-x)-(t-x)*(m-y))/det
          if(s< -1e-7||v< -1e-7||s+v>1.0000001)continue
          const tx=Math.max(0,Math.min(tw-1,((1-s-v)*r[a]+s*r[b]+v*r[c])*tw-.5))
          const ty=Math.max(0,Math.min(th-1,((1-s-v)*r[a+1]+s*r[b+1]+v*r[c+1])*th-.5))
          const u=tx|0,d=ty|0,du=tx-u,dy=ty-d
          const tl=(d*tw+u)*4,tr=u+1<tw?tl+4:tl,bl=d+1<th?tl+tw*4:tl,br=d+1<th?tr+tw*4:tr
          const A=tex[tl+3]*(1-du)*(1-dy),B=tex[tr+3]*du*(1-dy),C=tex[bl+3]*(1-du)*dy,D=tex[br+3]*du*dy,total=A+B+C+D
          const pos=(j*w+t)*4
          out[pos+3]=total
          for(let ch=0;ch<3;ch++)out[pos+ch]=total>0?(A*tex[tl+ch]+B*tex[tr+ch]+C*tex[bl+ch]+D*tex[br+ch])/total:0
       }
     }
     ctx.putImageData(frame,0,0)
   },
   dispose(){image=undefined}
 }
}
