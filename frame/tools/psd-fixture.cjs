const path=require('path'),fs=require('fs')
const {writePsdBuffer,initializeCanvas}=require('ag-psd')
initializeCanvas(()=>{throw Error('no')},(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}))
const raster=(w,h,fn)=>{
 const a=new Uint8ClampedArray(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)a.set(fn(x,y),(y*w+x)*4)
 return {width:w,height:h,data:a}
}
const blue=[0,38,224,255],red=[235,5,0,255]
const psd={width:640,height:360,children:[
 {name:'蓝色底层',imageData:raster(640,360,()=>blue)},
 {name:'前景',opened:true,children:[
 {name:'矩形 · 遮罩',left:80,top:120,imageData:raster(160,120,()=>red),mask:{left:80,top:120,defaultColor:0,imageData:raster(160,120,x=>x>=80?[0,0,0,255]:[255,255,255,255])}},
 {name:'半透明块',opacity:128/255,left:330,top:130,imageData:raster(180,90,()=>red)},
 {name:'隐藏图层',hidden:true,left:0,top:0,blendMode:'multiply',imageData:raster(90,40,()=>[120,102,33,255])}
 ]}],imageData:raster(640,360,(x,y)=>x>=80&&x<160&&y>=120&&y<240?red:x>=330&&x<510&&y>=130&&y<220?[118,22,112,255]:blue)}
const file=path.resolve(__dirname,'../../bench/分层样张.psd')
fs.writeFileSync(file,writePsdBuffer(psd))
console.log(file,fs.statSync(file).size)
