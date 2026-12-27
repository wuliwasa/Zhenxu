/** Generate an original, repeatable camera calibration plate. Actual camera
 * rays hit the plane in world space. No solver routines are used to produce it. */
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const T=require('three'),{createCanvas}=require('@napi-rs/canvas')
async function make(bench,hd=false){
 const W=hd?1920:960,H=hd?1080:540,N=hd?150:75,lens=40,gate=24,ar=16/9,height=600,K=H*lens/gate
 const ff=path.resolve('../deps/media/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe')
 const label=hd?'平面相机跟踪-底片':'相机标定',clip=path.join(bench,label+'.mp4'),out=path.join(bench,label+'.json')
 const width=height*ar,tw=1280,th=720
 const c=createCanvas(tw,th),g=c.getContext('2d')
 let seed=378293
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
 const grad=g.createLinearGradient(80,0,1050,810)
 grad.addColorStop(0,'#315764');grad.addColorStop(.4,'#142935');grad.addColorStop(1,'#276c70')
 g.fillStyle=grad;g.fillRect(0,0,tw,th)
 function rect(x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h)}
 function line(x,y,X,Y,color,size=2){g.strokeStyle=color;g.lineWidth=size;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke()}
 for(let i=0;i<2800;i++){
    const x=random()*tw,y=random()*th,n=2+random()*13
    rect(x,y,n,n*.7,random()>.5?'#8dbbc437':'#020f2490')
 }
 for(let i=0;i<=tw;i+=40)line(i,0,i,th,'#88cccc4a')
 for(let i=0;i<=th;i+=40)line(0,i,tw,i,'#88cccc4a')
 for(let j=0;j<9;j++)for(let i=0;i<16;i++){
    const x=40+80*i,y=40+80*j
    if(i<1||i>=15||j===0||j===8||random()<.4){
       const hue=random()<.8?'#a9ede2':'#f9a751'
       line(x-9,y,x+9,y,hue,3);line(x,y-9,x,y+9,hue,3)
       if(random()<.6)rect(x+13,y+12,6,6,'#e9f4e8')
    }
 }
 g.strokeStyle='#9af8e3';g.lineWidth=7;g.strokeRect(4,4,tw-8,th-8)
 for(let i=0;i<4;i++){
    const x=i===0||i===3?35:tw-109,y=i<2?35:th-109
    rect(x,y,74,74,'#fcfbdd');rect(x+9,y+9,56,56,'#081820')
    for(let j=0;j<16;j++)if(random()<.55)rect(x+13+(j%4)*12,y+13+(j>>2)*12,12,12,'#fcfbdd')
 }
 for(const [r,width] of [[207,3],[224,1.5],[167,1]]){
    g.lineWidth=width;g.strokeStyle='#8cc3c395';g.beginPath();g.arc(tw*.5,th*.5,r,0,Math.PI*2);g.stroke()
 }
 for(let i=0;i<112;i++){
    const r=i*Math.PI/56,t=i%7?218:205
    line(640+Math.cos(r)*t,360+Math.sin(r)*t,640+Math.cos(r)*225,360+Math.sin(r)*225,'#b2e5eb93',2)
 }
 g.fillStyle='#e2fffb';g.font='bold 34px "Segoe UI"'
 g.fillText('ZX   /   MOTION LAB',150,101)
 g.fillText('04',1060,101)
 g.font='bold 26px "Segoe UI"';g.fillText('CAMERA    16  :  9',161,654)
 g.fillStyle='#feb272';g.fillText('40 mm',991,654)
 const rgba=g.getImageData(0,0,tw,th).data
 const buf=Buffer.alloc(W*H*3),poses=[]
 const proc=cp.spawn(ff,['-nostdin','-hide_banner','-loglevel','error','-f','rawvideo','-s',W+'x'+H,'-pixel_format','rgb24','-r','30','-i','pipe:0','-pix_fmt','yuv420p','-c:v','libx264','-threads','3','-preset','veryfast','-crf','10','-y',clip],{windowsHide:true,stdio:['pipe','ignore','inherit']})
 const finished=new Promise((resolve,reject)=>proc.once('close',n=>n?reject(Error(String(n))):resolve()).once('error',reject))
 for(let f=0;f<N;f++){
    const u=f/(N-1),yaw=-24+40*u,pitch=16+6*Math.sin(Math.PI*u),roll=-8+13*u,distance=2000-380*u
    const cam=new T.PerspectiveCamera(2*Math.atan(.5*gate/lens)*180/Math.PI,W/H,.75,180000)
    const aim=new T.Vector3(130-230*u,12+40*Math.sin(2*u*Math.PI),0)
    const v=new T.Vector3(0,0,distance).applyEuler(new T.Euler(-pitch*Math.PI/180,yaw*Math.PI/180,0,'YXZ'))
    cam.position.copy(aim).add(v);cam.lookAt(aim);cam.rotateZ(roll*Math.PI/180);cam.updateMatrixWorld()
    const corners=[[-1,1],[1,1],[1,-1],[-1,-1]].flatMap(([x,y])=>{
       const p=new T.Vector3(x*width*.5,y*height*.5,0).project(cam)
       return [.5+p.x*.5,.5-p.y*.5]
    })
    if(corners.some(x=>x<.01||x>.99))throw Error('Target leaves frame '+f+' '+corners)
    poses.push({f,q:corners,yaw,pitch,roll})
    const e=cam.matrixWorld.elements
    let at=0
    for(let j=0;j<H;j++)for(let i=0;i<W;i++){
       const a=(i+.5-W*.5)/K,b=(H*.5-j-.5)/K
       const t=-e[14]/(a*e[2]+b*e[6]-e[10])
       const x=((e[12]+(a*e[0]+b*e[4]-e[8])*t)/width+.5)*tw-.5
       const y=(.5-(e[13]+(a*e[1]+b*e[5]-e[9])*t)/height)*th-.5
       if(x>=0&&x<tw-1&&y>=0&&y<th-1){
           const u=x|0,v=y|0,B=(u+tw*v)*4,X=x-u,Y=y-v
           for(let ch=0;ch<3;ch++){
             const ix=B+ch,iy=ix+4*tw
             buf[at++]=Math.round(((1-X)*rgba[ix]+X*rgba[ix+4])*(1-Y)+((1-X)*rgba[iy]+X*rgba[iy+4])*Y)
           }
       }else{
         const l=20+Math.round(8*Math.sin(i*.005+j*.003))
         buf[at++]=l;buf[at++]=l+8;buf[at++]=l+11
       }
    }
    await new Promise((resolve,reject)=>proc.stdin.write(buf,err=>err?reject(err):resolve()))
 }
 proc.stdin.end()
 await finished
 fs.writeFileSync(out,JSON.stringify(poses))
 return {clip,poses}
}
module.exports=make
if(require.main===module)make(path.resolve('../bench')).then(({clip,poses})=>console.log(clip,poses.length,poses[0],poses.at(-1))).catch(e=>{console.error(e);process.exitCode=1})
