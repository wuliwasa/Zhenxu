import {type Optic} from '../core/optics'
import {programBank} from '../core/optic-shader'
import {passes,uniforms,floatsPerPass} from '../core/light'
import type {Source} from './shader'
type Program={pr:WebGLProgram;data:WebGLUniformLocation}
type Layer={tex:WebGLTexture;fb:WebGLFramebuffer}
type Pair={buffers:Layer[];area:number}
export class OpticGL{
 private bank=programBank()
 private shaders=new Map<number,Program>()
 private scratch=new Map<string,Pair>()
 private used=0
 private high:boolean
 private u=new Float32Array(floatsPerPass)
 constructor(private g:WebGL2RenderingContext){
   this.high=!!g.getExtension('EXT_color_buffer_float')
 }
 private program(id:number){
   const old=this.shaders.get(id)
   if(old)return old
   const g=this.g,pr=g.createProgram()!
   for(const [type,code] of [[g.VERTEX_SHADER,this.bank[0]],[g.FRAGMENT_SHADER,this.bank[id+1]]] as const){
      const stage=g.createShader(type)!
      g.shaderSource(stage,code);g.compileShader(stage)
      g.attachShader(pr,stage);g.deleteShader(stage)
   }
   g.linkProgram(pr)
   if(!g.getProgramParameter(pr,g.LINK_STATUS)){
      const note=g.getProgramInfoLog(pr)
      g.deleteProgram(pr)
      throw Error('镜头效果未能在显卡上编译 '+id+' · '+note)
   }
   const slot={pr,data:g.getUniformLocation(pr,'u[0]')!}
   this.shaders.set(id,slot)
   return slot
 }
 private pair(w:number,h:number){
   const g=this.g,key=w+'x'+h
   const saved=this.scratch.get(key)
   if(saved){this.scratch.delete(key);this.scratch.set(key,saved);return saved}
   // Keep two source-sized ping-pong textures for the most recent sizes only.
   while(this.scratch.size&&(this.scratch.size>=6||this.used+w*h>7000000)){
     const oldest=this.scratch.keys().next().value!,pair=this.scratch.get(oldest)!
     for(const {tex,fb} of pair.buffers){g.deleteTexture(tex);g.deleteFramebuffer(fb)}
     this.used-=pair.area;this.scratch.delete(oldest)
   }
   const pair:Pair={buffers:[],area:w*h}
   for(let k=0;k<2;k++){
      const tex=g.createTexture()!,fb=g.createFramebuffer()!
      g.bindTexture(g.TEXTURE_2D,tex)
      g.texStorage2D(g.TEXTURE_2D,1+Math.floor(Math.log2(Math.max(w,h))),this.high?g.RGBA16F:g.RGBA8,w,h)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
      g.bindFramebuffer(g.FRAMEBUFFER,fb)
      g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,tex,0)
      if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('显卡无法创建镜头效果画布')
      pair.buffers.push({tex,fb})
   }
   this.scratch.set(key,pair);this.used+=pair.area
   return pair
 }
 draw(input:WebGLTexture,source:Source,fx:Optic[],f:number,fps:number,displayW:number,displayH:number){
   const g=this.g
   const sw=source instanceof VideoFrame?source.displayWidth:source instanceof HTMLVideoElement?source.videoWidth:source instanceof HTMLImageElement?source.naturalWidth:source.width
   const sh=source instanceof VideoFrame?source.displayHeight:source instanceof HTMLVideoElement?source.videoHeight:source instanceof HTMLImageElement?source.naturalHeight:source.height
   const scale=Math.min(1,Math.min(2410,Math.max(960,displayW,displayH)*1.35)/Math.max(sw,sh))
   const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale))
   const stages=passes(fx,true)
   if(!stages.length)return input
   g.viewport(0,0,w,h)
   const {buffers}=this.pair(w,h)
   let current=input
   for(const [i,pass] of stages.entries()){
      const layer=buffers[i&1],slot=this.program(pass.id)
      g.bindFramebuffer(g.FRAMEBUFFER,layer.fb)
      g.bindTexture(g.TEXTURE_2D,current)
      if(i){
         const mip=!!(pass.flags&2)
         g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,mip?g.LINEAR_MIPMAP_LINEAR:g.LINEAR)
         if(mip)g.generateMipmap(g.TEXTURE_2D)
      }
      g.useProgram(slot.pr)
      g.uniform4fv(slot.data,uniforms(pass,w,h,f,fps,this.u))
      g.drawArrays(g.TRIANGLES,0,3)
      current=layer.tex
   }
   g.bindFramebuffer(g.FRAMEBUFFER,null)
   g.bindTexture(g.TEXTURE_2D,current)
   g.viewport(0,0,displayW,displayH)
   return current
 }
}
