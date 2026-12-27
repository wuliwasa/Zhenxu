import {type Asset,assert,primaryInput} from '../core/model'
import {fromReel,type PlateReel} from '../core/plate-clips'
import type {Thing,World} from '../core/world'
import {plateReady,plateSources} from '../core/plates'
import {galleries,gallery,makePlate,reshape,swapPlate,gridMode} from '../core/plate-kit'
export function plateRequest(t:string,revise:boolean){
 const found=galleries.findIndex(v=>t.includes(v))
 if(found>=0)return found
 if(!/(?:三维|3d)(?:的)?(?:画屏|影像|曲面屏|影集|相册|视频墙|贴图|照片墙|全景球)|第\d+(?:块|个|层)?画屏/i.test(t))return
 if(revise)return -1
 return /曲面屏/.test(t)?1:/影集|相册/.test(t)?2:/照片墙|视频墙/.test(t)?3:/全景球/.test(t)?4:0
}
export const screenNumber=(t:string)=>Number(t.match(/第(\d+)(?:块|个|层)?(?:三维)?画屏/)?.[1])||1
const inputNumber=(t:string)=>Number(t.match(/第(\d+)(?:份|个|段|张)(?:素材|视频|图片|照片|影像)/)?.[1])
const adding=(t:string)=>/(?:叠加|新增|添加|再加|加上|新建|增加)(?:一层|一块|1层|1块)?(?:三维)?(?:画屏|影像)/.test(t)
const replacing=(t:string)=>/(?:换成|换为|替换|更换)(?:来源|为|成|用|素材|画屏|画面|到|的)*第\d+(?:份|个|段|张)/.test(t)
export function plateInputs(media:Asset[],ids:string[],t:string){
 const selected=ids.length?ids.map(id=>media.find(a=>a.id===id)):media.filter(primaryInput)
 const visuals=selected.filter(plateReady)
 const rank=inputNumber(t)
 if(!rank)return visuals
 assert(visuals[rank-1],'请检查已选图片或视频的序号。')
 return [visuals[rank-1]]
}
export function checkScreenGrants(world:World,ids:string[],external:boolean){
 const refs=plateSources(world)
 if(refs.length&&external)assert(refs.every(id=>ids.includes(id)),'请在任务的已授权素材中一并选择画屏引用的原始影像。')
 return refs
}
export function applyScreens(d:World,t:string,index:number,inputs:Asset[],existing:boolean,reel?:PlateReel){
 const name=galleries[index]
 if(!existing){
    assert(inputs.length,'请在素材库选择本次要使用的图片、视频或透明图层。')
    const next=reel?fromReel(d,reel,index===0&&!t.includes(galleries[0])?reel.layout:index):gallery(d,inputs,index)
    Object.assign(d,next)
 }else if(adding(t)){
    assert(inputs.length,'请把要添加的原始影像也放入本次素材选择。')
    d.nodes.push(makePlate(inputs[0],d))
 }else if(index>0&&gridMode(index)){
    throw Error('调整已有合成时会保留其他节点。需更换整套影像排版时，请使用“新建三维相册”或“新建多屏画廊”。')
 }
 const layers=d.nodes.filter(n=>n.plate)
 let item=existing&&adding(t)?layers.at(-1):layers[screenNumber(t)-1]
 assert(item&&item.plate,'没有找到该画屏，请先在三维合成中添加影像。')
 assert(!item.locked,'该画屏已锁定。')
 if(existing&&replacing(t)&&!adding(t)){
    assert(inputNumber(t)&&inputs.length,'请明确替换画屏所用的素材序号。')
    const i=d.nodes.indexOf(item)
    item=swapPlate(item,inputs[0]);d.nodes[i]=item
 }
 const number=(label:string)=>new RegExp('(?:'+label+')(?:调整为|改为|改成|调至|调到|设为|为|到|=|:|：)?([+-]?[0-9]+(?:\\.[0-9]+)?)(%?)','i').exec(t)
 const read=(label:string)=>{
   const match=number(label)
   return match?Number(match[1])/(match[2]?100:1):undefined
 }
 const shape=/球面|全景球|影像球体/.test(t)?'sphere':/立方体|立方映像/.test(t)?'box':/平面画屏|平面映射|曲面屏|弧幕环绕/.test(t)?'sheet':undefined
 const group=/(?:所有|全部|每个|每块)画屏/.test(t)?layers:[item]
 for(const q of group){
   assert(!q.locked,'有画屏已锁定，请分开调整。')
   if(shape&&shape!==q.plate!.shape)Object.assign(q,reshape(q,shape))
   const p=q.plate!
   if(/曲面屏|弧幕环绕/.test(t)&&!p.bend)p.bend=75
   if(/平面画屏|平面映射/.test(t))p.bend=0
   if(/关闭浮雕|移除浮雕|取消浮雕/.test(t))p.relief=0
   else if(name==='明暗浮雕'&&!p.relief){p.relief=180;p.lit=true}
   p.bend=read('画屏弧度|弯曲角度|弧度')??p.bend
   p.relief=read('浮雕强度|浮雕高度|明暗浮雕')??p.relief
   p.start=read('画屏起点|素材起点|取样起点')??p.start
   p.speed=read('画屏速度|影像速度')??p.speed
   p.alpha=read('透明阈值')??p.alpha
   p.anchorX=read('水平取景')??p.anchorX;p.anchorY=read('垂直取景')??p.anchorY
   p.quality=read('取样上限')??p.quality
   q.w=read('画屏宽度')??q.w;q.h=read('画屏高度')??q.h;q.d=read('画屏深度')??q.d
   if(/照明开启|开启(?:场景)?照明|接受(?:场景)?照明|开启灯光/.test(t))p.lit=true
   if(/关闭(?:场景)?照明|保留原色|恢复原色/.test(t)){p.lit=false;q.material.front='#ffffff'}
   if(/取消翻转|恢复朝向/.test(t))p.flip=false
   else if(/水平翻转/.test(t))p.flip=true
   if(/定格取帧|画屏定格/.test(t))p.play='still'
   else if(/末尾隐藏/.test(t))p.play='hide'
   else if(/末尾停住|不循环|关闭循环/.test(t))p.play='hold'
   else if(/循环播放|画屏循环/.test(t))p.play='repeat'
   if(/铺满裁切|铺满画屏/.test(t))p.fit='crop'
   if(/完整保留画面|完整显示画面|保留全画面/.test(t)){assert(p.shape==='sheet','保留全画面需使用画屏');p.fit='contain'}
   if(/拉伸适配/.test(t))p.fit='stretch'
   if((p.bend||p.relief)&&p.shape!=='sheet'){
      if(/画屏弧度|浮雕高度|浮雕强度/.test(t))throw Error('请先换成平面画屏，再设置弧度或浮雕。')
      p.bend=p.relief=0
   }
 }
 return item
}
