
import {contextBridge,ipcRenderer,webUtils} from 'electron'
contextBridge.exposeInMainWorld('zx',{
  call:(name:string,data?:any)=>ipcRenderer.invoke('studio',name,data),
  on:(handler:(e:string,x:any)=>void)=>{const fn=(_:unknown,name:string,data:any)=>handler(name,data);ipcRenderer.on('event',fn);return ()=>ipcRenderer.removeListener('event',fn)},
  paths:(files:File[])=>files.map(f=>webUtils.getPathForFile(f)).filter(Boolean),
  copy:(text:string)=>ipcRenderer.invoke('studio','clipboard',text)
})
