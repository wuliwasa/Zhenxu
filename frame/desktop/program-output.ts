
import {BrowserWindow,screen,type Display} from 'electron'
import {randomUUID} from 'node:crypto'

type Ticket={key:string;time:number;display:Display;fullscreen:boolean;stay:boolean}
let pending:Ticket|undefined
let program:BrowserWindow|undefined
let master:BrowserWindow|undefined
const displays=()=>screen.getAllDisplays()
export function closeProgram(){
 pending=undefined
 if(program&&!program.isDestroyed())program.destroy()
 program=undefined
}
export function outputOptions(){
 const src=master&&!master.isDestroyed()?screen.getDisplayMatching(master.getBounds()):screen.getPrimaryDisplay()
 const current=program&&!program.isDestroyed()?screen.getDisplayMatching(program.getBounds()):undefined
 return {
  screens:displays().map((d,i)=>({id:d.id,name:d.label||'显示器 '+(i+1),w:Math.round(d.size.width*d.scaleFactor),h:Math.round(d.size.height*d.scaleFactor),source:d.id===src.id})),
  active:current?.id,full:!!program?.isFullScreen(),pinned:!!program?.isAlwaysOnTop()
 }
}
export function prepareProgram(x:{screen:number;full?:boolean;stay?:boolean}){
 const d=displays().find(g=>g.id===x.screen)
 if(!d||!master||master.isDestroyed())throw Error('没有找到所选显示器，请重新选择')
 closeProgram()
 const key='zx-output-'+randomUUID()
 pending={key,time:Date.now(),display:d,fullscreen:x.full===true,stay:x.stay===true}
 return key
}
export function flipProgram(){
 if(!program||program.isDestroyed())return false
 program.setFullScreen(!program.isFullScreen())
 return true
}
export function mountProgramWindow(wnd:BrowserWindow,testing:boolean,notify:(name:string,value:unknown)=>void){
 master=wnd
 let opening:Ticket|undefined
 wnd.webContents.setWindowOpenHandler(d=>{
  const item=pending
  pending=undefined
  if(!item||d.url!=='about:blank'||d.frameName!==item.key||Date.now()-item.time>3000)return {action:'deny'}
  opening=item
  const r=item.display.workArea,width=Math.min(1120,Math.round(r.width*.69)),height=Math.min(Math.round(width*9/16)+39,Math.round(r.height*.78))
  return {action:'allow',overrideBrowserWindowOptions:{
    title:'帧序 · 独立监看',show:false,frame:true,autoHideMenuBar:true,backgroundColor:'#000000',alwaysOnTop:item.stay,
    width,height,x:r.x+Math.round((r.width-width)*.5),y:r.y+Math.round((r.height-height)*.5),
    minWidth:310,minHeight:220,resizable:true,fullscreenable:true,skipTaskbar:testing,
    webPreferences:{nodeIntegration:false,webSecurity:true,contextIsolation:true,sandbox:true,backgroundThrottling:false,devTools:false}
  }}
 })
 wnd.webContents.on('did-create-window',(child,details)=>{
   const item=opening
   opening=undefined
   if(!item||details.frameName!==item.key){child.destroy();return}
   program=child
   child.setMenu(null)
   child.webContents.setWindowOpenHandler(()=>({action:'deny'}))
   child.webContents.on('will-navigate',e=>e.preventDefault())
   child.webContents.on('will-attach-webview',e=>e.preventDefault())
   child.webContents.on('will-frame-navigate',e=>e.preventDefault())
   child.webContents.setAudioMuted(true)
   child.webContents.on('will-redirect',e=>e.preventDefault())
   const update=()=>{if(!wnd.isDestroyed())notify('program',outputOptions())}
   child.on('enter-full-screen',update)
   child.on('leave-full-screen',update)
   child.webContents.on('render-process-gone',()=>{if(!child.isDestroyed())child.destroy()})
   child.once('closed',()=>{
     if(program!==child)return
     program=undefined
     if(!wnd.isDestroyed())wnd.webContents.setBackgroundThrottling(!testing)
     update()
   })
   if(testing){child.setIgnoreMouseEvents(true);child.setOpacity(.01)}
   if(item.fullscreen)child.setFullScreen(true)
   wnd.webContents.setBackgroundThrottling(false)
   child.showInactive()
   update()
 })
 function detached(){
   if(!program||program.isDestroyed())return
   closeProgram()
   notify('warning','显示器已断开，独立监看已关闭。')
 }
 screen.on('display-removed',detached)
 wnd.on('closed',()=>{master=undefined;screen.removeListener('display-removed',detached);closeProgram()})
 wnd.webContents.on('render-process-gone',closeProgram)
}
