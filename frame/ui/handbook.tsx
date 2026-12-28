import React,{useState,useLayoutEffect,useMemo,useRef} from 'react'
import {Search,Download,Send,ArrowRight,ArrowLeft,Copy,Keyboard,BookOpenText,ChevronRight,CornerDownLeft,Settings,Plus,Clapperboard} from 'lucide-react'
import data from '../assets/handbook.json'
import {editSkill} from '../core/edit-skill'
import {handbookText,type HandbookScope} from '../core/agent-handbook'
import {Modal,Button,Icon,Empty} from './common'
import {use,popup,close,copyText,state,set,toast} from './store'
import './handbook.css'
type Entry=[string,string,string,[string,string][],string[]?]
const book=data as Entry[]
const groups=[...new Set(book.map(row=>row[0]))]
const norm=(s:string)=>s.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
const index=book.map((r,i)=>({r,i,all:norm(r.flat(3).join('|'))}))
export function Handbook(){
 const have=use('snap'),[n,N]=useState(0),[q,Q]=useState('')
 const matches=useMemo(()=>index.filter(x=>x.all.includes(norm(q))),[q])
 const pick=matches.find(x=>x.i===n)||matches[0]
 const entry=pick?.r
 const pos=matches.indexOf(pick)
 const page=useRef<HTMLElement>(null)
 const [scope,share]=useState<HandbookScope|'skill'>(),[message,say]=useState(''),[busy,wait]=useState(false)
 const preview=useRef<HTMLTextAreaElement>(null)
 const chapter=pick?pick.i+1:undefined
 const text=useMemo(()=>scope==='skill'?editSkill:scope?handbookText(scope,chapter):'',[scope,chapter])
 useLayoutEffect(()=>{say('');if(preview.current)preview.current.scrollTop=0},[scope])
 const back=()=>share(undefined)
 const deliver=async(save:boolean)=>{
   wait(true)
   try{
     if(save){
       const file=await window.zx.call('save-handbook',{scope,chapter})
       say(file?'已保存 '+file+'，可作为附件发给 Agent。':'')
     }else{
       await window.zx.copy(text)
       say('已复制，请粘贴到 Agent 对话中，再写本次剪辑要求。')
     }
   }catch(error){
     if(save)say(String(error instanceof Error?error.message:error))
     else{preview.current?.focus();preview.current?.select();say('已选中全文，按 Ctrl C 手动复制。')}
   }finally{wait(false)}
 }
 useLayoutEffect(()=>{page.current?.scrollTo(0,0)},[entry])
 const insert=(sample:string)=>{
   if(state.agent.prompt.trim()&&state.agent.prompt.trim()!==sample){void copyText(sample);return}
   close()
   set({workspace:'edit',right:'agent',agent:{...state.agent,prompt:sample,mode:'auto',useCloud:false}})
   toast('示例已填入，可修改后再运行')
 }
 return <Modal title={scope?'发给 Agent':'使用手册'} wide="handbook" onCancel={scope?back:close} heading={<small>帧序　/　离线版</small>} footer={scope?<>
   <Button icon={ArrowLeft} onClick={back}>返回手册</Button>
   <span className="grow"/>
   <Button disabled={busy} icon={Download} onClick={()=>deliver(true)}>保存 Markdown</Button>
   <Button disabled={busy} className="primary" icon={Copy} onClick={()=>deliver(false)}>复制给 Agent</Button>
 </>:<>
   <Button icon={Keyboard} onClick={()=>popup('keyboard')}>快捷键</Button>
   <Button icon={Settings} onClick={()=>popup('settings')}>偏好设置</Button>
   <span className="grow"/>
   <Button icon={Send} className="primary" onClick={()=>share('guide')}>发给 Agent</Button>
   {!have&&<Button icon={Plus} onClick={()=>popup('create')}>新建工程</Button>}
   <Button onClick={close}>关闭手册</Button>
 </>}>
  {scope&&<section className="book-share">
    <div className="between">
     <div className="seg" role="group" aria-label="选择发送内容">
       {([['guide','剪辑指南'],['skill','导演精剪 Skill'],['chapter','当前章节'],['all','完整手册']] as const).map(([key,title])=>
         <button type="button" key={key} disabled={busy||key==='chapter'&&!entry} aria-pressed={scope===key} className={scope===key?'selected':''} onClick={()=>share(key)}>{title}</button>)}
     </div>
     <span className="subtle">{text.length.toLocaleString()} 字符</span>
    </div>
    <p>{scope==='skill'?'供外部 Agent 逐镜剪辑、校对字幕和复查成片。可直接复制或保存为 SKILL.md。连接和工程授权需单独开启。':scope==='guide'?'首次使用建议发这份指南。已连接帧序的 Agent 也可以直接用 zx_handbook 查阅。':scope==='chapter'?chapter+' · '+entry?.[1]:'含剪辑指南和全部 '+book.length+' 章。内容较长，建议保存为附件。'}</p>
    <textarea ref={preview} className="scroll" readOnly spellCheck={false} aria-label="发送内容预览" value={text}/>
    <p role="status">{message||'仅包含内置说明。复制或保存后由你发送，工程、素材、剧本和密钥都不会附带。'}</p>
  </section>}
  <div className="book-layout" hidden={!!scope}>
   <aside>
     <div className="search"><Search size={16}/><input type="search" data-autofocus aria-label="搜索手册" placeholder="搜索手册" value={q} onChange={e=>Q(e.target.value)}/></div>
     <nav aria-label="手册目录" className="scroll">
      {groups.map(group=>{
        const entries=matches.filter(item=>item.r[0]===group)
        return !!entries.length&&<section key={group}><h4>{group}</h4>
          {entries.map(({i,r})=><button key={i} title={r[1]} aria-current={pick?.i===i?'page':undefined} className={pick?.i===i?'on':''} onClick={()=>N(i)}><span className="ellipsis">{r[1]}</span>{pick?.i===i&&<ChevronRight size={13}/>}</button>)}
        </section>
      })}
     </nav>
   </aside>
   {entry?<article ref={page} className="scroll">
     <div className="between"><span className="book-index">{entry[0]}　/　{String(pick.i+1).padStart(2,'0')}</span>
       <div className="row tight"><Icon title="手册上一页" icon={ArrowLeft} disabled={pos<=0} onClick={()=>N(matches[pos-1].i)}/>
        <Icon title="手册下一页" icon={ArrowRight} disabled={pos>=matches.length-1} onClick={()=>N(matches[pos+1].i)}/></div></div>
     <h2>{entry[1]}</h2><p className="book-intro">{entry[2]}</p>
     {entry[3].map(([title,body],j)=><div className="book-block" key={j}><i>{j+1}</i><section><h3>{title}</h3><p>{body}</p></section></div>)}
     {!!entry[4]?.length&&<div className="book-samples"><h3><Clapperboard size={16}/>可试用的剪辑要求</h3>
       {entry[4].map((sample,i)=><div key={i}><p>{sample}</p>
         {have&&!state.agent.prompt.trim()&&<Icon icon={CornerDownLeft} title="填入剪辑助手" onClick={()=>insert(sample)}/>}
         <Icon icon={Copy} title="复制剪辑要求" onClick={()=>copyText(sample)}/></div>)}
     </div>}
     {pos+1<matches.length&&<button className="link" onClick={()=>N(matches[pos+1].i)}>下一节　{matches[pos+1].r[1]} <ArrowRight size={13}/></button>}
   </article>:<Empty icon={BookOpenText} title="没有找到匹配的章节" action={<Button onClick={()=>Q('')}>显示全部章节</Button>}>试试「音轨」「控制层」「代理」「原片」。</Empty>}
  </div>
 </Modal>
}
