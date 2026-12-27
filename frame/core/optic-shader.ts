// Shader bank shared by WebGL2 preview and the headless ANGLE render process.
// Coordinates remain in upper-left source space. Everything between input and
// resolve is premultiplied, including mip chains, fades and subpixel warps.
import {energyPasses,boltFn} from './energy-shader'
import type {LensKind} from './optics'

export const vertex=`#version 300 es
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 gl_Position=vec4(2.*p-1.,0.,1.);
}`
const header=`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D image;
uniform sampler2D prior;
uniform vec4 u[8];
layout(location=0) out vec4 result;
#define T u[0].x
#define MIX u[0].y
#define ORIGIN u[0].zw
#define A u[1]
#define B u[2]
#define C1 u[3].rgb
#define C2 u[4].rgb
#define dims u[6].yz
const float PI=3.141592653589793;
const float TAU=6.283185307179586;
float sat(float x){return clamp(x,0.,1.);}
float luma(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
float peak(vec3 c){return max(c.r,max(c.g,c.b));}
vec2 dir(float a){return vec2(cos(a),sin(a));}
mat2 rot(float a){vec2 d=dir(a);return mat2(d.x,d.y,-d.y,d.x);}
float ht(){return min(dims.x,dims.y);}
vec2 px(){return vec2(ht()/1080.)/dims;}
vec2 aspect(){return dims/ht();}
vec2 mirror(vec2 p){return 1.-abs(mod(p,2.)-1.);}
vec4 pm(vec4 c){return vec4(c.rgb*c.a,c.a);}
vec4 straight(vec4 c){return c.a>0.000001?vec4(c.rgb/c.a,c.a):vec4(0.);}
vec4 tap(vec2 p){return textureLod(image,p,0.);}
vec4 pick(vec2 p){return straight(tap(p));}
vec4 smear(vec2 p,float lod){return textureLod(image,p,max(0.,lod));}
vec4 bend(vec2 p){return straight(tap(mirror(p)));}
vec3 screenLight(vec3 src,vec3 light){return 1.-(1.-src)*exp(-max(light,vec3(0.)));}
vec4 beamAdd(vec4 c,vec3 v){
 float factor=1.-exp(-peak(max(vec3(0.),v)));
 float a=c.a+(1.-c.a)*factor;
 vec3 rgb=screenLight(c.rgb*c.a,v);
 return straight(vec4(min(rgb,vec3(a)),a));
}
float rand(vec2 p){
 vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(rand(i),rand(i+vec2(1.,0.)),f.x),mix(rand(i+vec2(0.,1.)),rand(i+1.),f.x),f.y);
}
float clouds(vec2 p){
 mat2 r=mat2(1.68,1.3,-1.3,1.68);
 return .565*noise(p)+.267*noise(r*p+2.)+.117*noise(r*r*p-6.)+.051*noise(r*r*r*p+8.);
}
float maskAt(vec2 uv){
 if(abs(u[6].x)<.5)return 1.;
 vec2 q=rot(-u[5].z)*((uv-u[7].xy)*aspect());
 q/=max(vec2(1e-6),u[5].xy*aspect()*.5);
 float d=abs(u[6].x)<1.5?length(q):max(abs(q.x),abs(q.y));
 float a=1.-smoothstep(1.-max(u[5].w,.0001),1.,d);
 return u[6].x>0.?a:1.-a;
}
vec3 highlights(vec4 tapColor,float cutoff,float knee){
 vec3 rgb=straight(tapColor).rgb;
 float v=mix(luma(rgb),peak(rgb),.24);
 float glow=smoothstep(max(0.,cutoff-knee),min(1.,cutoff+knee)+1e-5,v);
 return glow*rgb*rgb*tapColor.a;
}
vec3 fogTap(vec2 uv,float radius,float level,float threshold,float soft){
 vec3 sum=vec3(0.);
 for(int i=0;i<8;i++){
  float f=float(i)+.5;
  vec2 dp=dir(f*2.399963)*sqrt(f/8.)*radius*px();
  sum+=highlights(smear(uv+dp,level),threshold,soft);
 }
 return sum*.125;
}
float edge(vec2 uv,vec2 stepSize){
 vec3 left=tap(uv-vec2(stepSize.x,0.)).rgb;
 vec3 right=tap(uv+vec2(stepSize.x,0.)).rgb;
 vec3 up=tap(uv-vec2(0.,stepSize.y)).rgb;
 vec3 down=tap(uv+vec2(0.,stepSize.y)).rgb;
 return max(length(right-left),length(up-down))*.66;
}
`
const begin=`
void main(){
 vec2 uv=gl_FragCoord.xy/dims;
 result=pm(textureLod(image,uv,0.));
}`
const finish=`
void main(){
 result=straight(textureLod(image,gl_FragCoord.xy/dims,0.));
}`

