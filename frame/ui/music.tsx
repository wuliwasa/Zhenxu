import React,{useEffect,useMemo,useRef,useState} from 'react'
import {Music2,Plus,FolderPlus,FolderOpen,FileArchive,RefreshCw,Search,Star,X,Pause,Play,ArrowDownToLine,MoreHorizontal,Volume2,VolumeX,ArrowUpDown} from 'lucide-react'
import {clockTime,lengthOf} from '../core/model'
import type {MusicAction,MusicList,Song} from '../core/music'
import {Button,Icon,Select,Empty,actions,useResize} from './common'
import {libraryUpdated,run,call,fail,state,use,toast,set,getP,getS,fit,gotoFrame,menu,type Action} from './store'
import {clock} from './clock'
import './music.css'

const rowHeight=58
const clean=(value:string)=>value.normalize('NFKC').toLowerCase().replace(/[\s._·\-]/g,'')
type Mode='auto'|'whole'|'offset'|'material'
export function MusicPanel(){
 const [data,show]=useState<MusicList>(),[busy,wait]=useState(''),[putting,put]=useState(false)
 const [q,query]=useState(''),[group,filter]=useState(''),[favorites,stars]=useState(false),[recent,sort]=useState(false)
 const [selected,pick]=useState<Song>(),[playing,play]=useState(false),[pending,buffer]=useState(false)
 const [t,seek]=useState(0),[duration,durationOf]=useState(0),[volume,gain]=useState(.55)
 const [top,scroll]=useState(0),[seconds,measure]=useState<Record<string,number>>({})
 const viewport=useRef<HTMLDivElement>(null),{h}=useResize(viewport)
 const player=useRef<HTMLAudioElement>(null),live=useRef(false)
 const modal=use('modal'),save=use('save')
 const songs=data?.songs
 const groups=useMemo(()=>Array.from(new Set(songs?.map(x=>x.group).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'zh-CN')),[songs])
 const visible=useMemo(()=>{
   const match=clean(q)
   const list=(songs||[]).filter(x=>(!favorites||x.star)&&(!group||x.group===group)&&(!match||clean([x.title,x.group,x.ext].join(' ')).includes(match)))
   return recent?list.sort((a,b)=>b.added-a.added):list
 },[songs,q,group,favorites,recent])
 const first=Math.max(0,Math.floor(top/rowHeight)-2)
 const rows=useMemo(()=>visible.slice(first,first+Math.ceil((h||500)/rowHeight)+5),[visible,first,h])
 const reset=()=>{
   const a=player.current
   if(a){a.pause();a.removeAttribute('src');a.load()}
   pick(undefined);play(false);buffer(false);seek(0);durationOf(0)
 }
 async function load(action:'load'|'refresh'|'files'|'folder'|'zip'){
   const copy=action==='files'||action==='folder'||action==='zip'
   wait(action==='zip'?'正在导入 ZIP…':copy?'正在复制到本机音乐库…':'正在读取音乐库…')
   try{
     const next=await call<MusicList|undefined>(copy?'music-import':'music-list',{dir:action==='folder',zip:action==='zip'})
     if(!next||!live.current)return
     if(selected&&!next.songs.some(s=>s.id===selected.id))reset()
     show(next);set({musicCount:next.songs.length})
     if(copy)libraryUpdated(next)
     if(group&&!next.songs.some(s=>s.group===group))filter('')
     if(copy){
       if(next.added){query('');stars(false);filter('');sort(true)}
       toast(['已加入 '+next.added+' 首',next.duplicate?'跳过重复 '+next.duplicate+' 首':'',next.skipped?'无法读取或复制 '+next.skipped+' 项':''].filter(Boolean).join(' · '),!!next.skipped)
     }else if(action==='refresh'||next.skipped){
       toast(['音乐库共 '+next.songs.length+' 首',next.duplicate?'已合并显示 '+next.duplicate+' 个重复文件':'',next.skipped?'无法读取 '+next.skipped+' 项':''].filter(Boolean).join(' · '),!!next.skipped)
     }
   }catch(e){if(live.current)fail(e)}
   finally{if(live.current)wait('')}
 }
 useEffect(()=>{
   live.current=true
   const a=player.current!
   a.volume=volume
   const off=clock.onChange(()=>{if(clock.playing)a.pause()})
   const sync=(e:Event)=>{
     const next=(e as CustomEvent<MusicList>).detail
     if(!live.current)return
     show(next);if(next.added){query('');stars(false);filter('');sort(true)}
   }
   window.addEventListener('zx-library',sync)
   void load('load')
   return ()=>{live.current=false;window.removeEventListener('zx-library',sync);off();a.pause();a.removeAttribute('src');a.load()}
 },[])
 useEffect(()=>{if(modal)player.current?.pause()},[modal])
 useEffect(()=>{if(viewport.current)viewport.current.scrollTop=0;scroll(0)},[q,group,favorites,recent])
 useEffect(()=>{
   let stop=false,i=0
   const check=async()=>{
    while(!stop&&i<rows.length){
      const song=rows[i++]
      if(song.seconds||seconds[song.id]!=null)continue
      const value=await call<number>('music-info',{id:song.id}).catch(()=>0)
      if(!stop)measure(old=>({...old,[song.id]:value}))
    }
   }
   const timer=setTimeout(()=>{void check();void check()},80)
   return ()=>{stop=true;clearTimeout(timer)}
 },[rows])
 const toggle=async(song:Song)=>{
   const desired=!song.star
   const value=await run<boolean>('music-star',{id:song.id,value:desired})
   if(value!=null)show(d=>d&&({...d,songs:d.songs.map(s=>s.id===song.id?{...s,star:value}:s)}))
 }
 function begin(a:HTMLAudioElement){
   const src=a.src
   clock.stop();buffer(true)
   void a.play().then(()=>{if(clock.playing||!live.current)a.pause()}).catch(err=>{
    if(!live.current||src!==a.src||err?.name==='AbortError')return
    if(err?.name!=='NotSupportedError'){buffer(false);fail(err)}
   })
 }
 function listen(song:Song){
   const a=player.current!
   if(song.id===selected?.id&&!a.error){
     if(!a.paused){a.pause();buffer(false)}
     else begin(a)
     return
   }
   a.pause();seek(0);durationOf(song.seconds||seconds[song.id]||0);pick(song)
   a.src='zxmedia://music/'+song.id+'/source'
   begin(a)
 }
 const place=async(song:Song,mode:Mode)=>{
   if(putting||!state.snap)return
   const p=getP(),s=getS(),start=clock.frame
   const offset=mode==='offset'?(player.current?.currentTime||0):0
   const material=mode==='material'
   const req:MusicAction={project:p.id,sequence:s.id,revision:p.revision,start,id:song.id,offset,whole:mode==='whole',material}
   clock.stop();player.current?.pause();put(true)
   try{
     const result=await call('music-place',req)
     if(!result||state.snap?.project.id!==p.id||getS().id!==s.id)return
     if(material){
       set({assets:[result.asset]})
       toast('已加入本工程，可供剪辑选用',false,()=>set({left:'media'}),'查看')
     }else{
       set({inspectTab:'main',solo:[]})
       gotoFrame(start,[result.clip],true)
       if(!lengthOf(s))fit()
       requestAnimationFrame(()=>{
        const hit=document.querySelector<HTMLElement>('[data-clip="'+result.clip+'"]')
        const view=hit?.closest<HTMLElement>('.timeline-scroll')
        if(!hit||!view)return
        const bounds=hit.getBoundingClientRect(),box=view.getBoundingClientRect()
        const under=bounds.bottom-(box.top+view.clientHeight),over=bounds.top-(box.top+(view.querySelector('.ruler-row')?.clientHeight||0))
        if(under>0)view.scrollTop+=under+4
        else if(over<0)view.scrollTop+=over-4
       })
       toast((result.created?'已新建':'已加入')+'「'+result.track+'」 · '+(result.len/s.fps).toFixed(1)+' 秒 · −16 dB')
     }
   }catch(e){fail(e)}
   finally{if(live.current)put(false)}
 }
 const adding=use('musicBusy')
 const disabled=putting||!!save
 const options=(song:Song):Action[]=>[
  {label:'从头加入 · 对齐画面或出点',run:()=>place(song,'auto'),disabled},
  {label:'完整加入 · 允许超出画面',run:()=>place(song,'whole'),disabled},
  ...(song.id===selected?.id?[{label:'从试听位置加入 · '+clockTime(t),run:()=>place(song,'offset'),disabled:disabled||t>=duration}]:[]),
  {label:'只加入工程素材',run:()=>place(song,'material'),sep:true,disabled},
  {label:song.star?'取消收藏':'收藏配乐',run:()=>toggle(song)}
 ]
 return <section className="music-library" aria-label="本地音乐库">
  <div className="music-tools row">
   <Button className="sub" icon={Plus} size={15} disabled={!!busy||adding} onClick={()=>load('files')} title="添加音频文件 · 复制到本机音乐库">添加音乐</Button>
   <Icon icon={FolderPlus} disabled={!!busy||adding} title="添加文件夹及子文件夹" onClick={()=>load('folder')}/>
   <button type="button" disabled={!!busy||adding} className="music-zip" aria-label="导入 ZIP" title="导入 ZIP" onClick={()=>load('zip')}><FileArchive size={15}/>ZIP</button>
   <span className="grow"/>
   <Icon icon={FolderOpen} title="打开音乐库文件夹 · 可直接放入文件后刷新" onClick={()=>run('music-folder')}/>
   <Icon icon={RefreshCw} title="刷新音乐库" disabled={!!busy||adding} onClick={()=>load('refresh')}/>
  </div>
  <div className="row music-search">
   <div className="search grow"><Search size={14}/><input placeholder="搜索配乐、文件夹" aria-label="搜索配乐" value={q} onChange={e=>query(e.target.value)}/>{q&&<Icon icon={X} title="清空配乐搜索" className="tiny" size={13} onClick={()=>query('')}/>}</div>
   <Icon icon={Star} active={favorites} title={favorites?'查看全部配乐':'仅看收藏'} onClick={()=>stars(!favorites)}/>
   <Icon icon={ArrowUpDown} active={recent} title="配乐排序" onClick={e=>actions(e,[{label:(recent?'':'✓  ')+'按曲名排序',run:()=>sort(false)},{label:(recent?'✓  ':'')+'最近添加优先',run:()=>sort(true)}])}/>
  </div>
  <div className="music-count row">
   {groups.length?<Select label="音乐库文件夹" value={group} items={[[ '','全部文件夹'],...groups.map(x=>[x,x] as [string,string])]} onChange={filter}/>:<span>本地音乐库</span>}
   <span className="grow"/>
   <span>{(adding?'整夹导入中…':busy)||((favorites?'收藏 · ':'')+visible.length+' 首')}</span>
  </div>
  <div className="music-scroll scroll grow" ref={viewport} onScroll={e=>scroll(e.currentTarget.scrollTop)}>
   {!visible.length&&!busy?<Empty icon={songs?.length?Search:Music2} title={songs?.length?'没有匹配的配乐':'本机音乐库'} action={songs?.length?<button className="link" onClick={()=>{query('');stars(false);filter('')}}>查看全部配乐</button>:undefined}>
    {!songs?.length&&'拖入音乐文件夹，子文件夹也会收录。AI 自动选曲，只把用到的歌加入工程。'}
   </Empty>:<div style={{height:visible.length*rowHeight,paddingTop:first*rowHeight}}>
   {rows.map(song=>{
     const hit=selected?.id===song.id,v=song.seconds||seconds[song.id]
     return <div key={song.id} className={'music-row'+(hit?' chosen':'')} data-music={song.id} onContextMenu={e=>menu(e,options(song))}>
      <button className="music-listen" onClick={()=>listen(song)} title={song.title+'\n'+[song.group,song.ext.toUpperCase(),'点击试听'].filter(Boolean).join(' · ')} aria-label={(hit&&playing?'暂停 ':'试听 ')+song.title}>
       <span className="music-play">{hit&&playing?<Pause size={14} fill="currentColor"/>:<Play size={14} fill="currentColor"/>}</span>
       <span className="music-meta grow"><strong className="ellipsis">{song.title}</strong><small className="ellipsis"><time>{v===0?'无法读取':v?clockTime(v):'--:--'}</time> · {song.ext.toUpperCase()}{!group&&song.group?' · '+song.group:''}</small></span>
      </button>
      <button className={'music-star'+(song.star?' saved':'')} aria-label={(song.star?'取消收藏 ':'收藏 ')+song.title} title={song.star?'取消收藏':'收藏'} onClick={()=>toggle(song)}><Star size={14} fill={song.star?'currentColor':'none'}/></button>
      <Icon className="music-plus" size={17} title={'加入配乐轨 '+song.title} icon={Plus} disabled={disabled} onClick={()=>place(song,'auto')}/>
      <Icon className="tiny" icon={MoreHorizontal} title={'更多配乐操作 '+song.title} onClick={e=>actions(e,options(song))}/>
     </div>
   })}
   </div>}
  </div>
  <audio ref={player} preload="none" onLoadedMetadata={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d))durationOf(d)}}
   onPlaying={()=>{play(true);buffer(false)}} onTimeUpdate={e=>seek(e.currentTarget.currentTime)} onPause={()=>{play(false);buffer(false)}}
   onEnded={()=>{play(false);seek(0);if(player.current)player.current.currentTime=0}}
   onError={e=>{
    const a=e.currentTarget
    if(!a.src||!live.current)return
    if(a.src.endsWith('/source')){a.src=a.src.replace(/\/source$/,'/proxy');begin(a)}
    else{buffer(false);play(false);toast('这首配乐无法试听，请检查原文件后刷新音乐库。',true)}
   }}/>
  {selected?<div className="music-now">
   <div className="row">
    <Icon icon={playing?Pause:Play} title={playing?'暂停试听':'继续试听'} onClick={()=>listen(selected)} active/>
    <strong className="ellipsis grow" title={selected.title}>{pending?'正在准备试听…':selected.title}</strong>
    <button className="link" disabled={disabled||!duration||t>=duration} onClick={()=>place(selected,'offset')} title="从试听的当前时间开始，在时间线播放头处加入"><ArrowDownToLine size={13}/>从此处加入</button>
    <Icon icon={X} size={14} className="tiny" title="关闭试听" onClick={reset}/>
   </div>
   <div className="row music-progress">
    <time>{clockTime(t)}</time><input aria-label="试听进度" type="range" min="0" max={duration||1} disabled={!duration} step=".01" value={Math.min(t,duration||1)} className="grow" onChange={e=>{const v=Number(e.target.value);player.current!.currentTime=v;seek(v)}}/><time>{clockTime(duration)}</time>
    <Icon className="tiny" icon={volume?Volume2:VolumeX} size={14} title={volume?'试听静音':'取消试听静音'} onClick={()=>{const v=volume?0:.55;gain(v);player.current!.volume=v}}/>
    <input className="music-volume" type="range" min="0" max="1" step=".01" title="试听音量" aria-label="试听音量" value={volume} onChange={e=>{const v=Number(e.target.value);gain(v);player.current!.volume=v}}/>
   </div>
  </div>:<div className="music-hint">拖入音乐文件夹全部收录 · 点 ＋ 加到时间线</div>}
 </section>
}
