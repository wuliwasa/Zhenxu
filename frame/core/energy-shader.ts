// All passes sample clip-local seconds. No accumulated state is needed for scrubbing.
export const boltFn=`
float arcNoise(vec2 v){
 ivec2 k=ivec2(floor(v));vec2 z=fract(v);z=z*z*(3.-2.*z);
 return mix(mix(cellSeed(k).x,cellSeed(k+ivec2(1,0)).x,z.x),mix(cellSeed(k+ivec2(0,1)).x,cellSeed(k+ivec2(1,1)).x,z.x),z.y);
}
float bolt(float a,float eventId){
 float t1=eventId+T*.25;
 float v=arcNoise(vec2(a*9.,t1*12.61+4.))-.5;
 v+=.44*(arcNoise(vec2(a*31.,t1*43.91+19.))-.5);
 v+=.23*(arcNoise(vec2(a*98.,t1*27.37+233.))-.5);
 v+=.103*(arcNoise(vec2(a*213.,t1*71.11+79.))-.5);
 return v*.19*smoothstep(0.,.13,a);
}
`
export const energyPasses={
 arcBolt:`
 if(A.x<=0.||T<0.||T>=A.y)return src;
 float p=T/A.y,level=A.x*.01*(1.-smoothstep(.32,1.,p));
 vec2 axis=dir(radians(A.w)),q=(uv-ORIGIN)*aspect();
 float y=dot(axis,q),x=dot(vec2(-axis.y,axis.x),q);
 float strike=floor(T*10.);
 float point=dot(q,q);
 float impact=exp(-point*130.)*(1.-smoothstep(.0,.42,p));
 float a=max(0.,y);
 float flicker=.63+.37*cos(T*38.)*cos(T*19.);
 float width=max(A.z*.00094,.55/ht());
 float glow=0.,core=0.;
 if(y>=-.012&&abs(x)<.6){
   float body=bolt(a,strike);
   float dist=abs(x-body);
   float radius=width*mix(1.2,.42,sat(a*.8));
   float bound=smoothstep(-.012,.012,y);
   core=(1.-smoothstep(radius*.16,radius*1.7,dist))*bound;
   glow=exp(-dist/(radius*7.+.006))*bound;
   for(int j=0;j<5;j++){
      vec4 z=cellSeed(ivec2(j,int(strike)+17));
      float start=.07+float(j)*.136+.072*z.y;
      float span=.11+.2*z.z;
      float off=y-start;
      if(off>0.&&off<span&&B.x>z.w*85.){
        float xx=bolt(start,strike)+off*(j%2==0?1.:-1.)*(.4+z.x*.72)+.5*bolt(off*1.45,strike+23.+float(j));
        float d=abs(xx-x);
        float taper=1.-off/span;
        glow+=exp(-d/(radius*3.+.004))*.64*taper;
        core+=exp(-d/(radius*.65+.0001))*taper*1.7;
      }
   }
 }
 return beamAdd(src,level*(C2*(2.7*core+impact*1.8)+C1*(glow*flicker*B.y*.018+impact+.035*exp(-point*4.))));`,
 seal:`
 if(A.x<=0.)return src;
 vec2 q=(uv-ORIGIN)*aspect()/max(.01,A.y*.01);
 q.y/=1.-B.x*.01;
 float r=length(q);
 if(r>1.29)return src;
 float phi=atan(q.y,q.x+.000001),shift=T*A.z;
 float aa=clamp(.89/(ht()*A.y*.01),.0009,.055);
 float circles=min(min(abs(r-1.),abs(r-.956)),min(abs(r-.746),abs(r-.63)));
 float glyph=min(abs(r-.29),abs(r-.322));
 float theta=(phi+shift)/TAU;
 float spoke=abs(fract(theta*72.+.5)-.5)*TAU/72.;
 float tick=max(spoke-.0035,abs(r-.896)-.035);
 float major=abs(fract(theta*12.+.5)-.5)*TAU/12.;
 float marker=max(abs(major+abs(r-.866)-.06)-.003,abs(r-.866)-.069);
 float stepA=TAU/max(3.,floor(A.w+.5));
 float ang=mod(phi-shift*.63+stepA*.5,stepA)-stepA*.5;
 float radius=max(.035,r);
 float d1=abs(cos(ang)*radius-.57);
 float d2=abs(cos(ang-stepA*.5)*radius-.409);
 float shape=min(d1,max(d2,abs(r-.527)-.193));
 float spokes=abs(sin((phi-shift*.63)*floor(A.w+.5)))*radius/floor(A.w+.5);
 float detail=max(spokes,abs(r-.209)-.082);
 float d=min(min(min(circles,glyph),min(tick,marker)),min(shape,detail));
 float energy=.79+.21*cos(3.*phi-5.*shift);
 float stroke=1.-smoothstep(.002,.0038+1.52*aa,d);
 float aura=exp(-abs(d)*41.)+2.6*exp(-length(q-dir(shift*1.65)*.981)*20.);
 return beamAdd(src,energy*A.x*.01*(C2*stroke*.92+C1*B.y*.012*aura));`,
 rainfall:`
 if(A.x<=0.||A.y<=0.)return src;
 vec2 point=rot(-radians(A.w))*((uv-.5)*aspect());
 float depth=0.;
 for(int i=0;i<3;i++){
   float layer=float(i);
   vec2 cell=vec2(.029+.022*layer,.24+.153*layer+A.z*.00052);
   vec2 coords=(point-vec2(.0,T*B.x*(1.18+.77*layer)))/cell;
   coords.y+=cellSeed(ivec2(int(floor(coords.x)),i+913)).x*41.;
   vec4 k=cellSeed(ivec2(floor(coords))+ivec2(35*i,227*i));
   vec2 l=(fract(coords)-.5)*cell;
   float halfLen=min(cell.y*.4,max(.001,A.z*.00041*(.65+layer*.5)*(.72+.47*k.z)));
   float dx=abs(l.x-(k.x-.5)*cell.x*.76);
   float width=(.00049+layer*.00032)*(.88+.37*k.y);
   float streak=(1.-smoothstep(.0,width+1./ht(),dx))*min(1.,width*ht()*1.5);
   float v=1.-smoothstep(halfLen*.07,halfLen,abs(l.y));
   depth+=streak*v*step(k.w,A.y*.01)*(.3+layer*.165)*(.25+.75*k.z);
 }
 float mist=.14*B.y*.01*(.55+uv.y);
 return beamAdd(src,(C2*depth+C1*mist)*A.x*.01);`,
 blade:`
 if(A.x<=0.||T<0.||T>=A.y)return src;
 float p=T/A.y;
 vec2 q=rot(-radians(A.w))*((uv-ORIGIN)*aspect());
 float arc=q.y-B.x*.016*q.x*q.x;
 float head=-.8+2.35*(1.-(1.-p)*(1.-p)*(1.-p));
 float span=1.-smoothstep(.38,1.25,abs(q.x));
 float traveled=head-q.x;
 float envelope=smoothstep(-.078,.05,traveled)*(1.-smoothstep(.23,1.,p));
 float width=max(.9/ht(),A.z*.0012*span*(1.06-p));
 float d=abs(arc);
 float bladeLine=(1.-smoothstep(width*.09,width*1.34,d))*(.7+.3*cos(q.x*8.+p*8.));
 float halo=exp(-d/(width*5.4+.003));
 float spark=0.;
 if(B.y>0.){
   float cell=floor(q.x*87.);
   vec4 k=cellSeed(ivec2(int(cell),216));
   float f=fract(q.x*87.)-k.x;
   float height=(.06+.53*k.z)*p;
   float y=arc-height*sign(k.y-.5);
   spark=(1.-smoothstep(.015,.19,abs(f)))*exp(-abs(y)/(.007+.022*k.w))*step(k.w,B.y*.01);
 }
 float sweep=exp(-length(vec2(traveled,arc*2.))*12.);
 return beamAdd(src,A.x*.01*(span*envelope*(C2*bladeLine*2.8+C1*halo*1.29+C1*spark*2.65)+C2*sweep));`,
 scanner:`
 if(A.x<=0.)return src;
 vec2 q=rot(-radians(A.z))*((uv-ORIGIN)*aspect());
 float pass=fract(T*A.y+.34)*1.76-.88;
 float dist=q.y-pass;
 float width=.01*A.w;
 float region=(1.-smoothstep(0.,width,abs(dist)))*smoothstep(-.03,.012,-dist);
 float line=exp(-abs(dist)*380.);
 float shape=abs(luma(pick(uv+vec2(1.4,0.)/dims).rgb)-luma(pick(uv-vec2(1.4,0.)/dims).rgb))
    +abs(luma(pick(uv+vec2(0.,1.4)/dims).rgb)-luma(pick(uv-vec2(0.,1.4)/dims).rgb));
 vec2 ticks=abs(fract(q*18.)-.5);
 float grid=1.-smoothstep(.006,.012+15./ht(),min(ticks.x,ticks.y));
 float bars=.5+.5*cos(q.y*TAU*min(154.,ht()*.31));
 float color=shape*2.9+grid*B.y*.004+bars*B.x*.002+.07;
 return beamAdd(src,A.x*.01*(C1*color*region+C2*(line*1.8+.23*exp(-abs(dist)*51.))));`,
 portal:`
 if(A.x<=0.)return src;
 vec2 q=(uv-ORIGIN)*aspect();
 float radius=.01*A.y;
 float r=length(q)/radius;
 if(r>1.77)return src;
 float phi=atan(q.y,q.x+.000001),spin=T*A.z;
 vec2 axis=q/max(length(q),.000001);
 float a=phi+spin*2.8;
 vec2 v=dir(a);
 float d=r-1.+.042*cos(3.*a-1.2*spin)+.017*sin(8.*a-5.*spin);
 float pull=1.-smoothstep(.04,.79,abs(d));
 float distort=B.x*.01*pull*pull;
 vec2 l=rot(-distort*.4)*q-vec2(axis)*(.086*radius*distort);
 vec4 warped=bend(ORIGIN+l/aspect());
 float noise1=clouds(v*4.3+vec2(r*13.-spin*4.,spin*5.));
 float ring=exp(-abs(d)*32.);
 float light=exp(-abs(d)*6.7)*(.32+noise1*noise1*1.86);
 float stream=pow(.5+.5*sin(49.*d+noise1*8.+a*4.),4.)*pull;
 float plane=.5+.5*cos(8.*a-4.*d);
 float power1=A.x*.01;
 vec4 base=straight(mix(pm(src),pm(warped),sat(power1)));
 return beamAdd(base,power1*(C2*(ring*(.92+plane)+stream*B.y*.016)+C1*(light*.016*B.z+pull*.047)));`
}
