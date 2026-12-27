/** Stable action identifiers and keyboard validation shared by renderer and profile I/O. */
export type KeyMap=Record<string,string[]>
export type Shortcut={id:string;label:string;section:string;initial:string[];command?:string}
export const shortcuts:Shortcut[]=[]
function category(section:string,items:[string,string,...string[]][]){
 for(const [id,label,...initial] of items)shortcuts.push({id,label,section,initial})
}
category('工程与文件',[
 ['find','查找工具与内容','Ctrl K'],['new','新建工程 · 首页','Ctrl N'],['open','打开工程 · 首页','Ctrl O'],
 ['import','导入素材','Ctrl I'],['save','保存当前输入','Ctrl S'],['duplicate','另存工程','Ctrl Shift S'],
 ['history','版本记录','Ctrl H'],['journal','剪辑回放','Ctrl J'],['export','导出成片','Ctrl E'],['snapshot','保存当前帧','Ctrl Shift E'],
 ['keyboard','快捷键','F1'],['handbook','使用手册','Shift F1']
])
category('播放与定位',[
 ['play','播放 / 暂停','空格'],['stop','停止播放','K'],['reverse','逐级倒放','J'],['forward','逐级快进','L'],
 ['prev','上一帧','←'],['next','下一帧','→'],['back10','后退十帧','Shift ←'],['plus10','前进十帧','Shift →'],
 ['prevCut','上个切点','↑'],['nextCut','下个切点','↓'],['start','到入点或开头','Home'],['end','到出点或结尾','End'],
 ['listening','拖动听音','Shift S'],['go','定位时间码','Ctrl Shift G'],['bigger','大屏预览','F'],['compare','同帧对比','Ctrl F'],
 ['proof','预渲染选段','Ctrl Enter'],['cache','缓存到时间线','Ctrl Shift Enter'],['repeat','循环播放'],['mute','静音监听']
])
category('剪辑',[
 ['split','分割片段','Ctrl B'],['trim','精剪','U'],['source','选剪台','F2'],['match','匹配原片','Shift F2'],
 ['graph','关键帧曲线','Ctrl Shift K'],['undo','撤销','Ctrl Z'],['redo','重做','Ctrl Y','Ctrl Shift Z'],
 ['all','全选未锁定片段','Ctrl A'],['cut','剪切','Ctrl X'],['copy','复制','Ctrl C'],['paste','粘贴','Ctrl V'],['properties','粘贴属性','Ctrl Shift V'],
 ['clone','复制到后方','Ctrl D'],['delete','删除','Del','Backspace'],['ripple','波纹删除','Shift Del','Shift Backspace'],
 ['group','组合片段','Ctrl G'],['ungroup','解除组合','Ctrl Alt G'],['compound','创建复合片段','Ctrl Shift C'],
 ['in','设置入点','I'],['out','设置出点','O'],['clear','清除出入点','Alt X'],['append','追加所选素材','E'],['insert','插入所选素材','W']
])
category('时间线',[
 ['record','录制配音','Ctrl R'],['title','添加标题','T'],['subtitle','添加字幕','Shift T'],['figure','添加图形','G'],['art','动态图形','Shift G'],
 ['adjustment','添加调整层','Ctrl Alt A'],['mark','添加标记','M'],['magnet','磁吸开关','N'],
 ['zoomOut','缩小时间线','-','Shift -'],['zoomIn','放大时间线','=','Shift ='],['fit','适应完整时间线','Shift Z']
])
category('工作区',[['editView','剪辑工作区'],['fxView','合成工作区'],['colorView','调色工作区'],['mixView','混音工作区'],['desk','面板布局','Ctrl Shift L'],['display','独立监看','Ctrl Shift P']])
// Optional tools share the same action and availability checks as the command palette.
for(const [section,...choices] of [
 ['剪辑助手','用一句话剪辑','搜索镜头与对白','按文字剪辑','分镜脚本','外部 Agent 连接','审片与问题清单'],
 ['画面合成','人像抠像','控制层','精细抠像','分层运镜','四角透视','镜头检测','画面防抖','局部特效与人脸打码','运动跟踪','效果与混合模式','分层蒙版','运动模糊','绘制蒙版','轨道遮罩','动画与关键帧','调色与示波器'],
 ['音频与字幕','5.1 空间混音','轨道自动化','混音台','声音属性','音轨与声道','声音卡点','波形同步','新建音频轨','识别字幕','翻译字幕','校对字幕','精修文字','导入字幕'],
 ['工程工具','新建视频轨','时间线模板','存为时间线模板','新建时间线','时间线设置','查看标记','导入分层设计稿','导入图片序列','时间线交换','批量导出与预设','打包工程和素材','核对打包素材','批量重连原片','打开工程所在文件夹','任务中心','偏好设置']
])for(const label of choices)shortcuts.push({id:'tool.'+label,label,command:label,section,initial:[]})
export const byId=new Map(shortcuts.map(x=>[x.id,x])),byDefault=new Map(shortcuts.flatMap(x=>x.initial.map(k=>[k,x.id] as const)))
export const defaultKeys=():KeyMap=>Object.fromEntries(shortcuts.map(x=>[x.id,x.initial.slice()]))
export const sameKeys=(a:string[],b:string[])=>a.length===b.length&&a.every((k,i)=>b[i]===k)
export function clashes(keys:KeyMap,key:string){return Object.keys(keys).find(id=>keys[id].includes(key))}
export function bindKey(keys:KeyMap,id:string,index:number,key:string){
 const next={...keys}
 if(!byId.has(id)||!Number.isInteger(index)||index<0||index>1)throw Error('无效的快捷键位置')
 if(key){
  const err=invalid(key)
  if(err)throw Error(err)
  const prior=clashes(keys,key)
  if(prior&&prior!==id)next[prior]=next[prior].filter(x=>x!==key)
 }
 const row=[...keys[id]],src=row.indexOf(key)
 if(src>=0&&src!==index&&row[index])row[src]=row[index]
 row[index]=key
 next[id]=Array.from(new Set(row.filter(Boolean)))
 return next
}
const punctuation:Record<string,string>={Space:'空格',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Delete:'Del',Minus:'-',Equal:'=',Comma:',',Period:'.',Backslash:'\\',BracketLeft:'[',BracketRight:']',Slash:'/',Semicolon:';',Quote:"'",Backquote:'`',NumpadAdd:'=',NumpadSubtract:'-',NumpadEnter:'Enter',NumpadDecimal:'.'}
type Stroke=Pick<KeyboardEvent,'code'|'key'|'ctrlKey'|'shiftKey'|'metaKey'|'altKey'>
export function fromEvent(e:Stroke){
 const code=e.code||'',token=punctuation[code]||(/^(?:Key[A-Z]|Digit\d|Numpad\d)$/.test(code)?code.slice(-1):code||e.key.toUpperCase())
 if(/^(Control|Shift|Alt|Meta|CapsLock|NumLock|ScrollLock)/i.test(token))return ''
 return (e.ctrlKey||e.metaKey?'Ctrl ':'')+(e.altKey?'Alt ':'')+(e.shiftKey?'Shift ':'')+token
}
const allowed=new Set([...Object.values(punctuation),'Enter','Insert','Home','End','PageUp','PageDown','Backspace'])
export function invalid(key:string){
 const code=key.replace(/^(Ctrl )?(Alt )?(Shift )?/,'')
 if(!allowed.has(code)&&!/^([A-Z0-9]|F([1-9]|1[0-2]))$/.test(code))return '此键不支持，请选择字母、符号或功能键'
 if(/^(Shift )?[1-9]$/.test(key))return '数字 1 至 9 与 Shift 加数字保留给多机位'
 if(['Alt F4','Alt 空格','Ctrl Alt Del','Ctrl Shift I','Ctrl Shift W','Ctrl W','Ctrl Shift R','Ctrl Shift J','Ctrl Shift =','Ctrl Shift -','Ctrl Shift 0','Ctrl Alt ←','Ctrl Alt →','Ctrl Alt ↑','Ctrl Alt ↓'].includes(key))return '这个组合由系统或窗口保留'
 return ''
}
export function checkKeys(input:unknown):KeyMap{
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('快捷键数据格式错误')
 const out=defaultKeys(),owner=new Map<string,string>()
 for(const [id,list] of Object.entries(input)){
  if(!byId.has(id))throw Error('有未识别的操作，请在更新后的帧序打开')
  if(!Array.isArray(list)||list.length>2||list.some(k=>typeof k!=='string'||!k||k.length>28||invalid(k)))throw Error('「'+byId.get(id)!.label+'」的按键无效')
  out[id]=list.slice()
 }
 // Existing workstations may already have Ctrl J assigned to another tool.
 if(!Object.hasOwn(input,'journal')&&Object.entries(out).some(([id,list])=>id!=='journal'&&list.includes('Ctrl J')))out.journal=[]
 for(const [id,list] of Object.entries(out))for(const k of list){
   if(owner.has(k))throw Error('按键冲突，请检查 '+k)
   owner.set(k,id)
 }
 return out
}
export function profileText(input:KeyMap){return JSON.stringify({format:'zx-keys/1',bindings:checkKeys(input)},null,2)}
export function readProfile(input:string){
 if(input.length>65536)throw Error('快捷键文件过大')
 let data
 try{data=JSON.parse(input.replace(/^\uFEFF/,''))}catch{throw Error('未能读出快捷键方案')}
 if(data?.format!=='zx-keys/1')throw Error('请选择帧序的快捷键方案')
 return checkKeys(data.bindings)
}
