
import {useEffect,useState} from 'react'
import {call} from './store'
import {uid} from '../core/model'
export type Feed={url:string;proxy:boolean;alpha:boolean;codec:string;key:string;file:string}
export function useDeliveryPreview(file:string|undefined){
 const [info,I]=useState<Feed>(),[fault,F]=useState(''),[forced,T]=useState('')
 const view=info?.file===file?info:undefined
 useEffect(()=>{
   F('');I(undefined)
   if(!file)return
   let alive=true
   const key=uid()
   call<Feed>('preview-file',{file,key,force:forced===file}).then(res=>{
     if(alive)I({...res,key,file})
     else void call('preview-stop',{key})
   }).catch(e=>{if(alive)F(String(e.message||e).split('Error: ').pop()?.slice(0,170)||'读取失败')})
   return ()=>{alive=false;void call('preview-stop',{key})}
 },[file,forced])
 const onError=()=>{
    if(file&&forced!==file&&!view?.proxy&&!file.endsWith('.wav')){T(file);return}
    F('当前播放器无法解码此文件')
 }
 return {view,failed:fault,onError}
}
export function useDeliveryPixel(view:Feed|undefined,frame:number,on:boolean){
 const [state,U]=useState<{stamp:string;url?:string;error?:string}>()
 const stamp=(view?.key||'')+':'+frame
 useEffect(()=>{
   if(!on||!view)return
   let alive=true
   const timer=window.setTimeout(()=>{
      void call<string>('preview-pixel',{key:view.key,frame}).then(url=>{if(alive)U({stamp,url})}).catch(e=>{if(alive)U({stamp,error:'无法取得该帧，请检查成片是否被移动或更改。'})})
   },70)
   return ()=>{alive=false;clearTimeout(timer)}
 },[view,stamp,on,frame])
 return on&&state?.stamp===stamp?state:undefined
}
