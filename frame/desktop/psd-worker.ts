import {workerData as job,parentPort as port} from 'node:worker_threads'
import {promises as f} from 'node:fs'
import path from 'node:path'
import {type Layer,type LayerMaskData,type PixelData,readPsd,initializeCanvas} from 'ag-psd'
import {imageEngine} from './pictures'
import {clamp,assert} from '../core/model'
import type {LayerInfo,LayerItem,LayerOptions,LayerResult} from '../core/psd'
import type {Blend} from '../core/looks'
const blend:Record<string,Blend>={normal:'normal','pass through':'normal',multiply:'multiply',screen:'screen',lighten:'lighten',darken:'darken','linear dodge':'addition',overlay:'overlay',difference:'difference','hard light':'hardlight','soft light':'softlight'}
const cap=1024**2*950
initializeCanvas(()=>{throw Error('仅支持位图数据')},(width,height)=>{
 assert(width*height<=77500000&&width>0&&height>0,'单层解码像素过多，请在设计文件中缩小此图层')
 return {width,height,data:new Uint8ClampedArray(width*height*4),colorSpace:'srgb'} as ImageData
})
type Item={info:LayerItem;layer:Layer;masks:LayerMaskData[];clip?:Layer}
function flatten(children:Layer[],warnings:Set<string>){
 const out:Item[]=[]
 function walk(layers:Layer[],names:string[],key:string,hidden:boolean,opacity:number,masks:LayerMaskData[]){
   let base:Layer|undefined
   for(const [j,l] of layers.entries()){
     const name=(l.name||'图层 '+(j+1)).replace(/[\u0000-\u001f]/g,' ').slice(0,130)||'图层'
     const hide=!!l.hidden||hidden
     const gain=clamp((l.opacity??1)*opacity*(l.fillOpacity??1),0,1)
     const more=l.mask&&!l.mask.disabled?[...masks,l.mask]:masks
     if(l.vectorMask||l.adjustment||l.effects||l.realMask)warnings.add('矢量蒙版、调整层和图层样式可能仅保存在原稿合并图中。')
     if(l.children){
       if((l.blendMode&&l.blendMode!=='pass through'&&l.blendMode!=='normal')||gain!==1)warnings.add('组透明度按子层分配，特殊的组混合效果可能与原稿不同。')
       walk(l.children,[...names,name],key+'/'+j,hide,gain,more)
       base=undefined
       continue
     }
     const x=l.left||0,y=l.top||0,w=(l.right||0)-x,h=(l.bottom||0)-y
     const usable=w>0&&h>0&&w<=16384&&h<=16384&&w*h<=77500000
     if(!usable)warnings.add('空图层或超大图层无法拆出，已在列表中标记。')
     if(l.text)warnings.add('原稿文字以原有像素外观导入，文字内容另存到素材备注。')
     const op=l.blendMode||'normal',supported=Object.hasOwn(blend,op)
     if(!supported)warnings.add('不支持的混合模式将按正常模式导入，可在效果面板调整。')
     if(l.clipping&&!base)warnings.add('跨组剪贴无法还原，请对照合并图检查。')
     if(l.mask?.userMaskFeather)warnings.add('额外的蒙版羽化可能需要手工调整。')
     const info:LayerItem={index:out.length,name,group:names.join(' / ').slice(0,200),groupKey:key||undefined,x,y,w,h,opacity:gain,blend:supported?blend[op]:'normal',hidden:hide||!!l.clipping&&!!base?.hidden,clipped:!!l.clipping,mask:!!more.length,sourceText:l.text?.text?.slice(0,1300),usable,note:supported?undefined:op}
     out.push({layer:l,info,masks:more,clip:l.clipping?base:undefined})
     if(!l.clipping)base=l
   }
 }
 walk(children,[],'',false,1,[])
 return out
}
function raw(image:PixelData){
 assert(image.data.BYTES_PER_ELEMENT===1&&image.data.length===image.width*image.height*4,'图像应为 RGB 8 位 / 通道')
 return Buffer.from(image.data.buffer,image.data.byteOffset,image.data.byteLength)
}
function layerPixels(item:Item){
 const {layer:l,info,masks,clip}=item,img=l.imageData
 assert(img,'图层「'+info.name+'」缺少像素数据，可改用原稿合并图。')
 const {width:w,height:h}=img
 const data=Buffer.from(raw(img))
 // Masks use document coordinates. Fold in group coverage and a clipping base before encoding.
 const applyMask=(pixels:PixelData,x:number,y:number,channel:number,outside:number,density:number)=>{
   const {width:sw,height:sh}=pixels
   const buf=raw(pixels)
   for(let row=0;row<h;row++){
      const sy=row+info.y-y
      for(let col=0,at=row*w*4+3;col<w;col++,at+=4){
        if(!data[at])continue
        const sx=col+info.x-x
        const cover=sx<0||sx>=sw||sy<0||sy>=sh?outside:buf[(sy*sw+sx)*4+channel]
        data[at]=Math.round(data[at]*(1-density+density*cover/255))
      }
   }
 }
 for(const m of masks)if(m.imageData)applyMask(m.imageData,m.left||0,m.top||0,0,m.defaultColor??255,clamp(m.userMaskDensity??1,0,1))
 if(clip?.imageData){
    applyMask(clip.imageData,clip.left||0,clip.top||0,3,0,1)
    const m=clip.mask
    if(m?.imageData&&!m.disabled)applyMask(m.imageData,m.left||0,m.top||0,0,m.defaultColor??255,clamp(m.userMaskDensity??1,0,1))
 }
 return data
}
async function processDocument(){
 const buffer=await f.readFile(job.file)
 const options:LayerOptions|undefined=job.options
 const doc=readPsd(buffer,{skipLayerImageData:!options||options.mode==='image',skipCompositeImageData:!!options&&options.mode==='layers'&&!options.reference,skipThumbnail:true,skipLinkedFilesData:true,useImageData:true,imageResourcesWhitelist:[],totalMemoryLimit:cap})
 const warnings=new Set<string>(),items=flatten(doc.children||[],warnings)
 const w=doc.width,h=doc.height
 const merged=doc.imageData
 const sharp=imageEngine()
 if(!options){
    const thumb=merged?'data:image/png;base64,'+(await sharp(raw(merged),{raw:{width:w,height:h,channels:4}}).resize({width:520,height:355,fit:'inside',withoutEnlargement:true}).png().toBuffer()).toString('base64'):undefined
    return {name:path.basename(job.file),token:'',w,h,layers:items.map(x=>x.info),thumb,merged:!!merged,warnings:[...warnings]} as LayerInfo
 }
 const wanted=new Set(options.ids),results:LayerResult[]=[]
 const list=options.mode==='layers'?items.filter(x=>wanted.has(x.info.index)):[]
 const count=list.length+(options.reference||options.mode==='image'?1:0)
 const put=async(index:number,pixels:Buffer,x:number,y:number,width:number,height:number)=>{
    const W=Math.ceil(Math.max(2,width,w*.021)/2)*2,H=Math.ceil(Math.max(2,height,h*.021)/2)*2
    const left=Math.floor((W-width)/2),top=Math.floor((H-height)/2)
    const target=path.join(job.dir,index<0?'merged.png':String(index).padStart(4,'0')+'.png')
    const base=sharp(pixels,{raw:{width,height,channels:4}})
    if(width!==W||height!==H)base.extend({left,top,right:W-left-width,bottom:H-top-height,background:{r:0,g:0,b:0,alpha:0}})
    await base.png({compressionLevel:4}).toFile(target)
    results.push({index,file:target,x:x-left,y:y-top,w:W,h:H})
    port!.postMessage({v:results.length/count})
 }
 if(options.reference||options.mode==='image'){
    assert(merged,'找不到原稿合并图，请改用分层模式')
    await put(-1,raw(merged),0,0,w,h)
 }
 for(const item of list){
    const b=item.info
    await put(b.index,layerPixels(item),b.x,b.y,b.w,b.h)
 }
 return results
}
processDocument().then(result=>port!.postMessage({result}),e=>port!.postMessage({error:'读取设计稿失败 · '+e.message}))
