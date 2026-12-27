export type Area='edit'|'fx'|'mix'|'color'
export type Side='L'|'R'
export type Pane=Side|'V'
export type Rail='none'|'tools'|'inspector'|'both'
export type Panels={L:number;R:number;T:number;hideLeft:boolean;hideRight:boolean;flip:boolean;top:boolean;preview:0|1|2;rail:Rail}
export type PanelBook={current:Record<Area,Panels>;saved:{name:string;area:Area;panels:Panels}[]}
export const factory:Panels={L:.233,R:.249,T:.425,hideLeft:false,hideRight:false,flip:false,top:false,preview:1,rail:'none'}
export const limit=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(x,hi))
const bounded=(x:unknown,min:number,max:number,fallback:number)=>typeof x==='number'&&Number.isFinite(x)?limit(x,min,max):fallback

export function order(p:Panels):Pane[]{
 const result:Pane[]=p.flip?['R','L']:['L','R']
 result.splice(p.preview,0,'V')
 return result
}
export const hidden=(p:Panels,k:Pane)=>k==='L'?p.hideLeft:k==='R'?p.hideRight:false
export function availableRail(p:Panels,rail:Rail){
 if(rail==='none')return true
 if(rail==='both')return !p.hideLeft&&!p.hideRight
 const k=rail==='tools'?'L':'R'
 // A tall middle column may never split the timeline into two rectangles.
 return !hidden(p,k)&&(order(p)[1]!==k||p.hideLeft||p.hideRight)
}
export function panels(x?:Partial<Panels>):Panels{
 const p:Panels={L:bounded(x?.L,.14,.41,factory.L),R:bounded(x?.R,.15,.41,factory.R),T:bounded(x?.T,.145,.72,factory.T),hideLeft:x?.hideLeft===true,hideRight:x?.hideRight===true,flip:x?.flip===true,top:x?.top===true,
   preview:x?.preview===0||x?.preview===2?x.preview:1,rail:x?.rail==='tools'||x?.rail==='inspector'||x?.rail==='both'?x.rail:'none'}
 if(p.rail!=='both'&&!hidden(p,p.rail==='tools'?'L':'R')&&!availableRail(p,p.rail))p.rail='both'
 return p
}
export function swapPane(p:Panels,a:Pane,b:Pane){
 const list=order(p).map(k=>k===a?b:k===b?a:k)
 return panels({...p,flip:list.indexOf('R')<list.indexOf('L'),preview:list.indexOf('V') as Panels['preview']})
}
export function readLayouts(x?:Partial<PanelBook>):PanelBook{
 const b=x?.current
 const current={edit:panels(b?.edit),fx:panels(b?.fx),color:panels(b?.color),mix:panels(b?.mix)}
 const used=new Set<string>()
 const saved:PanelBook['saved']=[]
 for(const item of Array.isArray(x?.saved)?x.saved:[]){
  if(!item||typeof item.name!=='string'||typeof item.area!=='string'||!Object.hasOwn(current,item.area)||saved.length>=32)continue
  const name=item.name.trim().slice(0,32)
  if(name&&!used.has(name)){saved.push({name,area:item.area,panels:panels(item.panels)});used.add(name)}
 }
 return {current,saved}
}
export function bounds(p:Panels,width:number,height:number){
 const w=Math.max(620,width),h=Math.max(462,height)
 const minL=p.hideLeft?0:Math.round(Math.min(740,Math.max(.14*w,Math.min(240,w*.23)))),minR=p.hideRight?0:Math.round(Math.min(760,Math.max(.15*w,Math.min(296,w*.278))))
 const gaps=(p.hideLeft?16:6)+(p.hideRight?16:6)
 const space=Math.floor(w-gaps-Math.min(375,w*.39))
 const minT=Math.max(158,Math.ceil(.145*h)),maxT=Math.min(Math.floor(.72*h),Math.max(190,h-272))
 return {minL,minR,maxL:Math.floor(Math.min(740,.41*w,space-minR)),maxR:Math.floor(Math.min(760,.41*w,space-minL)),minT,maxT,w,h,space,gaps}
}
export function geometry(p:Panels,width:number,height:number){
 const {minL,minR,maxL,maxR,minT,maxT,w,h,space,gaps}=bounds(p,width,height)
 let L=p.hideLeft?0:limit(Math.round(w*p.L),minL,maxL),R=p.hideRight?0:limit(Math.round(w*p.R),minR,maxR)
 if(L+R>space){
   L=minL+Math.round((space-minL-minR)*(L-minL)/(L+R-minL-minR))
   R=space-L
 }
 const T=limit(Math.round(h*p.T),minT,maxT)
 return {L,R,T,V:w-gaps-L-R}
}
// All dividers change one pane, keeping the other fixed even after a
// window resize has constrained both requested widths.
export function resizePanel(p:Panels,k:Side|'T',value:number,w:number,h:number){
 const b=bounds(p,w,h),g=geometry(p,w,h)
 if(!Number.isFinite(value))return p
 if(k==='T')return panels({...p,T:limit(value,b.minT,b.maxT)/b.h})
 if(hidden(p,k))return p
 const other=k==='L'?'R':'L'
 const size=limit(value,k==='L'?b.minL:b.minR,Math.min(k==='L'?b.maxL:b.maxR,b.space-g[other]))
 const pin=geometry({...p,[k]:size/b.w},w,h)[other]!==g[other]
 return panels({...p,[k]:size/b.w,...(pin?{[other]:g[other]/b.w}:{})})
}
export function dock(p:Panels){
 const list=order(p)
 const origins=list.map(k=>!hidden(p,k)&&k!=='V'&&(p.rail==='both'||p.rail===(k==='L'?'tools':'inspector')))
 const sides=[0,1].map(i=>list[i+(i>=p.preview?1:0)] as Side)
 const before=(k:Side)=>list.indexOf(k)<p.preview
 // Hidden handles next to a full-height column remain accessible.
 const bar=sides.map(k=>origins[list.indexOf(k)]||hidden(p,k)&&origins.some(Boolean))
 let from=p.preview,to=p.preview
 while(from>0&&!origins[from-1]&&!bar[from-1])from--
 while(to<2&&!origins[to+1]&&!bar[to])to++
 const top=[list[0],'splitA',list[1],'splitB',list[2]]
 const row=(area:string)=>top.map((name,i)=>i>=2*from&&i<=2*to?area:name)
 const rows=[top,row('grip'),row('cut')]
 if(p.top)rows.reverse()
 return {list,sides,before,rows,from,to,gridTemplateAreas:rows.map(r=>'"'+r.join(' ')+'"').join(' ')}
}
