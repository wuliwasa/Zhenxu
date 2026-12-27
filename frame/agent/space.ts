
import {type Project,type Sequence,type Track,type JobSpec,assert,end,seqClone,clamp} from '../core/model'
import {type Spatial,type Point,type Place,homeField,autoField,positionKey,directNames} from '../core/spatial'
import {instructions,parseGoal} from './intents'
import {mixerLanes} from './sound'
import {spaceHint} from '../core/space-intent'

const pairRE=/(?:从|由)?(左前|左后|右前|右后|正前|正后|中置)(?:方|面|侧)?(?:声道)?(?:平滑|缓慢|慢慢|快速|逐渐)?(?:移到|移动到|移至|环绕到|走到|推到|转到|飞到|滑至|过渡到|向|到|至)(左前|左后|右前|右后|正前|正后|中置)/
const destRE=/(前方立体声|后方立体声|后方左右|左右后方|后置环绕|环绕环境|低频直通|左前|左后|右前|右后|正前|正后|中置|LFE|FL|FR|FC|BL|BR)/i
const roles=/(第\d+(?:条|路|个)?音轨|音轨\d+|人声|对白|旁白|配音|解说|配乐|音乐|音效|原声|环境声|背景声|BGM)/i
const pos=(s:string):Point=>({x:s.includes('左')?-1:s.includes('右')?1:0,y:s.includes('后')?1:0})
const dest:Record<string,Place>={前方立体声:'front',后方立体声:'back',后方左右:'back',左右后方:'back',后置环绕:'back',左前:'FL',左后:'BL',右前:'FR',右后:'BR',低频直通:'LFE',正前:'FC',正后:'back',中置:'FC'}

export function spatialInstructions(p:Project,s:Sequence,goal:JobSpec,notes:string[],automatic:boolean){
 const text=instructions(goal.prompt),patches=new Map<Track,Spatial>(),sound=new Set(p.media.filter(a=>a.audio).map(a=>a.id))
 const loud=(t:Track)=>t.type!=='text'&&!t.muted&&t.clips.some(c=>c.asset&&sound.has(c.asset)&&!c.freeze&&!c.muted)
 const requested=spaceHint(text)
 if(requested&&goal.range)throw Error('环绕路由作用于整轨。请取消局部范围或单独建立声音轨道。')
 for(const phrase of text.split(/[，。！、,;\n；]|然后|再把/)){
   const line=phrase.replace(/\s+/g,'')
   if(!spaceHint(line))continue
   const title=roles.exec(line)?.[1]
   if(!title)continue
   const tracks=mixerLanes(p,s,title)
   const move=line.match(pairRE),place=line.match(destRE)?.[1].toUpperCase()
   const low=line.match(/(?:低频发送|LFE发送)(?:到|为|设为)?(-?\d+(?:\.\d+)?)(?:db|分贝)/i)
   if(!place&&!low)continue
   for(const lane of tracks){
     assert(!lane.locked&&!lane.clips.some(c=>c.locked),'「'+lane.name+'」含锁定内容，未更改整轨空间定位')
     assert(loud(lane),'「'+lane.name+'」没有启用的声音，请先取消静音')
     const old=patches.get(lane)||lane.spatial||autoField(lane)
     let field:Spatial=old
     if(move){
        const clips=lane.clips.filter(c=>!c.muted&&c.asset&&sound.has(c.asset)&&!c.freeze)
        const start=Math.min(...clips.map(c=>c.start)),last=Math.max(...clips.map(end))-1
        assert(start<last,'移动声像至少需要两帧')
        const secs=line.match(/(\d+(?:\.\d+)?)秒/)
        const stop=secs?Math.min(last,start+Math.max(1,Math.round(+secs[1]*s.fps))):last
        const first=positionKey({...homeField,width:0,send:old.send},start,pos(move[1]),'smooth')
        field=positionKey(first,stop,pos(move[2]))
        notes.push(lane.name+' · 声源从'+move[1]+'移至'+move[2]+'，关键帧 '+start+' → '+stop)
     }else if(place==='环绕环境')field={...homeField,y:.64}
     else if(place&&(!low||place!=='LFE')){
       const mode=dest[place]||place as Place
       field={...homeField,mode}
       notes.push(lane.name+' · '+directNames[mode])
     }
     if(low){
       const send=+low[1]
       assert(send>=-60&&send<=0,'低频发送范围为 −60 到 0 dB')
       if(field.mode!=='field')throw Error('直通声道没有额外的低频发送，请改用空间定位。')
       field={...field,send}
       notes.push(lane.name+' · 低频发送 '+send+' dB')
     }
     patches.set(lane,field)
   }
 }
 if(automatic)for(const lane of s.tracks){
  if(lane.locked||lane.spatial||lane.clips.some(c=>c.locked)||patches.has(lane)||!loud(lane))continue
  patches.set(lane,autoField(lane))
 }
 for(const [lane,value] of patches)lane.spatial=value
 if(patches.size)notes.push('完成 '+patches.size+' 轨空间定位。可在「混音 → 5.1 空间混音」复听和调整。')
 return patches
}
export function routeEdit(p:Project,source:Sequence,goal:ReturnType<typeof parseGoal>){
 assert(!goal.protect,'指令同时要求保护原声和修改空间声像。请保留其中一个要求。')
 const s=seqClone(source,'空间混音 v'+(p.revision+1)),notes:string[]=[]
 const explicit=spaceHint(instructions(goal.prompt))
 const changed=spatialInstructions(p,s,goal,notes,!explicit)
 if(!changed.size&&s.tracks.some(t=>t.spatial)&&!explicit)notes.push('使用现有的空间声像，未覆盖已有路径。')
 else assert(changed.size>0,'没有可调整的声音轨道。请指定轨道编号或角色，例如「把第 1 条音轨放到中置」。')
 const picked=new Set([...changed.keys()].flatMap(t=>t.clips.map(c=>c.id)))
 return {s,notes,picked}
}
