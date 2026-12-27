
import {OpticGL} from './optic-gl'
import {hasOptics} from '../core/optics'
import {type Regions,positions} from '../core/regions'
import {activeStabilizer,imageMatrix,sampler} from '../core/steady'
import {active,type Clip,type Project,clamp,fades} from '../core/model'
import {isPattern,activeWipe,revealMap,mapSide} from '../core/reveal'
import {inverseForGL,quadAt} from '../core/pin'
import {level} from '../core/envelope'
import {keyTable,keyEdges,KEY_SIZE,keyId} from '../core/keyer'
import {buildGrade,gradeId,hasGrade,GRID,gradeGrid,type EffectKind} from '../core/looks'
const vertex=`#version 300 es
out vec2 vUv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  vUv=p;
  gl_Position=vec4(p*2.-1.,0.,1.);
}`
const fragment=`#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
uniform sampler2D src;
uniform sampler2D outline;
uniform bool hasOutline;
uniform sampler3D tone;
uniform vec4 crop;
uniform mat3 stabilize;
uniform sampler3D keyGrid;
uniform sampler2D keyOriginal;
uniform bool hasKey,keyCombine;
uniform float keyRadius,keyBlur;
uniform vec2 size;
uniform vec4 shape;
uniform float feather;
uniform int maskType;
uniform int pointsCount;
uniform vec2 polyPoints[48];
uniform int flip;
uniform bool grade,finalPass,coverage,pinned;
uniform mat3 pin;
uniform vec4 revealMask;
uniform sampler2D arrivalA,arrivalB;
uniform vec4 edgeFade;
uniform int op;
uniform float frame;
uniform float v;
uniform float ratio;
uniform float strength;
uniform sampler2D areaMap;
uniform int hasArea;
out vec4 color;
float random(vec2 co){return fract(sin(dot(co,vec2(12.9898,78.233))+frame*.645)*43758.5453);}
vec3 blurred(vec2 p,vec2 dist){
  vec3 sum=vec3(0.);
  float total=0.;
  for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){
    vec2 d=vec2(float(i),float(j));
    float w=exp(-.4*dot(d,d));total+=w;
    sum+=w*texture(src,p+d*dist).rgb;
  }
  return sum/total;
}
vec2 rawPosition(vec2 p){
    if((flip&1)==1)p.x=1.-p.x;
    if((flip&2)==2)p.y=1.-p.y;
    return (stabilize*vec3(crop.xy+p*crop.zw,1.)).xy;
}
void main(){
  vec2 p=vUv;
  if(finalPass)p.y=1.-p.y;
  float edge=1.;
  if(finalPass&&pinned){
    vec3 uv=pin*vec3(p,1.);
    if(uv.z<=.00000001){color=vec4(0.);return;}
    p=uv.xy/uv.z;
    vec2 q=min(p,1.-p)/max(fwidth(p),vec2(.00001));
    edge=clamp(min(q.x,q.y)+.5,0.,1.);
    if(p.x>revealMask.x||abs(p.x-.5)>.5*revealMask.y||length(p-.5)>.707107*revealMask.z||p.x+p.y>2.*revealMask.w)edge=0.;
    if(edge==0.){color=vec4(0.);return;}
  }
  vec2 stepUV=vec2(1.)/size;
  vec4 pix=texture(src,p);
  if(op==0){
    pix=texture(src,rawPosition(p));
    if(hasKey){
       float grid=float(textureSize(keyGrid,0).x);
       vec4 value=texture(keyGrid,(clamp(pix.rgb,0.,1.)*(grid-1.)+.5)/grid);
       pix=vec4(value.rgb,value.a);
    }
    if(grade){float grid=float(textureSize(tone,0).x);pix.rgb=texture(tone,(clamp(pix.rgb,0.,1.)*(grid-1.)+.5)/grid).rgb;}
  }else if(op==-1){
    float shift=abs(keyRadius);
    float a=pix.a;
    int taps=int(min(shift,6.));
    for(int i=-6;i<=6;i++){
       if(abs(i)>taps)continue;
       vec2 offset=vec2(float(i)*shift/float(max(1,taps)),0.);
       float m=texture(src,p+(v>0.?offset:offset.yx)*stepUV).a;
       a=keyRadius<0.?min(a,m):max(a,m);
    }
    pix.a=a;
  }else if(op==-2){
    float total=0.,val=0.;
    float skip=max(1.,keyBlur*.5);
    for(int i=-5;i<=5;i++){
      float x=float(i)*skip;
      float w=exp(-.5*x*x/(keyBlur*keyBlur));
      vec2 d=v>0.?vec2(x,0.):vec2(0.,x);
      val+=w*texture(src,p+d*stepUV).a;total+=w;
    }
    pix.a=val/total;
  }else if(op==1){
    vec2 cell=max(2.,round((2.+62.*v)*ratio))*stepUV;
    vec2 start=(floor(p/cell)+.5)*cell;
    vec4 sum=vec4(0.);
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)sum+=texture(src,start+vec2(float(i),float(j))*cell*.33);
    pix=sum/9.;
  }else if(op==2){
    pix.rgb+=v*2.5*(pix.rgb-blurred(p,stepUV));
  }else if(op==3){
    vec2 d=vec2(max(1.,round(v*40.*ratio))*stepUV.x,0.);
    pix.r=texture(src,p-d).r;pix.b=texture(src,p+d).b;
  }else if(op==4){
    vec2 xy=floor(size*p);
    pix.rgb+=(vec3(random(xy),random(xy.yx),random(xy+vec2(13.,53.)))-.5)*v*.14;
  }else if(op==5){
    float f=cos(length((p-.5)*size)/length(size*.5)*v*1.45);
    pix.rgb*=pow(max(0.,f),4.);
  }else if(op==6){
    vec2 vec=(p-.5)*size;
    vec2 coord=p+(p-.5)*dot(vec,vec)/dot(.5*size,.5*size)*.65*v;
    pix=texture(src,coord);
    if(any(lessThan(coord,vec2(0.)))||any(greaterThan(coord,vec2(1.))))pix=vec4(0.);
  }else if(op==7){
    float row=mod(floor(p.y*size.y),max(3.,round(6.*ratio)));
    if(row<1.||p.x*size.x<1.)pix.rgb*=1.-v;
  }else if(op==8){
    vec3 edge=pix.rgb;
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)edge+=float(i+j)*texture(src,p+vec2(float(i),float(j))*stepUV).rgb;
    pix.rgb=mix(pix.rgb,clamp(edge,0.,1.),v);
  }else if(op==9){
    pix=texture(src,vec2(min(p.x,2.-v-p.x),p.y));
  }else if(op==10){
    float tones=round(30.*(1.-v))+1.;
    pix.rgb=round(pix.rgb*tones)/tones;
  }else if(op==11){
    vec3 light=blurred(p,stepUV*18.*ratio);
    pix.rgb+=light*(1.-pix.rgb)*v*.72;
  }else if(op==12){
    pix.rgb=mix(pix.rgb,1.-pix.rgb,v);
  }
  if(op==14){
    vec3 sum=vec3(0.);
    float total=0.;
    vec2 stepAmount=stepUV*max(.1,48.*v*ratio)*.72;
    for(int i=-3;i<=3;i++)for(int j=-3;j<=3;j++){
       vec2 d=vec2(float(i),float(j));float a=exp(-.2592*dot(d,d));
       sum+=texture(src,p+d*stepAmount).rgb*a;total+=a;
    }
    pix.rgb=sum/total;
  }
  if(op==15)pix.rgb*=1.-v;
  if(hasArea!=0){
    float m=texture(areaMap,p).a;
    vec4 orig=texture(src,p);
    pix=vec4(mix(orig.rgb,clamp(pix.rgb,0.,1.),hasArea>0?m:1.-m),orig.a);
  }
  if(keyCombine)pix.a*=texture(keyOriginal,rawPosition(p)).a;
  if(op>0&&strength<1.)pix=mix(texture(src,p),clamp(pix,0.,1.),strength);
  if(finalPass&&maskType!=0){
    vec2 u=abs(p-shape.xy)*2./shape.zw;
    float d=abs(maskType)==1?length(u):max(u.x,u.y);
    float m=clamp((1.-d)/max(.0001,feather),0.,1.);
    if(abs(maskType)==3){
      vec2 at=(p-shape.xy)/shape.zw+vec2(.5);
      bool inside=false;
      float near2=2.;
      vec2 b=polyPoints[max(0,pointsCount-1)];
      for(int i=0;i<48;i++){
        if(i>=pointsCount)break;
        vec2 a=polyPoints[i],v=b-a,r=at-a;
        if((a.y>at.y)!=(b.y>at.y) && r.x<v.x*r.y/v.y)inside=!inside;
        vec2 dz=r-v*clamp(dot(r,v)/max(.0000001,dot(v,v)),0.,1.);
        near2=min(near2,dot(dz,dz));b=a;
      }
      m=inside?clamp(2.*sqrt(near2)/max(.00001,feather),0.,1.):0.;
    }
    pix.a*=maskType<0?1.-m:m;
  }
  if(finalPass&&hasOutline)pix.a*=texture(outline,p).a;
  if(finalPass){
    if(edgeFade.y!=1.||edgeFade.x!=0.)pix.a*=clamp(texture(arrivalA,p).r*edgeFade.x+edgeFade.y,0.,1.);
    if(edgeFade.w!=1.||edgeFade.z!=0.)pix.a*=clamp(texture(arrivalB,p).r*edgeFade.z+edgeFade.w,0.,1.);
    pix.a*=edge;
  }
  if(coverage&&finalPass)pix=vec4(1.,1.,1.,pix.a*dot(pix.rgb,vec3(.2126,.7152,.0722)));
  color=clamp(pix,0.,1.);
}`
const ids:Record<EffectKind,number>={mosaic:1,sharpen:2,fringe:3,grain:4,vignette:5,lens:6,scan:7,emboss:8,mirror:9,poster:10,glow:11,negative:12,frost:14,cover:15}
import {Outline} from './contour'
import {isShape} from '../core/roto'
import {maskAt} from '../core/mask'
export const needsShader=(c:Clip,f?:number)=>!!(hasOptics(c)||activeStabilizer(c)||(f==null?isPattern(c.inFx)||isPattern(c.outFx):activeWipe(c,f,true)||activeWipe(c,f,false))||c.pins||isShape(c)||c.mask.shape==='poly'||hasGrade(c)||c.keyer?.enabled||c.mask.feather||c.effects?.some(e=>!e.off&&e.amount>0))
type Surface={tex:WebGLTexture;fb:WebGLFramebuffer}
export type Source=VideoFrame|HTMLImageElement|HTMLVideoElement|HTMLCanvasElement
/** One shared GL pipeline. The final pass goes straight to the drawing surface. */
class GradePipeline{
 canvas=document.createElement('canvas')
 gl:WebGL2RenderingContext
 program:WebGLProgram
 locations:Record<string,WebGLUniformLocation>={}
 frames:Surface[]=[]
 optics?:OpticGL
 input:WebGLTexture
 lut:WebGLTexture
 keyTex:WebGLTexture
 edges:{tex:WebGLTexture;key:string}[]=[]
 activeKey=''
 mask:WebGLTexture
 areaMap:WebGLTexture
 area?:HTMLCanvasElement
 outlines?:Outline
 toneCache=new Map<string,Uint8Array>()
 active=''
 constructor(){
   const gl=this.canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:false,preserveDrawingBuffer:true,depth:false,stencil:false})
   if(!gl)throw Error('无法初始化 WebGL')
   this.gl=gl
   const program=this.program=gl.createProgram()!
   for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const){
     const shader=gl.createShader(type)!
     gl.shaderSource(shader,code);gl.compileShader(shader)
     if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'预览程序无法编译')
     gl.attachShader(program,shader);gl.deleteShader(shader)
   }
   gl.linkProgram(program)
   if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'效果管线不可用')
   gl.useProgram(program)
   for(const name of 'areaMap hasArea stabilize arrivalA arrivalB edgeFade outline hasOutline pinned pin revealMask src tone crop keyGrid hasKey keyOriginal keyCombine keyRadius keyBlur size shape feather maskType pointsCount polyPoints flip grade finalPass coverage op frame v ratio strength'.split(' '))this.locations[name]=gl.getUniformLocation(program,name)!
   gl.uniform1i(this.locations.src,0);gl.uniform1i(this.locations.tone,1)
   gl.uniform1i(this.locations.outline,2)
   for(let i=0;i<2;i++){
     gl.activeTexture(gl.TEXTURE5+i)
     gl.uniform1i(i?this.locations.arrivalB:this.locations.arrivalA,5+i)
     this.edges.push({tex:this.texture(gl.TEXTURE_2D),key:''})
     gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,1,1,0,gl.RED,gl.UNSIGNED_BYTE,null)
   }
   gl.activeTexture(gl.TEXTURE7)
   gl.uniform1i(this.locations.areaMap,7)
   this.areaMap=this.texture(gl.TEXTURE_2D)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
   gl.activeTexture(gl.TEXTURE2)
   this.mask=this.texture(gl.TEXTURE_2D)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
   gl.activeTexture(gl.TEXTURE1)
   this.lut=this.texture(gl.TEXTURE_3D)
   gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE)
   gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
   gl.texImage3D(gl.TEXTURE_3D,0,gl.RGB8,GRID,GRID,GRID,0,gl.RGB,gl.UNSIGNED_BYTE,null)
   gl.activeTexture(gl.TEXTURE3)
   gl.uniform1i(this.locations.keyGrid,3)
   gl.uniform1i(this.locations.keyOriginal,4)
   this.keyTex=this.texture(gl.TEXTURE_3D)
   gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_WRAP_R,gl.CLAMP_TO_EDGE)
   gl.texImage3D(gl.TEXTURE_3D,0,gl.RGBA8,1,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
   gl.activeTexture(gl.TEXTURE0)
   this.input=this.texture(gl.TEXTURE_2D)
   this.canvas.addEventListener('webglcontextlost',e=>{e.preventDefault()})
   this.canvas.addEventListener('webglcontextrestored',()=>{pipeline=undefined;bad=false})
 }
 texture(t:number){
   const g=this.gl,tex=g.createTexture()!
   g.bindTexture(t,tex)
   g.texParameteri(t,g.TEXTURE_MIN_FILTER,g.LINEAR);g.texParameteri(t,g.TEXTURE_MAG_FILTER,g.LINEAR)
   g.texParameteri(t,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE);g.texParameteri(t,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE)
   return tex
 }
 allocate(w:number,h:number,count:number){
   const g=this.gl
   if(this.canvas.width!==w||this.canvas.height!==h){
     this.frames.forEach(x=>{g.deleteFramebuffer(x.fb);g.deleteTexture(x.tex)})
     this.frames=[];this.canvas.width=w;this.canvas.height=h
     g.viewport(0,0,w,h)
   }
   while(this.frames.length<count){
     const tex=this.texture(g.TEXTURE_2D),fb=g.createFramebuffer()!
     g.texImage2D(g.TEXTURE_2D,0,g.RGBA,w,h,0,g.RGBA,g.UNSIGNED_BYTE,null)
     g.bindFramebuffer(g.FRAMEBUFFER,fb)
     g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,g.TEXTURE_2D,tex,0)
     this.frames.push({tex,fb})
   }
 }
 private areaTexture(c:Clip,r:Regions,w:number,h:number,f:number,fps:number){
   const image=this.area??=document.createElement('canvas')
   if(image.width!==w||image.height!==h){image.width=w;image.height=h}
   const g=image.getContext('2d')!
   g.clearRect(0,0,w,h)
   g.beginPath()
   for(const [,x,y,a,b] of positions(c,r,f,fps)){
     if(r.shape==='rect')g.rect((x-a/2)*w,(y-b/2)*h,a*w,b*h)
     else{g.moveTo((x+a/2)*w,y*h);g.ellipse(x*w,y*h,a*w/2,b*h/2,0,0,Math.PI*2)}
   }
   if(r.feather)g.filter='blur('+r.feather*Math.min(w,h)+'px)'
   g.fillStyle='white';g.fill();g.filter='none'
   const gl=this.gl
   gl.activeTexture(gl.TEXTURE7)
   gl.bindTexture(gl.TEXTURE_2D,this.areaMap)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image)
   gl.activeTexture(gl.TEXTURE0)
 }
 draw(source:Source,c:Clip,p:Project,w:number,h:number,short:number,f:number,coverage=false){
   const g=this.gl,u=this.locations
   if(g.isContextLost())return
   const fx=c.effects?.filter(x=>!x.off&&x.amount)??[]
   const k=c.keyer?.enabled?c.keyer:null
   const factor=Math.min(1,2410/Math.max(1,w,h))
   const {radius,blur}=k?keyEdges(k,short*factor):{radius:0,blur:0}
   const edge=[...(radius?[-1,-1]:[]),...(blur>.16?[-2,-2]:[])]
   const steps=fx.length+edge.length+(c.pins&&(fx.length||edge.length)?1:0)
   const head=activeWipe(c,f,true),tail=activeWipe(c,f,false)
   g.uniform4f(u.edgeFade,head?.gain??0,head?.bias??1,tail?.gain??0,tail?.bias??1)
   if(head||tail){
     for(let i=0;i<2;i++){
       const opt=i?tail:head,e=this.edges[i]
       if(opt&&e.key!==opt.style){
         g.activeTexture(g.TEXTURE5+i)
         g.bindTexture(g.TEXTURE_2D,e.tex)
         g.texImage2D(g.TEXTURE_2D,0,g.R8,mapSide,mapSide,0,g.RED,g.UNSIGNED_BYTE,revealMap(opt.style))
         e.key=opt.style
       }
     }
     g.activeTexture(g.TEXTURE0)
   }
   g.uniform1i(u.pinned,+!!c.pins)
   if(c.pins){
     const tr=fades(c,f)
     g.uniform4f(u.revealMask,tr.wipe,tr.open,tr.circle,tr.diagonal)
     g.uniformMatrix3fv(u.pin,false,new Float32Array(inverseForGL(quadAt(c.pins,f))))
   }
   w=Math.max(1,Math.round(w*factor));h=Math.max(1,Math.round(h*factor))
   this.allocate(w,h,Math.min(steps,2))
   g.bindTexture(g.TEXTURE_2D,this.input)
   g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,source)
   let prepared=this.input
   if(hasOptics(c)){
     this.optics??=new OpticGL(g)
     prepared=this.optics.draw(this.input,source,c.optics!,Math.round(f),active(p).fps,w,h)
     g.useProgram(this.program)
   }
   g.uniform1i(u.hasKey,+!!k)
   g.uniform1f(u.keyRadius,radius);g.uniform1f(u.keyBlur,blur)
   g.activeTexture(g.TEXTURE4);g.bindTexture(g.TEXTURE_2D,prepared)
   if(k){
     const hash=keyId(k)
     if(hash!==this.activeKey){
       const data=keyTable(k)
       g.activeTexture(g.TEXTURE3)
       g.bindTexture(g.TEXTURE_3D,this.keyTex)
       g.texImage3D(g.TEXTURE_3D,0,g.RGBA8,KEY_SIZE,KEY_SIZE,KEY_SIZE,0,g.RGBA,g.UNSIGNED_BYTE,data)
       this.activeKey=hash
     }
   }
   g.activeTexture(g.TEXTURE0)
   const useOutline=isShape(c)
   g.uniform1i(u.hasOutline,+useOutline)
   if(useOutline){
     this.outlines??=new Outline()
     const map=this.outlines.render(c.roto!,w,h,f)
     g.activeTexture(g.TEXTURE2)
     g.bindTexture(g.TEXTURE_2D,this.mask)
     g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,map)
     g.activeTexture(g.TEXTURE0)
   }
   const grade=hasGrade(c)
   if(grade){
     const id=gradeId(c)
     if(this.active!==id){
       let data=this.toneCache.get(id)
       if(!data){
         const table=buildGrade(c,p)
         data=new Uint8Array(table.length)
         for(let i=0;i<data.length;i++)data[i]=Math.round(table[i]*255)
         if(this.toneCache.size>48)this.toneCache.delete(this.toneCache.keys().next().value!)
         this.toneCache.set(id,data)
       }
       g.activeTexture(g.TEXTURE1)
       const n=gradeGrid(c)
       g.texImage3D(g.TEXTURE_3D,0,g.RGB8,n,n,n,0,g.RGB,g.UNSIGNED_BYTE,data)
       g.activeTexture(g.TEXTURE0);this.active=id
     }
   }
   const {l,t,r,b}=c.crop
   g.uniformMatrix3fv(u.stabilize,false,new Float32Array(sampler(imageMatrix(c,Math.round(f),active(p).fps))))
   g.uniform4f(u.crop,l,t,1-l-r,1-t-b);g.uniform1i(u.flip,+c.flipX+2*(+c.flipY))
   g.uniform2f(u.size,w,h);g.uniform1f(u.ratio,short*factor/1080)
   g.uniform1i(u.grade,+grade);g.uniform1i(u.coverage,+coverage)
   g.uniform1f(u.frame,f)
   const m=maskAt(c.mask,f)
   g.uniform1i(u.maskType,(m.inverse?-1:1)*(m.shape==='none'?0:m.shape==='ellipse'?1:m.shape==='rect'?2:3))
   if(m.shape==='poly'&&m.points){g.uniform1i(u.pointsCount,m.points.length);g.uniform2fv(u.polyPoints,new Float32Array(m.points.flat()))}
   g.uniform4f(u.shape,m.x,m.y,m.w,m.h);g.uniform1f(u.feather,m.feather||0)
   for(let i=0;i<=steps;i++){
    const last=i===steps
    g.bindFramebuffer(g.FRAMEBUFFER,last?null:this.frames[i%2].fb)
    if(i)g.bindTexture(g.TEXTURE_2D,this.frames[(i-1)%2].tex)
    const e=fx[i-1-edge.length]
    g.uniform1i(u.hasArea,e?.regions?(e.regions.outside?-1:1):0)
    if(e?.regions)this.areaTexture(c,e.regions,w,h,f,active(p).fps)
    g.uniform1i(u.keyCombine,+(!!k&&i===edge.length))
    g.uniform1f(u.strength,e?level(e,f):1);g.uniform1i(u.finalPass,+last)
    g.uniform1i(u.op,e?ids[e.kind]:i?edge[i-1]??13:0);g.uniform1f(u.v,e?e.amount:i%2)
    g.drawArrays(g.TRIANGLES,0,3)
   }
   return this.canvas
 }
}
let pipeline:GradePipeline|undefined,bad=false
export function shade(source:Source,c:Clip,p:Project,w:number,h:number,short:number,f:number,coverage=false){
 if(bad||!coverage&&!needsShader(c,f))return
 try{
  if(!pipeline)pipeline=new GradePipeline()
  return pipeline.draw(source,c,p,w,h,short,f,coverage)
 }catch(e){bad=true;console.error('实时效果不可用',e)}
}