const filter:Record<LensKind,string>={
 bloom:`
 float radius=max(.25,A.y),lod=log2(max(1.,radius*ht()/2210.));
 float k=A.w*.0045;
 vec3 halo=fogTap(uv,radius*.24,lod-2.,A.z*.01,k)*.43
          +fogTap(uv,radius*.64,lod-1.,A.z*.01,k)*.34
          +fogTap(uv,radius*1.6,lod,A.z*.01,k)*.23;
 vec3 tinted=mix(C1*luma(halo),halo,B.x*.01);
 return beamAdd(src,tinted*(A.x*.023));`,
 halo:`
 float r=max(.1,A.y),lod=log2(max(1.,r*ht()/2270.));
 vec3 a=fogTap(uv,r,lod-1.,A.z*.01,.16);
 vec3 b=fogTap(uv,r*2.,lod,A.z*.01,.16);
 vec3 glow=C1*(luma(a)*.7+luma(b)*.3)*max(0.,1.-luma(src.rgb));
 glow.r+=max(0.,luma(b)-luma(a))*A.w*.023;
 return beamAdd(src,glow*A.x*.034);`,
 beam:`
 vec2 d=dir(radians(A.z))*px()*A.y;
 float lod=log2(max(1.,B.x*ht()/1080.));
 vec3 sum=vec3(0.);
 for(int i=-16;i<=16;i++){
   float t=float(i)/16.;
   vec2 off=d*t*abs(t);
   vec3 h=highlights(smear(uv+off,lod+abs(t)*1.5),A.w*.01,.145);
   vec3 tr=mix(vec3(1.),.7+.7*cos(vec3(4.,2.,0.)+t*7.),B.y*.01);
   sum+=h*tr*(1.-abs(t)*.85);
 }
 vec3 light=mix(sum,C1*peak(sum),.76);
 return beamAdd(src,A.x*.0023*light);`,
 star:`
 vec3 rays=vec3(0.);
 float beams=floor(B.x+.5);
 for(int k=0;k<6;k++){
   if(k>=int(beams))break;
   vec2 axis=dir(radians(A.z)+PI*float(k)/beams)*px()*A.y;
   for(int i=-8;i<=8;i++){
     if(i==0)continue;
     float f=float(i)*.125;
     vec4 m=smear(uv+axis*f*abs(f),abs(f)*1.3);
     vec3 color=mix(vec3(1.),.7+.6*cos(vec3(4.,2.,0.)-abs(f)*6.3),B.y*.01);
     rays+=highlights(m,A.w*.01,.11)*color*(1.-abs(f)*.84);
   }
 }
 return beamAdd(src,A.x*.003*C1*rays/max(beams,1.));`,
 shafts:`
 vec2 d=(ORIGIN-uv)*A.y*.01;
 vec3 sun=vec3(0.);
 float norm=0.;
 for(int j=0;j<36;j++){
   float f=(float(j)+.5)/36.;
   float w=exp(-f*A.w*.06);
   vec3 h=highlights(smear(uv+d*f,1.+f*1.8),A.z*.01,.16);
   sun+=w*h;norm+=w;
 }
 sun/=norm;
 return beamAdd(src,mix(C1*luma(sun),sun,.01*B.x)*A.x*.038);`,
 flare:`
 vec2 p=(uv-.5)*aspect(),light=(ORIGIN-.5)*aspect();
 vec2 ray=rot(-radians(B.x))*(p-light);
 float r=max(.0001,A.y/1080.);
 float dist=length(ray);
 float h=r*r/(r*r+dist*dist*6.);
 float star=exp(-abs(ray.y)/(.002+.02*r)-abs(ray.x)*2.7)*A.w*.025;
 float ring=exp(-abs(dist-r*1.35)*65.)*.28*B.y*.01;
 vec3 glow=C1*(h*2.1+pow(h,4.)*2.2+star)+ring*C2;
 for(int i=0;i<8;i++){
   float f=float(i);
   float k=.17+.52*f-.26*cos(f*23.6);
   float radius=(.12+1.15*rand(vec2(f,9.13)))*r;
   vec2 pos=p+light*(k-.85);
   float v=length(pos)/radius;
   float shape=(1.-smoothstep(.86,1.08,v))*(.06+.08*pow(min(v,1.),4.));
   glow+=mix(C1,C2,abs(sin(f*3.8)))*shape*(A.z*.027);
 }
 return beamAdd(src,glow*(A.x*.017));`,
 leak:`
 vec2 p=rot(-radians(A.z))*((uv-ORIGIN)*aspect());
 float t=T*A.w,thick=.06+A.y*.011;
 float f=clouds(vec2(p.y*2.+.2*t,p.x*1.8+t*.51));
 float a=abs(p.x+sin(p.y*2.7+t)*.09+.27*(f-.5)+sin(t*1.37)*.12);
 float w=exp(-a*a*2.1/(thick*thick));
 float lines=noise(vec2(p.x*110.+t,p.y*.9+t*.12));
 vec3 v=mix(C1,C2,smoothstep(.26,1.,w)*f);
 return beamAdd(src,v*w*(.56+f+lines*(B.x*.01))*(.9+.18*cos(t*3.1))*A.x*.015);`,
 haze:`
 vec2 a=uv*aspect()*1080./A.y;
 vec2 wind=dir(radians(A.w))*T*A.z;
 float f=clouds(a*.68-wind*.23+6.);
 float b=clouds(a*1.18+f-wind*.56);
 float fog=smoothstep(.18,.86,b*.7+f*.3)*A.x*.0105;
 float light=B.y*.01*exp(-length((uv-ORIGIN)*aspect())*2.2);
 fog*=1.-luma(src.rgb)*B.x*.009;
 vec3 tint=mix(C1,C2,light);
 return mix(src,vec4(tint,1.),sat(fog*(1.+light)));`,

 focus:`
 vec2 q=rot(-radians(A.z))*((uv-ORIGIN)*aspect());
 float r=A.x*smoothstep(A.y*.005,A.y*.005+A.w*.007,abs(q.y));
 return aperture(uv,r,B.x*.01,0.,0.);`,
 iris:`
 float radius=length((uv-ORIGIN)*aspect());
 float r=A.x*smoothstep(A.y*.005,A.y*.005+A.z*.0075,radius);
 return aperture(uv,r,B.y*.01,floor(A.w+.5),radians(B.x));`,
 streak:`
 vec2 d=dir(radians(A.y))*px()*A.x*.5;
 float acc=0.;
 vec4 sum=vec4(0.);
 for(int i=-16;i<=16;i++){
   float f=float(i)/16.;
   float w=1.-abs(f)*A.z*.01;
   sum+=w*tap(uv+d*f);acc+=w;
 }
 return straight(sum/acc);`,
 dive:`
 vec2 q=uv-ORIGIN;
 vec2 d=q*(A.x*.01)*smoothstep(A.y*.005,A.y*.005+A.z*.006,length(q*aspect()));
 vec4 sum=vec4(0.);float acc=0.;
 for(int i=0;i<32;i++){
   float f=float(i)/31.;
   float w=1.-f*A.w*.01;
   sum+=w*tap(uv-d*f);acc+=w;
 }
 return straight(sum/acc);`,
 spin:`
 vec2 q=(uv-ORIGIN)*aspect();
 float a=radians(A.x)*smoothstep(A.y*.005,A.y*.005+A.z*.006,length(q));
 vec4 sum=vec4(0.);float acc=0.;
 for(int i=0;i<32;i++){
   float f=float(i)/31.;
   float w=1.-f*A.w*.01;
   sum+=w*tap(ORIGIN+(rot(a*f)*q)/aspect());acc+=w;
 }
 return straight(sum/acc);`,
 chroma:`
 vec2 q=(uv-ORIGIN)*aspect();
 vec2 d=q*A.x*px()*pow(max(.001,length(q)),A.y*.019);
 vec3 sum=vec3(0.),norm=vec3(0.);
 for(int i=0;i<=10;i++){
   float f=float(i)*.1;
   vec3 w=max(vec3(0.),1.-abs(vec3(.17,.50,.83)-f)*(2.2+A.z*.048));
   vec4 v=tap(uv+d*(f*2.-1.));
   sum+=v.rgb*w;norm+=v.a*w;
 }
 return vec4(sum/max(norm,vec3(.0001)),src.a);`,
 handheld:`
 float t=T*A.w;
 vec3 v=vec3(noise(vec2(t,2.31)),noise(vec2(t*1.34,72.63)),noise(vec2(t*.69,888.)))*2.-1.;
 vec2 q=rot(radians(v.z*A.z))*((uv-.5)*aspect())/(1.+B.x*.01);
 return bend(.5+q/aspect()+v.xy*A.xy*px());`,
 swirl:`
 vec2 q=(uv-ORIGIN)*aspect();
 float r=length(q)*1080./max(.01,A.y);
 float d=1.-smoothstep(1.-A.z*.01,1.,r);
 return bend(ORIGIN+(rot(-radians(A.x)*d*max(.0,1.-r))*q)/aspect());`,
 ripple:`
 vec2 q=(uv-ORIGIN)*aspect();
 float r=length(q);
 return bend(uv+q/max(.00001,r)*px()*A.x*sin(TAU*(r*1080./A.y-A.z*T)+radians(B.x))*exp(-A.w*.028*r));`,
 wind:`
 vec2 q=uv*aspect()*1080./A.y;
 vec2 drift=T*A.z*dir(radians(B.x));
 q-=drift;
 vec2 v=vec2(noise(q+7.),noise(q+59.));
 vec2 k=vec2(clouds(q*2.+drift*.37),clouds(q*1.89+24.+drift*.61));
 return bend(uv+(mix(v,k,A.w*.01)-.5)*A.x*2.*px());`,
 wave:`
 vec2 d=dir(radians(A.z));
 float f=dot((uv-.5)*aspect(),d)*1080./A.y;
 return bend(uv+vec2(-d.y,d.x)*A.x*px()*sin(TAU*(f-T*A.w)+radians(B.x)));`,
 crystal:`
 vec2 v=(uv-ORIGIN)*aspect();
 float r=length(v),part=TAU/floor(A.x+.5);
 float a=r>.0001?atan(v.y,v.x):0.;
 float turn=radians(A.y)+A.w*T;
 float f=abs(mod(a-turn+part*.5,part)-part*.5);
 return bend(ORIGIN+dir(f+turn)*r*100./(A.z*aspect()));`,
 bulge:`
 vec2 q=uv-ORIGIN;
 float f=length(q*aspect())*1080./max(A.y,.001);
 return bend(ORIGIN+q/(1.+A.x*.01*(1.-smoothstep(1.-A.z*.01,1.,f))));`,

 broken:`
 float stepTime=floor(T*B.x);
 float strip=floor(uv.y/(px().y*A.z));
 float k=rand(vec2(strip,stepTime));
 float w=step(1.-A.y*.01,k);
 float x=(rand(vec2(strip,stepTime+431.))-.5)*2.*px().x*A.x*w;
 vec2 q=uv+vec2(x,0.);
 vec4 v=bend(q);
 float m=x*A.w*.006;
 v.r=bend(q+vec2(m,0.)).r;
 v.b=bend(q-vec2(m,0.)).b;
 return v;`,
 tape:`
 float t=T*B.x,frame=floor(t*26.);
 float y=floor(uv.y/px().y);
 float skew=(noise(vec2(y*.004,t*1.93))-.5)*8.;
 float stripe=exp(-abs(fract(uv.y+t*.23)-.3)*36.);
 float track=(rand(vec2(y,frame))-.5)*(2.+61.*stripe)*A.y*.024;
 vec2 q=mirror(uv+vec2((skew+track)*px().x,0.));
 vec4 c=pick(q);
 vec2 d=vec2(A.w*.095,0.)*px();
 vec3 v=vec3(pick(mirror(q-d)).r,c.g,pick(mirror(q+d)).b);
 vec3 rgb=mix(vec3(luma(v)),v,.76)*(.96+.045*sin(y*PI*.5));
 float grain=rand(floor(uv/px())+vec2(37.,frame))-.5;
 rgb+=grain*(.32+stripe)*A.z*.021+stripe*.033;
 return vec4(mix(src.rgb,rgb,A.x*.01),c.a);`,
 dual:`
 float y=sat((luma(src.rgb)-A.x*.01)*(.65+A.y*.018)+.5);
 return vec4(mix(mix(C1,C2,y),src.rgb,A.z*.01),src.a);`,
 ink:`
 float k=edge(uv,px()*A.x);
 float w=smoothstep(A.y*.004,A.y*.004+.002+A.w*.0038,k);
 return vec4(mix(mix(C2,src.rgb,A.z*.01),C1,w),src.a);`,
 toon:`
 float width=A.y;
 float k=edge(uv,px()*width);
 vec3 c=mix(src.rgb,straight(smear(uv,1.6)).rgb,B.x*.01);
 float y=max(.003,luma(c)),steps=floor(A.x+.5);
 // A narrow shoulder suppresses isolated flashes when hardware decode and
 // the 16-bit master lie on opposite sides of a level boundary.
 float bands=floor(y*steps)+smoothstep(.462,.538,fract(y*steps));
 vec3 toned=mix(vec3(y),c,A.w*.01)*(bands/steps)/y;
 float line=smoothstep(.058,.235,k)*A.z*.01;
 return vec4(mix(toned,C1,line),src.a);`,
 print:`
 float d=A.x;
 vec2 q=rot(radians(A.y))*((uv-.5)*aspect()*1080./d);
 vec2 cell=fract(q)-.5;
 vec2 pos=.5+rot(-radians(A.y))*(floor(q)+.5)*px()*d;
 float level=luma(straight(smear(pos,log2(max(1.,d*ht()/1728.)))).rgb);
 float size=sqrt(sat(1.-level))*(.42+A.z*.003);
 float aa=min(.4,.85*1080./(ht()*d));
 float op=smoothstep(size-aa,size+aa,length(cell));
 return vec4(mix(mix(C1,C2,op),src.rgb,A.w*.01),src.a);`,
 hatch:`
 vec2 q=rot(radians(A.y))*((uv-.5)*aspect());
 float grain=rand(floor(q*1180.))-.5;
 float dark=1.-luma(src.rgb),stride=A.x/1080.;
 float w=0.,fine=.7/ht()/stride;
 for(int i=0;i<4;i++){
   float f=float(i);
   vec2 coord=rot(f*1.31)*q;
   float v=fract(coord.x/stride+.035*noise(q*96.+f));
   float density=sat((dark-f*.2)*3.)*A.z*.006;
   w=max(w,1.-smoothstep(density-fine,density+fine,abs(v-.5)));
 }
 w=max(w,smoothstep(.085,.33,edge(uv,px()*1.45))*.78);
 vec3 tint=mix(C2,C1,sat(w))+grain*A.w*.004;
 return vec4(mix(tint,src.rgb,B.x*.01),src.a);`,
 bleach:`
 float y=luma(src.rgb);
 vec3 c=mix(src.rgb,vec3(y),A.y*.01);
 vec3 dark=2.*y*c,light=1.-2.*(1.-y)*(1.-c);
 vec3 rgb=mix(dark,light,smoothstep(.29,.71,y));
 rgb=mix(c,rgb,A.x*.01);
 rgb=mix(rgb,c,smoothstep(.58,1.,y)*A.z*.01);
 return vec4(mix(rgb,vec3(1.),A.w*.01),src.a);`,
 vintage:`
 float frame=floor(T*B.y);
 vec2 q=uv+px()*(vec2(rand(vec2(frame,72.)),rand(vec2(93.,frame)))-.5)*B.x*.34;
 vec4 c=bend(q);
 vec2 tick=floor(q/px());
 float grain=rand(tick+frame)-.5;
 vec3 rgb=mix(c.rgb,vec3(luma(c.rgb))*C1,A.x*.01);
 float flicker=(rand(vec2(frame,3.68))-.5)*.01*A.y;
 rgb=rgb*(1.+flicker)+.09*grain+.027;
 float gate=rand(vec2(floor(frame*.12),7.));
 vec2 scratch=q+vec2(.0014*noise(vec2(q.y*5.,frame)),0.);
 float line=1.-smoothstep(.00027,max(1.2/dims.x,.00045),abs(scratch.x-gate));
 rgb+=line*step(.47,rand(vec2(frame,21.9)))*A.z*.015;
 vec2 tile=q*aspect()*52.+vec2(.0,frame*1.03);
 float dust=(1.-smoothstep(.006,.137,length(fract(tile)-.5)))*step(.997-A.w*.00036,rand(floor(tile)+34.+frame));
 return vec4((rgb-.6*dust)*max(.72,1.-.34*dot(q-.5,q-.5)),c.a);`,
 shockwave:`
 // A single decelerating pressure pulse. Signed time is clip local, so a
 // split, a seek and a one-frame export all sample the same wavefront.
 float p=T/A.y;
 if(p<0.||p>=1.||A.x<=0.)return src;
 vec2 q=(uv-ORIGIN)*aspect();
 float d=length(q);
 vec2 n=q/max(d,.00001);
 float t=1.-(1.-p)*(1.-p*.59);
 float strength=A.x*.01*(1.-smoothstep(.14,1.,p));
 float ignite=exp(-p*12.);
 float rim=.018+t*(A.z*.01-.018);
 float width=.019+.050*t;
 float gust=noise(n*6.4+vec2(p*2.,-p*3.));
 float fleck=noise(n*38.5+p*6.);
 float folds=noise(n*16.+vec2(-p*3.,.37));
 float reach=rim+min(rim*.3,width)*(.59*(gust-.5)+.23*(folds-.5)+.055*(fleck-.5));
 float front=(d-reach)/width;
 // Derivative of the compression envelope drives a negative trailing
 // trough and a displaced crest, with a much weaker rarefaction behind it.
 float pressure=exp(-front*front*1.16);
 float trail=exp(-(front+1.62)*(front+1.62)*1.44);
 float impulse=(front*2.58*pressure+.29*trail)*(.74+.36*gust);
 float shift=A.w*strength*smoothstep(.0,.045,d);
 vec2 stepUV=n*px()*shift;
 vec2 b=uv+stepUV*(impulse-.38*ignite*exp(-d*2.3));
 vec4 sample0=bend(b);
 if(B.y>0.){
   vec2 split=stepUV*B.y*.0044*(pressure+.3*trail+.26*ignite);
   vec4 red=bend(b+split),blue=bend(b-split);
   sample0.r=mix(sample0.r,red.r,red.a);
   sample0.b=mix(sample0.b,blue.b,blue.a);
 }
 // Uneven, broken filaments in the wake; each arc travels continuously
 // along the circumference, without a repeated radial texture.
 float aa=max(.061,1./(ht()*width));
 float crest=(1.-smoothstep(.008,.084+aa,abs(front-.09)))*(.19+1.56*smoothstep(.31,.88,.59*gust+.41*fleck));
 float whorl=front+1.04+.51*(gust-.5)+.29*(folds-.5);
 float echo=exp(-abs(whorl)*8.)*smoothstep(.29,.75,folds);
 float wake=(.14*pressure+.11*trail+.54*echo)*(.64+.49*fleck);
 float a=d>.00001?atan(n.y,n.x):0.;
 float rays=sin(69.*a+3.*folds)+sin(119.*a-2.*gust);
 float dust=smoothstep(1.16,1.98,rays)*fleck*exp(-abs(front+.55)*.74);
 float flare=ignite/(1.+d*d*66.);
 float glint=ignite*exp(-abs(q.y)*102.-abs(q.x)*4.6);
 vec3 light=C1*(wake+1.04*flare+.12*pressure+.13*dust)
          +C2*(.83*crest+1.1*glint+2.6*flare*exp(-d*20.)+.3*dust);
 return beamAdd(sample0,light*strength*(B.x*.015));`,
 speedlines:`
 if(A.x<=0.||A.w<=0.)return src;
 vec2 q=(uv-ORIGIN)*aspect();
 float d=length(q);
 float inner=.034+A.z*.009;
 if(d<inner)return src;
 float sector=floor(A.y+.5);
 float line=fract((atan(q.y,q.x)-radians(B.y))/TAU)*sector;
 vec4 seed=cellSeed(ivec2(int(floor(line)),7));
 float pulse=T*B.x*(1.6+2.4*seed.w)+seed.z*31.;
 // Taper the nib, stretch perspective towards the edge and conserve
 // line energy at preview resolutions smaller than the original.
 float start=inner+.38*seed.x*seed.x+.068*(1.+cos(pulse*3.));
 float along=smoothstep(start,start+.14+.13*seed.y,d);
 float pxCross=TAU*d*ht()/sector;
 float width=(.04+.42*seed.y*seed.y)*A.w*.01*along*pxCross;
 float edgeDist=abs(fract(line)-(.37+.26*seed.z))*pxCross;
 float cover=(1.-smoothstep(max(0.,width-.6),width+.6,edgeDist))*min(1.,width*1.67);
 float body=(1.-smoothstep(.0,.31*pxCross,edgeDist))*along*A.w*.003;
 float flow=.5+.5*cos(pulse*4.3-9.*d);
 float pigment=(cover*(.64+.36*flow)+body)*(.43+.57*seed.w);
 vec3 ink=mix(C1,C2,sat(.82*seed.x+.18*(1.-along)));
 return straight(mix(pm(src),vec4(ink,1.),sat(pigment*A.x*.012)));`,
 embers:`
 return airborne(uv,src,true);`,
 glints:`
 return airborne(uv,src,false);`,
 ...energyPasses
}
// Integer cell identities avoid discrepancies between ANGLE's D3D and
// software backends. Hash the cell itself, never the current video frame.
const seeds=`
vec4 cellSeed(ivec2 p){
  uvec2 k=uvec2(p);
  uint base=k.x*1597334677u+k.y*3812015801u;
  uvec4 h=base+uvec4(2246822519u,3266489917u,668265263u,374761393u);
  h=(h^(h>>16u))*2246822519u;
  h=(h^(h>>13u))*3266489917u;
  return vec4((h^(h>>16u))&65535u)*(1./65536.);
}
`
// Inverse advection lets each pixel look up just one cell in each of three
// focal planes. Smoothly window the field before a cell can be exchanged.
const airborne=`
vec4 airborne(vec2 uv,vec4 src,bool fire){
 if(A.x<=0.||A.y<=0.)return src;
 vec2 p=(uv-ORIGIN)*aspect();
 float t=T*A.w;
 vec2 wind=dir(radians(B.x));
 vec2 across=vec2(-wind.y,wind.x);
 vec3 light=vec3(0.);
 for(int j=0;j<3;j++){
    float z=float(j);
    float cell=mix(.073,.244,z*.5);
    float drift=(fire?.11:.033)*(1.+.71*z);
    // Stagger the lattice orientation at each depth, then gently shear
    // the flow. A vertical gust must not reveal horizontal rows of dots.
    mat2 basis=rot(.59+z*1.93);
    vec2 point=basis*(p-wind*(t*drift))/cell+vec2(31.713,27.91)*z+93.46;
    point+=sin(point.yx*.89+t*vec2(.63,-.28))*(fire?.32:.19);
    vec4 s=cellSeed(ivec2(floor(point)));
    float density=smoothstep(s.x,s.x+.024,A.y*.01024);
    if(density<=0.)continue;
    float turn=TAU*s.w+t*(.61+.73*s.y)*(fire?1.96:.67);
    float swing=sin(turn),curl=cos(turn);
    vec2 local=transpose(basis)*(fract(point)-.5-(s.yz-.5)*.41);
    vec2 offset=local-across*(swing*.089)-wind*(.041*cos(turn*.89));
    float r2=dot(offset,offset);
    if(r2>=.0361)continue;
    float radius=cell*1080.;
    float wide=A.z*.01*(.49+.92*s.w*s.w)*(.72+.61*z);
    float blur=1080./ht();
    float fade=1.-smoothstep(.009,.0361,r2);
    float spin=cos(turn*1.21+31.*s.z);
    vec3 color=mix(C1,C2,.27+.56*s.z+.16*spin);
    vec3 radiance=vec3(0.);
    if(fire){
       // Slender curved streaks with a hotter leading tip. The smear
       // follows velocity, including the small lateral thermal current.
       vec2 flow=normalize(wind+across*(curl*.25+s.y*.22-.11));
       vec2 q=vec2(dot(offset,flow),dot(offset,vec2(-flow.y,flow.x)))*radius;
       float lengthPx=wide*(1.64+5.1*s.w)*(.61+.31*abs(A.w)+.18*spin);
       float head=max(.0,q.x),tail=max(.0,-q.x);
       float fall=exp(-tail/max(lengthPx,.001));
       float side=abs(q.y+tail*tail*curl*.009);
       float edge=length(vec2(head,side));
       float nib=wide*(.89+.31*curl)*(.32+.68*fall);
       float soft=blur*.78+.20*wide;
       float core=(1.-smoothstep(max(.0,nib-soft),nib+soft,edge))*min(1.,nib/soft)*fall;
       float aura=exp(-length(vec2(q.x*.54,q.y))/(wide*3.4))*B.y*.014;
       float heat=.74+.26*spin;
       radiance=mix(C1,C2,fall)*core*heat*2.9+mix(C1,color,.31)*aura*heat;
    }else{
       vec2 q=offset*radius;
       float dist=length(q);
       float twinkle=.5+.5*cos(turn*1.8+sin(turn));
       float peakLight=twinkle*twinkle*twinkle*twinkle;
       float rad=wide*(1.1+z*z*1.35*s.z);
       float focus=smoothstep(.72,1.98,z*s.z);
       float feather=blur*.68+rad*(.53+.18*focus);
       float disk=(1.-smoothstep(max(.0,rad-feather),rad+feather,dist))*min(1.,rad/feather);
       float edgeGlow=exp(-abs(dist-rad*.84)/(feather*.51));
       vec2 l=abs(rot(.28+.36*s.y+.18*swing)*q);
       float spread=wide*(2.+5.*peakLight);
       vec2 rays=exp(-l/spread-l.yx/(.31*wide+.34*blur));
       float sparkle=(rays.x+.73*rays.y)*peakLight*(1.-focus);
       float halo=exp(-dist/(rad*2.91))*B.y*.008;
       float mood=.51+.49*twinkle;
       radiance=color*(disk*(1.12-.9*focus)+edgeGlow*focus*.16+halo)*mood
                +mix(color,C2,.49)*sparkle*1.72;
    }
    light+=radiance*density*fade;
 }
 return beamAdd(src,light*A.x*.014);
}
`
const extra=`
vec4 aperture(vec2 uv,float radius,float gloss,float blades,float angle){
  if(radius<.1)return pick(uv);
  vec4 sum=vec4(0.);
  float energy=0.;
  float lod=max(0.,log2(max(.01,radius*ht()/3500.))-.5);
  for(int i=0;i<44;i++){
     float f=float(i)+.5;
     float a=f*2.399963;
     float r=sqrt(f/44.)*radius;
     if(blades>=3.){
        float sliceAngle=TAU/blades;
        r*=cos(sliceAngle*.5)/cos(mod(a-angle,sliceAngle)-sliceAngle*.5);
     }
     vec4 color=smear(uv+dir(a)*r*px(),lod);
     float bright=luma(color.rgb);
     float w=1.+gloss*13.*bright*bright*bright;
     sum+=color*w;
     energy+=w;
  }
  return straight(sum/energy);
}
`
export const programKinds=Object.keys(filter) as LensKind[]
export const needsPyramid=(kind:LensKind)=>['bloom','halo','beam','star','shafts','focus','iris','toon','print'].includes(kind)
export function programFor(k:LensKind){
 const motion=k==='arcBolt'?seeds+boltFn:['rainfall','blade','speedlines'].includes(k)?seeds:(k==='embers'||k==='glints'?seeds+airborne:'')
 return header+extra+motion+`
vec4 effect(vec2 uv,vec4 src){${filter[k]}
}
void main(){
 vec2 xy=gl_FragCoord.xy/dims;
 vec4 source=tap(xy);
 float t=MIX*maskAt(xy);
 if(t<=0.){result=source;return;}
 vec4 c=clamp(effect(xy,straight(source)),0.,1.);
 result=mix(source,pm(c),t);
}
`
}
export const programBank=()=>[vertex,header+begin,header+finish,...programKinds.map(programFor)]
