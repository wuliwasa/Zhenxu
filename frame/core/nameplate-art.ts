/** Geometric lower thirds. Coordinates are in em, shared between the preview and the export worker. */
export const plates=['court','ink','jade','enemy','target','dispatch','street','glass','slate','interview','badge','manga','memory','map','alert','epic','reel','whisper','record','frame'] as const
export type Plate=typeof plates[number]
export const secondScale=(plate:Plate)=>['epic','whisper','reel'].includes(plate)?.39:plate==='interview'?.57:.49
type Pen=CanvasRenderingContext2D
export function paintPlate(g:Pen,kind:Plate,box:{x:number;y:number;w:number;h:number},em:number,t:number,n:number,alpha:number,accent:string,entry:number){
 const ease=1-Math.pow(1-Math.min(1,(t+1)/Math.max(1,entry)),3)
 const total=Math.max(0,Math.min(1,t/Math.max(1,n-1)))
 g.save()
 g.scale(em,em)
 const x=box.x/em,y=box.y/em,w=box.w/em,h=box.h/em,r=x+w,b=y+h,m=(x+r)/2
 const ink='#061321',white='#fffcf4',a=accent
 const rect=(l:number,u:number,ww:number,hh:number,color:string|CanvasGradient,opacity=1)=>{
   g.globalAlpha=alpha*opacity;g.fillStyle=color;g.fillRect(l,u,ww,hh)
 }
 const poly=(p:number[],c:string,opacity=1)=>{
   g.globalAlpha=alpha*opacity;g.fillStyle=c;g.beginPath();g.moveTo(p[0],p[1])
   for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1])
   g.closePath();g.fill()
 }
 const rule=(p:number[],color=a,width=.025,opacity=1)=>{
   g.globalAlpha=alpha*opacity;g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(p[0],p[1])
   for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1])
   g.stroke()
 }
 const diamond=(xx:number,yy:number,d:number,c=a)=>poly([xx-d,yy,xx,yy-d,xx+d,yy,xx,yy+d],c)
 const ring=(xx:number,yy:number,d:number,c=a,line=.03)=>{
    g.globalAlpha=alpha;g.strokeStyle=c;g.lineWidth=line;g.beginPath();g.arc(xx,yy,d,0,2*Math.PI);g.stroke()
 }
 const corners=(xx:number,yy:number,ww:number,hh:number,c=a)=>{
   for(const dx of [-1,1])for(const dy of [-1,1]){
      const X=xx+(dx===1?ww:0),Y=yy+(dy===1?hh:0)
      rule([X-dx*.28,Y,X,Y,X,Y-dy*.18],c,.045)
   }
 }
 const wash=(color:string,opacity=.86)=>{
   const gradient=g.createLinearGradient(x-.42,0,r+1,0)
   gradient.addColorStop(0,color);gradient.addColorStop(.58,color+'c0');gradient.addColorStop(1,color+'00')
   rect(x-.42,y-.14,w+1.42,h+.28,gradient,opacity)
 }
 const sheen=(point:number,yy:number,extent:number)=>{
   const grad=g.createLinearGradient(point-extent,0,point+extent,0)
   grad.addColorStop(0,a+'00');grad.addColorStop(.5,white);grad.addColorStop(1,a+'00')
   rect(point-extent,yy-.017,extent*2,.034,grad,.88)
 }
 const trail=(xx:number,yy:number,to:number,dy:number,width:number,col:string)=>{
   poly([xx,yy+width*.34,xx+.16,yy-width*.45,to-.44,yy+dy-width*.16,to,yy+dy,to-.68,yy+dy+width*.14,xx+.27,yy+width*.48],col,.9)
 }
 if(ease<1){
   const mid=['epic','reel','whisper','frame'].includes(kind)
   g.beginPath();g.rect(mid?m-(w*.5+1.4)*ease:x-1.3,y-.6,(w+2.8)*ease,h+1.2);g.clip()
 }
 switch(kind){
  case 'court':
    wash('#1e1814',.71)
    rule([x-.17,b+.02,r+.38,b+.02],a,.022)
    rule([x-.27,y+.04,x-.27,b-.04],a,.027)
    diamond(x-.27,0,.11);diamond(x-.27,0,.061,ink)
    for(const yy of [y+.04,b-.04])diamond(x-.27,yy,.047)
    rule([x-.14,b+.093,x+.58,b+.093],a,.014)
    sheen(x+total*w,b+.02,.69);break
  case 'ink':case 'enemy':{
    const black=kind==='ink'?'#111d22':'#240b18'
    trail(x-.44,.05,r+1.15,-.15,h*1.52,black)
    trail(x-.31,y+.24,r+.95,-.19,.58,black)
    trail(x-.27,b-.33,r+.68,-.04,.74,black)
    for(let i=0;i<6;i++)trail(x-.29+i*.07,b-.03+i*.026,r+.53-i*.19,-.12,.026,i===1?a:black)
    const seal=kind==='ink'?'#bf3c25':a
    g.save();g.translate(x-.31,y+.23);g.rotate(-.14)
    rect(-.12,-.2,.24,.4,seal);rule([-.065,-.14,-.065,.13,.055,.13,.055,-.11,-.08,-.11],white,.016)
    rule([-.05,.01,.073,.01],white,.02);g.restore()
    if(kind==='enemy')for(let i=0;i<3;i++)trail(x-.17+i*.09,b+.04,x+.31+i*.14,-h-.06,.034,a)
    break
  }
  case 'jade':
    wash('#052629',.9)
    ring(x-.33,0,.157,a,.036);ring(x-.33,0,.222,a,.012);diamond(x-.33,0,.07,white)
    for(const k of [-1,1]){rule([x-.33,k*.24,x-.33,k*(h*.5-.13),x-.2,k*(h*.5),r+.05,k*(h*.5)],a,.018);diamond(r+.05,k*h*.5,.044)}
    sheen(r-total*w,y,.55);break
  case 'target':
    poly([x-.31,y-.09,r+.3,y-.09,r+.3,b-.13,r+.04,b+.11,x-.31,b+.11],ink,.8)
    corners(x-.28,y-.09,w+.57,h+.18)
    for(let i=0;i<6;i++)rect(r-.6+i*.095,y-.14,.052,.076,a,i%3===0?1:.45)
    rect(x-.26,y+.18,.037,h-.36,a,.58)
    sheen(x+total*w,b+.1,.5);break
  case 'dispatch':
    rect(x-.22,y-.08,w+.58,h+.15,'#071f40',.84)
    rect(x-.22,y-.08,.068,h+.15,a)
    rect(x-.22,b+.07,w+.58,.04,a,.6)
    for(let i=0;i<4;i++)rect(r+.06+i*.063,b-.15,.021,.118,a,.45+i*.15)
    rect(x-.21,y-.11,w*total,.031,white,.68);break
  case 'street':case 'manga':{
    const bg=kind==='manga'?a:'#edfc92'
    poly([x-.11,y-.09,r+.47,y-.19,r+.06,b+.16,x-.48,b+.24],ink,.96)
    poly([x-.02,y-.12,r+.39,y-.18,r+.02,b+.02,x-.31,b+.07],bg)
    for(let i=0;i<3;i++)rule([x-.35+i*.07,b-.44,x-.03+i*.07,y-.17],ink,.025)
    if(kind==='manga'){poly([r-.72,b,r-.28,b+.41,r-.24,b-.08],a);diamond(r+.28,y,.14,white)}
    break
  }
  case 'glass':
    wash('#131c29',.79);rule([x-.14,y,x-.14,b],a,.045)
    for(let i=0;i<3;i++)rect(x-.28,y+i*.12,.055,.055,a,.98-i*.28)
    rule([x,b+.085,x+w*.48,b+.085],a,.018);break
  case 'slate':
    rect(x-.18,y-.07,w+.45,h+.14,white,.96)
    rect(x-.28,y-.07,.1,h+.14,a)
    rect(r+.14,y+.07,.05,.05,ink)
    rect(r+.14,y+.16,.05,.05,a)
    break
  case 'interview':
    wash('#09131b',.45);rect(x-.21,y+.06,.052,h-.12,a)
    rect(x-.21,b-.075,.052,.048,white);break
  case 'badge':
    poly([x-.31,y+.08,x-.08,y-.15,r+.21,y-.15,r+.21,b-.07,r-.03,b+.15,x-.31,b+.15],'#211436',.93)
    rule([x-.31,y+.43,x-.31,y+.08,x-.08,y-.15,x+.78,y-.15],a,.051)
    rule([r-.78,b+.15,r-.03,b+.15,r+.21,b-.07],a,.047)
    for(let i=0;i<3;i++)diamond(r-.38+i*.12,y-.16,.041,white);break
  case 'memory':
    rect(x-.22,y-.1,w+.46,h+.22,'#ffeac6',.97)
    rule([x-.22,b+.05,r+.24,b+.05],'#bf8e64',.018)
    for(let i=0;i<Math.ceil(h*4);i++)rect(x-.17,y+.04+i*.24,.058,.102,'#745337',.62)
    g.save();g.translate(r+.07,y+.12);g.rotate(.24);ring(0,0,.156,a);ring(0,0,.119,a,.012)
    rule([-.095,-.021,.095,-.021],a,.019);rule([-.073,.037,.073,.037],a,.021);g.restore();break
  case 'map':
    wash('#082628',.8)
    ring(x-.36,-.12,.17,a,.055);diamond(x-.36,-.12,.056)
    rule([x-.495,-.018,x-.36,.214,x-.225,-.018],a,.046)
    rule([x-.36,.29,x-.36,b,x+.17,b],a,.019)
    for(let i=0;i<5;i++)rect(x+.25+i*.092,b-.01,.047,.02,a,.8-i*.125);break
  case 'alert':
    rect(x-.27,y-.13,w+.54,h+.26,'#250a10',.94)
    rect(x-.27,y-.13,w+.54,.06,a)
    for(let i=0;i<Math.floor((w+.41)/.21);i++){
      const xx=x-.27+i*.21
      poly([xx,b+.13,xx+.067,b+.025,xx+.172,b+.025,xx+.1,b+.13],a,.85)
    }break
  case 'epic':
    for(const yy of [y-.08,b+.08]){
      rule([x-.48,yy,m-.17,yy],a,.016);rule([m+.17,yy,r+.48,yy],a,.016)
      diamond(m,yy,.081);diamond(x-.48,yy,.05);diamond(r+.48,yy,.05)
      sheen(x+total*w,yy,.8)
    }break
  case 'record':
    rect(x-.36,y-.1,w+.7,h+.2,ink,.72);corners(x-.35,y-.1,w+.69,h+.2,white)
    ring(x-.17,y+.12,.055,a,.065)
    for(let i=0;i<8;i++)rect(r+.09,y+.25+i*.142,.07,.04,a,i<total*8?.94:.26)
    break
  case 'frame':corners(x-.32,y-.15,w+.64,h+.3,a);rule([x,b+.15,r,b+.15],a,.015,.7);break
  case 'reel':
    for(const yy of [y-.15,b+.09]){
      rect(x-.34,yy,w+.68,.065,white,.55)
      for(let i=0;i<Math.floor((w+.5)/.21);i++)rect(x-.32+i*.21,yy,.08,.065,ink,.8)
    }break
  case 'whisper':
    rule([m-.59,b+.04,m+.59,b+.04],white,.015,.82)
    diamond(m,b+.04,.052,a);break
 }
 g.restore()
}
