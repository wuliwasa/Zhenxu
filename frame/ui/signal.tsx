
import React from 'react'
import {aperture,type Readout,type Spot,signed} from '../core/signal'
import {Select} from './common'
import './signal.css'
const colors=['#8eaee0','#f3bc72','#63dfbd']
function trace(row:Spot,low:number,high:number){
 return row.line.map((x,i)=>x<0?'':(i&&row.line[i-1]>=0?'L':'M')+i+','+(46-(x-low)*44/(high-low)).toFixed(2)).join(' ')
}
export function MeterPanel({read,diameter,change}:{read?:Readout;diameter:number;change:(v:number)=>void}){
 const values=read?.rows.flatMap(v=>v?.line||[]).filter(v=>v>=0)||[]
 const lo=Math.min(...values),hi=Math.max(...values)
 const low=values.length?Math.max(0,Math.floor((lo-2)/4)*4):64
 const high=values.length?Math.min(1023,Math.max(Math.ceil((hi+2)/4)*4,low+8)):940
 const old=read?.rows[1],now=read?.rows[2]
 return <div className="signal-review" aria-label="10 位信号复核">
   <div className="signal-options">
    <strong>10 位 · Rec.709</strong>
    <Select label="取样区域" value={diameter} onChange={x=>change(+x)} items={aperture.map(n=>[n,n===1?'单像素':n+' × '+n+' 像素'])}/>
   </div>
   <div className="signal-rows">{[0,1,2].map(i=>{
     const item=read?.rows[i]
     return <div className="signal-sample" key={i} title={item?`坐标 (${item.x}, ${item.y})　取样 ${item.n} 像素　标准差 ${item.deviation.toFixed(2)}`:''}>
       <b style={{color:colors[i]}}>{['原片','上版','当前'][i]}</b>
       {item?<><span>均值 {item.mean.toFixed(1)}</span><span>{item.min}–{item.max}</span><span>{item.ire.toFixed(1)} IRE</span></>:<span>—</span>}
     </div>
   })}</div>
   <div className="signal-strip" title="经过取样点的水平亮度截面，范围为中心左右各 64 个工程像素。纵轴自动调整，蓝色原片，橙色上版，绿色当前。">
     <div><span>{high}</span><span>{low}</span></div>
     <svg viewBox="0 0 128 48" preserveAspectRatio="none" role="img" aria-label="水平亮度截面">
       <path d="M0,24H128 M32,0V48 M96,0V48" className="signal-grid" vectorEffect="non-scaling-stroke"/>
       <path d="M64,0V48" className="signal-center" vectorEffect="non-scaling-stroke"/>
       {read?.rows.map((row,i)=>row&&<path key={i} stroke={colors[i]} strokeWidth={1.5} d={trace(row,low,high)} fill="none" vectorEffect="non-scaling-stroke"/>)}
     </svg>
   </div>
   <div className="signal-diff" title="Δ 均值取自所选矩形。截面峰差取自当前帧和上版之间 129 个有效横向采样点中的最大绝对差。">
     {old&&now?<><strong>Δ 均值　{signed(now.mean-old.mean)}</strong><span>截面峰差　{read?.peakDiff??'—'}</span></>:<><strong>横向亮度截面</strong><span>中心 ±64 像素</span></>}
   </div>
 </div>
}
