import {type Project,type Sequence,type Track,clamp,assert} from '../core/model'
import {mixOf,presets,mixerNames,type Mixer} from '../core/sound'
import {configureInserts,insertCommand} from './rack'
import {instructions} from './intents'
const roleRE=/^(?:(?:再|然后|接着|麻烦|只|帮我|请|把|将|所有|整条|让|给|对|为|调高|提高|增加|调低|降低|压低|静音|取消静音|恢复|减小|减弱|开大|关小|关闭|打开)\s*)*(第\d+(?:条|路|个)?音轨|音轨\d+|(?:人声|原声|对白|旁白|解说|配音|配乐|背景音乐|背景声|音乐|音效|环境声|BGM)(?:轨道|轨)?)/i
const explicit=/(?:音量|增益|推子|分贝|db|压低|降低|调低|提高|调高|放大声音|小声|大声|大一点|小一点|响一点|轻一点|静音|取消静音|均衡|高通|压缩|削低频|低频|中频|高频|声像|左声道|右声道|避让|居左|居右|居中|人声增强|增强人声|清晰对白|去除低频|切低频)/i
export function detectBus(value:string){
 const text=instructions(value).replace(/\s/g,'')
 const name=text.match(roleRE)?.[1]
 if(name&&insertCommand.test(text)&&!/镜头|片段|声音不动|保持不变/.test(text))return name
 if(!name||!explicit.test(text)||/片段|特效|镜头|分离|删除|移除|剪掉|删掉|去掉|倒放|淡入|淡出|字幕|标题|转场|节奏|配音结束|保持|不要|不动|不变/.test(text))return
 if(/^(?:人声|原声|对白)$/.test(name)&&!/(?:音量|推子|db|分贝|声像|高低频|压缩|高通|避让|均衡|低频|高频|中频|小一点|大一点|高一点|低一点)/i.test(text))return
 return name
}
export function mixerLanes(p:Project,s:Sequence,name:string){
 const sounds=s.tracks.filter(t=>t.type!=='text'&&t.clips.some(c=>p.media.find(a=>a.id===c.asset)?.audio&&!c.freeze))
 const number=Number(name.match(/\d+/)?.[0])
 if(Number.isFinite(number)){
    const lane=s.tracks.filter(t=>t.type==='audio')[number-1]
    assert(lane&&sounds.includes(lane),'第 '+number+' 条音轨不存在或没有可用声音')
    return [lane]
 }
 const role:Mixer['role']=/背景音乐|配乐|音乐|BGM/i.test(name)?'music':/音效|环境声|背景声/.test(name)?'foley':/原声/.test(name)?'source':'voice'
 let lanes=sounds.filter(t=>mixOf(t).role===role)
 if(!lanes.length&&role!=='source'){
   const key=role==='voice'?/人声|配音|录音|对白|旁白|解说|独白/:role==='music'?/音乐|配乐|伴奏|BGM/i:/音效|环境声|拟音/
   lanes=sounds.filter(t=>mixOf(t).role==='source'&&(key.test(t.name)||t.type==='audio'&&t.clips.every(c=>key.test(c.name))))
 }
 if(!lanes.length&&role==='voice'){
   const video=sounds.filter(t=>t.type==='video'&&!t.hidden&&mixOf(t).role==='source')
   if(video.length===1)lanes=video
 }
 assert(lanes.length,'没有找到「'+name+'」。请在混音台设置音轨角色或指定音轨编号。')
 return lanes
}
const lower=/减小|减弱|衰减|压低|调低|降低|关小|小一点|小声|轻一点|削减|下调|下降/
const relative=/增加|增强|调高|提高|上调|提升|开大|加大|响一点|大一点|大声/
function level(v:string,prior:number,min=-60,max=18){
 const n=v.match(/([+-]?(?:\d+\.)?\d+)(?:dB|分贝)/i)
 const absolute=/(?:为|到|至|设成|改成|=|:)\s*[-+]?\d/.test(v)
 const value=Number(n?.[1]??3)
 if(!n&&!lower.test(v)&&!relative.test(v))return
 const delta=lower.test(v)?-Math.abs(value):value
 const result=absolute||!(lower.test(v)||relative.test(v))?delta:prior+delta
 return clamp(result,min,max)
}
export function assignBus(p:Project,s:Sequence,name:string,value:string,notes:string[]){
 const tracks=mixerLanes(p,s,name)
 const phrases=instructions(value).replace(/\s/g,'').split(/[,，、；;。！!]|并且|然后|同时/)
 for(const t of tracks){
   assert(!t.locked&&!t.clips.some(c=>c.locked),'「'+t.name+'」包含锁定的音频，未修改混音')
   const mix=mixOf(t),changes:string[]=[]
   for(const text of phrases){
     if(!text)continue
     if(configureInserts(t,text,changes))continue
     if(/人声增强|清晰对白|增强人声/.test(text)){
        Object.assign(mix,presets[0].data);changes.push('清晰对白')
     }
     if(/静音|(?:开启|关闭|打开)声音/.test(text)){
        t.muted=!/取消|解除|恢复|打开|开启/.test(text);changes.push(t.muted?'静音':'解除静音')
     }
     const duck=/避让/.test(text)
     if(duck){
       const amount=Number(text.match(/(?:避让|压低|降低|降到|减弱)(?:人声|对白|强度|到|为|至|音量|约)*-?([\d.]+)/)?.[1]||text.match(/([\d.]+)(?:分贝|db)/i)?.[1]||10)
       mix.duck=/取消|关闭|解除/.test(text)?0:clamp(amount,0,36)
       if(/音乐|配乐|BGM/i.test(name))mix.role='music'
       if(mix.duck>0&&!s.tracks.some(x=>x!==t&&mixOf(x).role==='voice'&&!x.muted&&x.clips.some(c=>!c.muted))){
         const primary=mixerLanes(p,s,'人声')
         assert(primary.length>0&&!primary.includes(t)&&primary.every(x=>!x.locked&&!x.muted&&!x.clips.some(c=>c.locked)),'请先在混音台明确人声轨道，再使用配乐避让。')
         for(const lane of primary)lane.mix={...mixOf(lane),role:'voice'}
       }
       changes.push('人声避让 '+mix.duck+' dB')
     }
     const key=/低频/.test(text)?'lows':/中频/.test(text)?'mids':/高频/.test(text)?'highs':null
     const high=/高通|低切|去除低频|切低频/.test(text)
     if(high){
       mix.highpass=/关闭|取消/.test(text)?0:clamp(Number(text.match(/(\d+)(?:hz|赫兹)/i)?.[1]||90),0,500)
       changes.push('高通 '+mix.highpass+' Hz')
     }
     if(/压缩/.test(text)){
       mix.compression=/关闭|取消/.test(text)?0:clamp(Number(text.match(/压缩(?:比|为|强度|至|到)*([\d.]+)/)?.[1]||3),0,12)
       changes.push('压缩 '+mix.compression)
     }
     if(/声像|居左|居右|左声道|右声道|左右平衡/.test(text)){
       const n=text.match(/([-+]?\d+(?:\.\d+)?)%/)
       const sign=/左/.test(text)?-1:/右/.test(text)?1:n?.[1].startsWith('-')?-1:1
       mix.pan=/居中|中央|复位|还原/.test(text)?0:clamp(sign*Math.abs(Number(n?.[1]??50))/100,-1,1)
       changes.push('声像 '+Math.round(mix.pan*100)+'%')
     }
     if(!high&&!duck&&(/分贝|dB|音量|推子|增益/i.test(text)||lower.test(text)||relative.test(text))&&!/响度|lufs/i.test(text)){
       if(key){
         const next=level(text,mix[key],-18,18)
         if(next!=null){mix[key]=next;changes.push(({lows:'低频',mids:'中频',highs:'高频'})[key]+' '+next+' dB')}
       }else{
         const next=level(text,t.db)
         if(next!=null){t.db=next;changes.push('推子 '+next+' dB')}
       }
     }
   }
   assert(changes.length,'未匹配到明确的音轨修改，请说明分贝、声像或混音处理。')
   t.mix=mix;notes.push('混音 · '+t.name+'（'+mixerNames[mix.role]+'）'+changes.join('，')+'。')
 }
}
