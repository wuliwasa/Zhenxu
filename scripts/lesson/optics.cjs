// A compact original vector lesson. No downloaded footage, fonts or audio.
const {createCanvas}=require('../../frame/node_modules/@napi-rs/canvas')
const width=1280,height=720,pi=Math.PI,tau=2*pi
const canvas=createCanvas(width,height),g=canvas.getContext('2d')
function path(r){g.beginPath();g.arc(0,0,r,0,tau)}
function disc(r,color){path(r);g.fillStyle=color;g.fill()}
function rim(r,color,line=1){g.strokeStyle=color;g.lineWidth=line;path(r);g.stroke()}
function grad(q,colors){colors.forEach((c,i)=>q.addColorStop(i/(colors.length-1),c));return q}
function stripe(r,a,colors){const x=r*Math.cos(a),y=r*Math.sin(a);return grad(g.createLinearGradient(-x,-y,x,y),colors)}
const metal=['#10131c','#323e4b','#090d10','#090d10','#425061','#a1b6c1','#32404e','#11151c']
const copper=['#5c2c18','#ffcf93','#f08c40','#9c4521','#ffe4b0','#c85922']
const silver=['#172131','#8494a4','#e2f7fd','#515a68','#16191d','#97afba']
function ticks(r,n,length,angle,color,thick,major=10){
 g.save();g.rotate(angle);g.strokeStyle=color;g.lineWidth=thick;g.beginPath()
 for(let i=0;i<n;i++){
  const a=tau*i/n,x=Math.cos(a),y=Math.sin(a),p=r-length*(i%major===0?1.9:1)
  g.moveTo(x*r,y*r);g.lineTo(x*p,y*p)
 }
 g.stroke();g.restore()
}
function assembly(t,k){
 const a=t*.94+.44*k
 const brass=stripe(328,a,copper),shine=stripe(330,a,silver),body=stripe(330,a,metal)
 // The stepped barrel and its highlights are offset by depth.
 for(let j=16;j>0;j--){
   g.save();g.translate(j*7,j*1.68)
   const r=292-34*Math.cos(j*.67)
   disc(r,j===8?brass:body);rim(r,shine,j===1?1:.57)
   if(j===15||j===10)ticks(r,205,18,t*.21,shine,2)
   g.restore()
 }
 disc(335,body);rim(333,shine,3)
 ticks(329,300,12,a*.2,shine,2.8,300)
 rim(309,brass,6);disc(303,'#111722');rim(302,shine,2)
 ticks(294,144,9,-t*.47,shine,2,6)
 rim(271,'#2d3e50',1.2)
 g.save();g.rotate(-t*.47)
 for(let j=0;j<12;j++){
  g.rotate(tau/12);g.fillStyle=j===1?'#faab62':'#cee8ed';g.beginPath()
  g.moveTo(-4,-263);g.lineTo(4,-263);g.lineTo(0,-253);g.fill()
 }
 g.restore()
 disc(249,body);rim(247,brass,3);rim(236,shine,1.4)
 disc(231,grad(g.createRadialGradient(0,0,0,0,0,231),['#03060a','#102535','#0d1a25','#164754','#07141c']))
 g.save();path(220);g.clip()
 const opening=42+82*(.5+.5*Math.cos(t*4.2+k))
 g.rotate(a*.4)
 for(let j=0;j<11;j++){
  g.rotate(tau/11)
  g.beginPath()
  g.moveTo(opening,-opening*.30);g.lineTo(260,-160);g.lineTo(260,240)
  g.quadraticCurveTo(184,124,opening,opening*.30);g.closePath()
  g.fillStyle=grad(g.createLinearGradient(46,-32,192,33),['#213542','#101b23','#315060'])
  g.fill();g.strokeStyle='#6b8992';g.lineWidth=1.3;g.stroke()
 }
 disc(opening+.7,'#02070c')
 g.restore()
 rim(219,'#6a98a3',2)
 for(let j=0;j<5;j++)rim(208+j*5.5,'#223846',1)
 g.save();path(231);g.clip()
 const gl=grad(g.createRadialGradient(-80,-100,2,-60,-80,218),['#b9ffff48','#26bea82e','#00b4d100','#378faf24'])
 disc(235,gl)
 g.rotate(a*.58)
 for(let i=0;i<3;i++){
   g.beginPath();g.ellipse(-47+7*i,-120-3*i,83-3*i,17-3*i,.12,0,tau)
   g.fillStyle=['#dfeef449','#98d1e526','#82d9fc42'][i];g.fill()
 }
 g.restore()
 g.save();g.rotate(-.9+t*.6);g.fillStyle='#ffae64';g.fillRect(-4,-310,8,29);g.restore()
}
function picture(k,frame,count){
 const u=frame/(count-1),t=u*u*(3-2*u)
 const [x,y,z,angle,ratio,travel]=[
   [620,370,.77,-.2,.78,92],[470,625,2.26,.4,.94,100],[-61,480,2.58,.86,.95,150],
   [612,345,1.04,.04,1,48],[670,934,2.43,-.25,.91,64],[1185,277,2.13,.33,.78,92],
   [666,365,.93,-.81,.68,162],[464,597,1.9,.27,.92,122],[901,358,.81,-.37,.66,80]
 ][k]
 g.fillStyle=grad(g.createLinearGradient(0,0,width,height),['#05090f','#122839','#06131d']);g.fillRect(0,0,width,height)
 g.save();g.translate(720+146*Math.cos(2*t),210);disc(910,grad(g.createRadialGradient(0,0,1,0,0,910),['#3687976e','#06172700']));g.restore()
 g.save();g.translate(x+travel*(t-.5),y-28*t);g.rotate(angle+.15*t);g.scale(z*(1.06-.08*t)*(ratio+k%2*t*.032),z*(1.06-.08*t))
 assembly(t,k)
 g.restore()
 if(!k){g.fillStyle='rgba(0,4,9,'+(.87*(1-t))+')';g.fillRect(0,0,width,height)}
 return canvas
}
module.exports={picture,width,height}
