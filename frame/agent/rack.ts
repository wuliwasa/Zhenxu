
import {type Track,assert,clamp} from '../core/model'
import {insert,rackSpecs,type AudioKind,type Rack,soundPresets} from '../core/rack'
export const insertCommand=/音频效果链|声音效果链|采访清理|电话听筒|电话音|小房间|大厅回声|远景环境声|齿音|混响|噪声门|工频|陷波|参数均衡|低通|立体声宽度|声场宽度|软饱和|立体声延迟/
export function configureInserts(t:Track,text:string,changes:string[]){
 if(!insertCommand.test(text))return false
 if(/清除|清空|移除全部|删除全部/.test(text)&&/效果链/.test(text)){
    delete t.rack;changes.push('已清空音频效果链');return true
 }
 if(/音频效果链|声音效果链/.test(text)&&/旁通|恢复|启用|关闭/.test(text)){
    assert(t.rack?.effects.length,'该轨道还没有音频效果。')
    t.rack.off=/旁通|关闭/.test(text)&&!/恢复|取消/.test(text)
    changes.push(t.rack.off?'已旁通效果链':'已启用效果链');return true
 }
 const preset=soundPresets.find(q=>text.includes(q.label)||q.label==='电话听筒'&&text.includes('电话音'))
 const rack: Rack=t.rack||{effects:[]}
 const remove=/关闭|去掉|取消|解除|移除|删除/.test(text)
 const add=(kind:AudioKind,params?:number[])=>{
    const pos=rack.effects.findIndex(x=>x.kind===kind)
    const name=rackSpecs[kind].label
    if(remove){
       if(pos>=0){rack.effects.splice(pos,1);changes.push('已移除'+name)}
       return
    }
    const item=insert(kind,params)
    if(pos>=0)rack.effects[pos]=item
    else{assert(rack.effects.length<12,'该轨道已有 12 个效果，请先清理无需使用的处理器。');rack.effects.push(item)}
    rack.off=false;changes.push(name)
 }
 if(preset){
   for(const fx of preset.effects)add(fx.kind,fx.v)
   changes.push(preset.label)
 }
 const db=Number(text.match(/(-?\d+(?:\.\d+)?)(?:分贝|db)/i)?.[1])
 const hz=Number(text.match(/(\d+)(?:hz|赫兹)/i)?.[1])
 const amount=Number(text.match(/(\d+)%/)?.[1])
 const delay=Number(text.match(/(\d+)(?:毫秒|ms)/i)?.[1])
 if(/混响/.test(text)){
   const rt=Number(text.match(/([\d.]+)(?<!毫)秒/)?.[1])
   add('hall',[15,/小房间|小空间/.test(text)?40:70,rt||1.4,48,isFinite(amount)?amount:/轻微|少量|一点/.test(text)?9:20])
 }
 if(/立体声延迟/.test(text))add('delay',[delay||250,34,65,isFinite(amount)?amount:20])
 if(/声场宽度|立体声宽度/.test(text))add('width',[isFinite(amount)?amount:120])
 if(/齿音/.test(text))add('deess',[hz||5700,-30,Math.abs(db||7)])
 if(/工频/.test(text))add('hum',[hz===60?60:50])
 if(/陷波/.test(text))add('notch',[hz||1000])
 if(/低通/.test(text))add('lowpass',[hz||3600])
 if(/噪声门/.test(text))add('gate',[-Math.abs(db||42)])
 if(/参数均衡/.test(text))add('peak',[hz||1500,Number.isFinite(db)?db:3])
 if(/软饱和/.test(text))add('drive',[6,isFinite(amount)?amount:25])
 if(rack.effects.length)t.rack=rack;else delete t.rack
 return true
}
