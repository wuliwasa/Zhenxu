import React,{useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Search,ArrowDown,ArrowUp,CornerDownLeft,Clapperboard,AudioLines,Type,SlidersHorizontal,ListFilter,FolderOpen,Clock3,Flag,Film,Scissors,Shapes,Sparkles,Monitor,Image,ShieldCheck,type LucideIcon} from 'lucide-react'
import {Modal,Empty} from './common'
import {active,findClip,mediaBy,parseTC,tc,lengthOf} from '../core/model'
import {state,toggleScrub,set,use,close,popup,run,getP,getS,addAdjustment,addText,selectAsset,gotoFrame,clipName,edit,fit,split,toast,type Popup,type Workspace,type Left} from './store'
import {readyForVoices} from '../core/voice-cut'
import {cachePictures} from './play-cache'
import {openSource} from './source-desk'
import {openGraph} from './grapheditor'
import {openTrim} from './precision'
import {clock} from './clock'
import {pasteProperties,duplicateClips,launchPlates} from './timeline'
import './commands.css'
type Command={label:string;section:string;words:string;icon:LucideIcon;action:()=>unknown;keys?:string;tip?:string;why?:string;dynamic?:boolean}
const recent:string[]=[]
const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s_·\-，、/+]/g,'')
import {showPanel} from './layout'
import {keyHint} from './short-map'
export function tools(){
 const p=getP(),s=getS(),ids=state.focus,aIds=state.assets,hit=ids.length===1?findClip(s,ids[0]):undefined
 const c=hit?.c,t=hit?.track,a=c&&mediaBy(p,c.asset),video=c?.type==='video',sound=a?.audio&&!c?.freeze
 const pick=(!hit?'请先在时间线上单选一个片段':t?.locked||c?.locked?'请先解锁片段和所在轨道':undefined)
 const picture=pick||(!video?'请选择画面片段':undefined)
 const noSound=pick||(!sound?'请选择带声音的片段':undefined)
 const selected={id:c?.id}
 const items:Command[]=[]
 let section='',icon:LucideIcon=Film
 const group=(s:string,i:LucideIcon)=>{section=s;icon=i}
 const add=(label:string,act:Command['action']|Popup,tip='',keys='',why?:string,words='')=>{keys=keyHint(keys,label);items.push({label,section,icon,words:clean([label,tip,keys,section,words].join(' ')),action:typeof act==='string'?()=>popup(act):act,tip,keys,why})}
 const work=(workspace:Workspace,inspectTab='main')=>{set({workspace,right:'inspector',inspectTab,source:undefined,solo:[],console:true});showPanel('L');showPanel('R');clock.paint()}
 const left=(left:Left)=>{set({workspace:'edit',left});showPanel('L')}
 group('剪辑助手',Sparkles)
 add('用一句话剪辑',()=>{set({right:'agent'});showPanel('R');requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.right-panel textarea')?.focus())},'剧情、混剪、口播、切片或局部修改','','','agent 自动剪辑 智能')
 add('剪辑方案','orders','按步骤组片、逐镜修改、检查和交付。支持自存与分享','','','多步剪辑 连续任务 方案 助手 工作流 Agent')
 add('搜索镜头与对白',()=>left('search'),'建立素材索引，按关键词筛选','','','catalog 语义 检索')
 add('本地音乐库',()=>left('music'),'试听、收藏配乐，加入当前时间线或工程素材','','','音乐 音频 BGM 伴奏 背景音乐')
 add('按文字剪辑','paper','删停顿、删口头禅、用转写挑选片段','','','静音 粗剪 访谈')
 add('分镜脚本',()=>left('script'),'导入表格或剧本文字，按镜头匹配素材','','','xlsx docx csv markdown 分镜对位')
 add('外部 Agent 连接','external','按工程授权命令行与 MCP 调用','','','权限 CLI')
 group('画面合成',Shapes)
 add('冲击与氛围特效',()=>left('impact'),'从播放头插入独立特效片段','','','冲击波 震屏 星尘 光斑 速度线 余烬 能量 氛围')
 add('网格变形',()=>popup('deform',selected),'添加控制点，绘制硬度和前后关系，为画面做局部动画','',picture||(!a?'请选择视频或图片':undefined),'网格动画 变形 木偶 动画 图钉 骨骼 操控 形变 Puppet mesh pin')
 add('物体抠像',()=>popup('subject',selected),'点选、框选或用笔补边，跟踪后抠像、打码、虚化或移除','',picture||(!a?'请选择视频或图片':undefined),'抠图 抠物 去背景 物体分割 选区 遮挡 移除物体 修补 打码 虚化 轮廓发光 马赛克 SAM2 rotobrush')
 add('人像抠像',()=>popup('portrait',selected),'本地分离人物，生成透明素材','',picture||(!a?'请选择视频或图片':undefined),'抠图 去除背景 人像分割 modnet')
 add('选剪台',()=>openSource(),'双监看 · 选段、三点剪辑、四点剪辑、替换和匹配帧','F2',p.media.length?undefined:'请先导入素材','原片 节目 选剪台 匹配帧 素材预览 三点 四点 入点 出点')
 add('关键帧曲线',()=>openGraph(c?.id),'分别调整各属性曲线、运动路径与速度','Ctrl Shift K',pick,'插值 曲线编辑器 图表编辑器 动画 时间 贝塞尔 运动路径 音量')
 add('控制层','control','文字、图形和视频联动，设置轴心、路径、表达式和声音驱动','','','父子关系 空对象 绑定 null parent 抖动 摆动 群组 音频驱动 频段 音量联动 音频响应 公式 随音乐 律动 expression wiggle')
 add('精细抠像',()=>popup('keyer',selected),'多色取样、亮度键、边缘与溢色抑制','',picture,'绿幕 蓝幕 去溢色 色度键')
 add('分层运镜','rig','多层视差、推拉、偏航、滚转与镜头变焦','','','镜头 运动 摄像机 相机 视差 2.5D 3D 运镜 景深')
 add('四角透视',()=>popup('pin',selected),'屏幕替换、角点动画与空间倾斜','',picture,'平面跟踪 3D 2.5D corner pin 透视变形 俯仰 偏航')
 add('导演剪辑',()=>popup('arc'),'按五段节奏剪辑，核对原片和对白切点','','','镜长 选镜 情绪 导演模式 剧情 短剧 预告 片头 节奏曲线 自动组片')
 add('镜头节奏',()=>popup('beatmap'),'查看镜长分布，对照前后原片与微调切点','',lengthOf(s)?undefined:'请先放入画面','镜头长度 分布 速度 切点 滚动 滑移 镜号 段落')
 add('参照剪辑',()=>popup('pace'),'分析参考视频切点、运动和色调，从自己的素材选镜','','','参考片 仿剪 剪同款 对标样片 节奏表 复刻节奏 运镜')
 add('镜头检测',()=>popup('scenes',selected),'逐帧检测切镜，保存为片段、标记或原片选段','',picture||(!c||a?.kind!=='video'||c.freeze||c.len<2?'请选择动态视频':undefined),'场景识别 智能拆分 自动切割 镜头拆分 找切点 智能分镜 分段')
 add('画面防抖',()=>{set({source:undefined});popup('steady',selected)},'稳定手持画面，调整平滑时间与裁边限制','',picture||(!c||a?.kind!=='video'||c.freeze||c.len<3?'请选择至少三帧的动态视频':undefined),'稳像 稳定 稳定器 摄像机 平滑 抖动')
 add('局部特效与人脸打码',()=>popup('regions',selected),'在原画上绘制多个区域，检测人脸、跟踪并应用效果','',picture||(!a||a.offline||a.changed||c?.adjustment?'请选择原片在线的画面':undefined),'隐私处理 遮挡 人脸马赛克 自动打码 模糊 蒙版 柔光')
 add('运动跟踪',()=>popup('tracking',selected),'让标签、模糊或马赛克跟随目标，也可稳定画面','',picture||(a?.kind!=='video'||c?.freeze?'请选择动态视频':undefined),'跟踪器 点跟踪')
 add('镜头特效',()=>{work('fx','effects');set({effectPage:'optics'})},'移动光源、局部范围与逐参数动画','',picture,'雾气 星芒 辉光 方向模糊 抖动 漩涡 散景 体积光 移轴 万花筒 湍流')
 add('效果与混合模式',()=>work('fx','effects'),'特效叠加、绿幕抠像与动态强度','',picture,'风格化 发光 颗粒 复古 色键 色度键 色差 辉光 暗角 滤镜 模糊 锐化')
 add('分层蒙版',()=>popup('roto',selected),'贝塞尔曲线、逐帧变形与相加减运算','',picture,'路径 蒙板 蒙版 rotoscope 抠像 排除 相交')
 add('运动模糊',()=>work('edit','animation'),'快门角度、拖尾方向与采样精度','',picture,'动画 图层 motion blur')
 add('绘制蒙版',()=>popup('poly',selected),'多边形遮罩、反向与羽化','',picture,'遮挡 mask')
 add('轨道遮罩',()=>popup('trackMatte',{id:t?.id}),'用其他视频轨或文字轨提供透明度和亮度','',picture,'matte alpha 反向')
 add('动画与关键帧',()=>work('edit','animation'),'位置、缩放、旋转、透明度与缓动曲线','',pick,'贝塞尔 缓入 缓出')
 add('添加调整层',addAdjustment,'统一处理下方的合成画面','Ctrl Alt A')
 add('三维合成','world','立体字、模型、相机、材质与灯光','','','3D 3d 立体标题 金属 挤出 GLB OBJ 三维建模 阴影 景深 空节点')
 add('平面相机跟踪',()=>popup('register',selected),'从实拍矩形反求三维相机，在原片上叠加文字、模型或粒子','',!c||!video||!a?'请选择视频或图片片段':undefined,'跟踪 3d 反求 匹配 镜头 matchmove 平面 三维跟拍 camera solve')
 add('按片段时间建画屏',()=>launchPlates(ids),'保留选中片段的取帧起点、速度、定格与相对时间，另加独立三维轨','',ids.length?undefined:'请选中视频或图片片段','多屏 立体相册 三维画屏 时间轴')
 add('三维影像',()=>popup('world',{plates:aIds.length?aIds:a?[a.id]:[] }),'用素材库的照片、透明图层或视频创建三维画屏与相册','','','三维画廊 曲面屏 立体相册 画屏 明暗浮雕 贴图')
 add('三维粒子',()=>popup('world',{particles:true}),'三维场景中的花瓣、碎片、星芒、文字汇聚与解体','','','粒子发射器 雨滴 光线 3d 萤火 飘雪 火星')
 if(a?.world)add('编辑三维合成',()=>popup('world',selected),'调整相机、灯光和三维动画','',pick)
 add('动态图形','art','粒子发射器、描边动画、重复器与预设','Shift G','','粒子特效 飘雪 彩纸 火花 萤火 流光 手绘 下雨 路径 动画 形状')
 if(a?.art)add('编辑动态图形',()=>popup('art',selected),'调整现有动效图层与关键帧','',pick)
 add('添加图形','figure','绘制矢量路径、线条、箭头和几何图形','G','', '渐变 矩形 圆形 星形')
 add('创建复合片段',()=>popup('compound',{ids}),'把选中的片段收进可编辑的子时间线','Ctrl Shift C',!ids.length?'先选择一个或多个片段':undefined,'预合成 嵌套')
 add('调色与示波器',()=>work('color'),'色彩曲线、LUT、直方图、波形与矢量示波器','',picture,'滤镜 预设 CUBE RGB 颜色')
 group('音频',AudioLines)
 const mixTrack=s.tracks.find(t=>t.id===state.channel&&t.type!=='text')||(t?.type!=='text'?t:undefined)||s.tracks.find(t=>t.type!=='text'&&t.clips.some(c=>mediaBy(p,c.asset)?.audio))
 add('5.1 空间混音',()=>popup('spatial',{id:mixTrack?.id}),'六声道总混、声源位置、移动路径与独听','','','立体声 环绕声 声道 多声道 5.1 低频 中置 LFE')
 add('轨道自动化',()=>popup('automation',{id:mixTrack?.id}),'曲线编辑，播放时触碰写入推子变化','',!mixTrack?'请先添加带声音的片段':mixTrack.locked?'轨道已锁定':undefined,'音量 声像 自动混音')
 add((state.scrub?'关闭':'开启')+'拖动听音',toggleScrub,'拖动播放头或逐帧移动时，试听当前时间点的声音','Shift S','','声音 擦洗 音频')
 add('混音台',()=>{work('mix');set({channel:t?.type!=='text'?t?.id:undefined})},'轨道音量、声像、均衡器、压缩器与人声闪避','','','EQ 调音台 监听 电平 duck 限幅 分轨')
 add('声音属性',()=>work('edit',video?'sound':'main'),'分离原声、降噪、人声增强与淡入淡出','',noSound,'音频分离 静音 音量')
 add('录制配音','voice','本机麦克风录音，跟读字幕或按出入点配音','Ctrl R','','旁白 录制声音 现场录音')
 add('人声与分轨',()=>popup('isolation',selected),'提取对白、压低背景、分开人声与伴奏或切换原声','',noSound,'降噪 提取人声 人声分离 分离人声 去人声 乐器 贝斯 鼓 四轨 环境声')
 add('频谱修音',()=>popup('spectral',selected),'框选、频谱笔、学习底噪、减轻齿音或电流声','',noSound,'频谱 笔刷 频率 低切 降噪 去噪 杂音 双声道 侧面 差值 50 Hz 60 Hz')
 add('音轨与声道',()=>popup('channels',selected),'独立提取内嵌音轨、拆分左右声道与试听','',noSound,'录屏 多音轨 流 立体声 麦克风')
 add('声音卡点',()=>popup('rhythm',selected),'按声音节奏标记或对齐切点','',noSound,'节拍 音乐 bpm')
 add('波形同步',()=>popup('align',ids.length>=2?{source:'clips',ids}:{source:'assets',ids:aIds}),'自动对齐录音和多机位画面','',!((ids.length>=2&&ids.length<=12)||(ids.length<2&&aIds.length>=2&&aIds.length<=12))?'选择 2 至 12 项有共同起点或同期声的素材或片段':undefined,'多机位 对轨 机位')
 add('对话导播',()=>popup('voicecut'),'根据发言或口型切换多机位，保留节目原录音','',!readyForVoices(s)?'请先通过波形同步或共同起点建立多机位时间线':undefined,'多机位 访谈 播客 说话人 分录 左右声道 麦克风 跟随发言')
 add('新建音频轨',()=>edit('添加音频轨',{op:'newTrack',type:'audio'}),'添加配音、音乐或音效轨道','','','新增音轨')
 group('字幕与文字',Type)
 add('识别字幕','speech','在本机转写时间线上已有的人声','','','ASR whisper 语音转文字')
 add('翻译字幕','translate','本地模型批量翻译与制作双语字幕','','','中英 双语')
 add('校对字幕','cueSheet','搜索替换、移动时间、拆分与合并字幕','','','批量 偏移')
 add('逐字动效',()=>popup('letters',c?.type==='text'?selected:{}),c?.type==='text'?'逐字、逐词或逐行动画，调整范围、曲线和材质':'在播放头位置制作动态标题','',c?.type==='text'?pick:undefined,'动画标题 文字 动效 立体 逐字 字幕 扫光 跟读 弹字 字浪')
 add('精修文字',()=>popup('typography',selected),'分段设色、逐词点亮与字距','',pick||(!c?.text?'请选择一个标题或字幕片段':undefined),'卡拉OK 高亮 花字 描边')
 add('添加标题',()=>addText(false),'在播放头位置新建文字片段','T')
 add('添加字幕',()=>addText(true),'新建一条对白字幕','Shift T')
 add('导入字幕',()=>run('captions'),'从 SRT 或 VTT 文件读取')
 add('导出字幕',()=>popup('export',{format:'srt'}),'保存为单独的 SRT 文件')
 group('时间线',Scissors)
 add('排版与参考线',()=>document.dispatchEvent(new Event('show-board')),'多层对齐、均匀分布、画面吸附和构图网格','','','居中 旋转 对齐 参考线 分布 图层')
 add('轨道导航','trackList','按轨道、文件、备注和台词定位','','','轨高 宽度 名称 搜索 定位')
 add('精剪',()=>openTrim(),'四帧对照、波纹修剪、滑动、滑移、滚动剪辑与试听','U','','切点 精细 trim slip slide roll')
 add('曲线变速与倒放',()=>popup('retime',selected),'自由调节速度，倒转视频或音频','',pick||(!a||a.kind==='image'||c?.freeze?'选择非定格的视频或音频片段':undefined),'时间重映射 reverse')
 add('入场、出场与变速',()=>work('edit','time'),'转场、淡化、时长与原片入点','',pick,'速度 快慢 motion')
 add('新建视频轨',()=>edit('添加视频轨',{op:'newTrack',type:'video'}),'叠加视频、图片或画中画')
 add('时间线模板','templates','自动换片、批量生成、修改文字与配色','','','批量套版 一键成片 标题 人物访谈 双画面 预告')
 add('存为时间线模板',()=>popup('templates',{saving:true}),'保存当前时间线的节奏、混音、排版与图形','',!lengthOf(s)?'时间线上还没有内容':undefined,'自定义模板 复用')
 add('新建时间线','newseq','在当前工程中建立另一条时间线')
 add('时间线设置','sequence','修改画面尺寸与背景色','','','画幅 分辨率')
 add('分割片段',()=>split(),'在播放头处切开未锁定的片段','Ctrl B',!lengthOf(s)?'请先添加片段':undefined)
 add('复制到后方',()=>duplicateClips(),'复制所选片段并放到后方','Ctrl D',!ids.length?'请先选择片段':undefined)
 add('粘贴属性',pasteProperties,'从复制的片段中选择要应用的属性','Ctrl Shift V',!ids.length?'请先选择片段':undefined)
 add('适应完整时间线',()=>{work('edit');fit()},'缩放到所有片段可见','Shift Z')
 add('定位时间码','go','跳到指定的时间码或秒数','Ctrl Shift G')
 group('审片',ShieldCheck)
 add('审片与问题清单',()=>{set({right:'review'});showPanel('R')},'检查当前时间线与导出报告','','','质量 闪黑 静音 字幕')
 add('逐帧验版','conform','比较历史版本或基准视频，定位局部变化和时间偏移','',!lengthOf(s)?'请先添加片段':undefined,'QC 验片 差异 查错 合版 像素')
 add('同帧对比','compare','原片、历史版本与当前帧的局部复查','Ctrl F',!lengthOf(s)?'请先添加片段':undefined,'DI 像素 取样 差分 擦拭')
 add('缓存到时间线',()=>cachePictures(),'优先缓存出入点范围、选中片段或播放头附近，混音保持实时','Ctrl Shift Enter',!lengthOf(s)?'请先添加片段':undefined,'后台 渲染 预览 缓存 流畅 卡顿')
 add(state.cachedPlayback?'停用时间线缓存':'使用时间线缓存',()=>{set({cachedPlayback:!state.cachedPlayback});clock.paint()},'播放时使用标尺下绿线对应的合成画面','','','渲染 预览 缓存 流畅')
 add('局部重剪','recut','对比选区内的原版和重剪版','',!lengthOf(s)?'请先添加片段':undefined,'AI 重剪 框选 选区 换镜头 改片')
 add('预渲染选段','proof','查看合成后的真实画面和声音','Ctrl Enter',!lengthOf(s)?'请先添加片段':undefined,'缓存 流畅 预览')
 add('添加标记','marker','在播放头位置记录备注','M')
 add('查看标记',()=>left('markers'),'定位待复查区域')
 group('文件',FolderOpen)
 add('导入素材',()=>run('import'),'选择本地视频、图片或音频','Ctrl I')
 add('导入分层设计稿','psd','将 PSD 或 PSB 拆为独立的图层')
 add('导入图片序列','imageSequence','按编号组装连续画帧，检查缺帧')
 add('交给 AE / 剪映','handoff','分镜 MP4、分轨 WAV、独立 SRT 或 AE 导入脚本','','','After Effects jsx 剪映 重剪 导出 字幕 分镜 交接')
 add('时间线交换','exchange','导入或导出 OpenTimelineIO 与剪辑表','','','otio csv')
 add('批量导出与预设','batch','多条时间线、按镜头分段和多格式队列','','','交付 导出队列 批量渲染')
 add('导出成片','export','视频、透明通道、音频与分轨文件','Ctrl E','','mp4 prores mov alpha wav 4k')
 add('保存当前帧',()=>popup('export',{format:'png'}),'导出当前画面的 PNG 图片','Ctrl Shift E')
 add('另存工程','duplicate','保留当前工程，创建独立副本','Ctrl Shift S')
 add('打包工程和素材',()=>popup('duplicate',{pack:true}),'复制素材并校验，供团队交付')
 add('核对打包素材','verifyPack','校验团队交付文件与校验清单')
 add('批量重连原片','locate','重新定位离线或被移动的文件')
 add('剪辑回放','journal','按步骤回放画面和时间线，查看 Agent 操作或恢复版本','Ctrl J','','过程 留存 回看 版本 恢复 回放 记录 Codex')
 add('版本记录','history','查看和恢复之前保存的版本','Ctrl H','','撤销 历史')
 add('打开工程所在文件夹',()=>run('reveal',{file:state.snap!.file}),'在资源管理器中显示')
 add('任务中心','tasks','查看进度、导出结果和错误')
 add('面板布局','desk','调整工具和属性面板，保存自己的工作区','Ctrl Shift L','','恢复 位置 调整 左右 交换')
 add('独立监看','display','在单独窗口或另一台显示器查看节目画面','Ctrl Shift P','','第二屏幕 双屏 副屏 全屏 干净输出')
 add('偏好设置','settings','缓存管理、代理、模型和授权','','','设置')
 add('使用手册','handbook','中文帮助、常用流程、故障排查与示例','Shift F1','','帮助 入门 指南 文档')
 add('快捷键','keyboard','常用按键和鼠标操作','F1')
 return items
}
function results(q:string,commands:Command[]){
 const p=getP(),s=getS(),r=q.trim(),tag=r[0]||'',just='@#>:'.includes(tag)&&!!tag
 const tokens=(just?r.slice(1):r).trim().split(/\s+/).map(clean).filter(Boolean)
 const match=(v:string)=>tokens.every(t=>v.includes(t))
 const rows:Command[]=[]
 if(!just||tag==='>'){
  const score=(c:Command)=>{const t=clean(c.label);return (tokens.length?(t===tokens.join('')?200:match(t)?90:0):0)+(c.why?0:15)+Math.max(0,10-(recent.indexOf(c.label)<0?20:recent.indexOf(c.label)))*2}
  rows.push(...commands.filter(c=>match(c.words)).sort((a,b)=>score(b)-score(a)))
 }
 if(!r||tag==='>')return rows
 if((tag===':'||/^\d[\d:.]*$/.test(r))&&r!==':')try{
  const f=parseTC(tag===':'?r.slice(1):r,s.fps)
  if(Number.isSafeInteger(f)&&f>=0&&f<=Math.max(lengthOf(s),36000*s.fps))rows.unshift({label:'跳到 '+tc(f,s.fps),icon:Clock3,section:'时间码',words:'',dynamic:true,action:()=>gotoFrame(f)})
 }catch{}
 if(tag===':')return rows
 const base=rows.length
 if(!just||tag==='@')for(const a of p.media){
  if(rows.length>=base+35)break
  if(match(clean([a.name,a.tag,a.notes].join(' '))))rows.push({label:a.name,icon:a.kind==='audio'?AudioLines:a.kind==='image'?Image:Film,section:'素材',words:'',tip:a.offline?'原片离线':a.kind==='image'?a.w+' × '+a.h:tc(Math.round(a.duration*s.fps),s.fps),dynamic:true,action:()=>{set({workspace:'edit',left:'media'});showPanel('L');selectAsset([a.id],true)}})
 }
 if(!just||tag==='#'){
  for(const m of s.marks){
   if(rows.length>=base+65)break
   if(match(clean(m.text)))rows.push({label:m.text,icon:Flag,section:'标记',words:'',dynamic:true,keys:tc(m.frame,s.fps),action:()=>{set({workspace:'edit',left:'markers'});gotoFrame(m.frame)}})
  }
  for(const t of s.tracks)for(const c of t.clips){
    if(rows.length>=base+100)break
    if(match(clean(clipName(c)+' '+t.name)))rows.push({label:clipName(c),icon:c.type==='text'?Type:Clapperboard,section:'片段',words:'',dynamic:true,tip:t.name,keys:tc(c.start,s.fps),action:()=>{set({workspace:'edit',inspectTab:'main'});gotoFrame(c.start,[c.id],true)}})
  }
 }
 return rows
}
export function Commands(){
 const snap=use('snap'),focus=use('focus'),assets=use('assets')
 const [q,Q]=useState(''),[pick,P]=useState(0),list=useRef<HTMLDivElement>(null)
 const cmds=useMemo(tools,[snap,focus,assets])
 const rows=useMemo(()=>results(q,cmds),[q,cmds])
 const index=Math.min(pick,rows.length-1),current=rows[index]
 useLayoutEffect(()=>{if(index>=0)list.current?.children[index]?.scrollIntoView({block:'nearest'})},[index,q])
 const apply=(item?:Command)=>{
    if(!item||item.why)return
    if(!item.dynamic){if(recent.includes(item.label))recent.splice(recent.indexOf(item.label),1);recent.unshift(item.label);recent.length=Math.min(8,recent.length)}
    close();item.action()
 }
 return <Modal title="查找工具与内容" wide="command-box" heading={<kbd>Ctrl K</kbd>} footer={<><small><ArrowUp size={13}/><ArrowDown size={13}/> 选择　<CornerDownLeft size={13}/> 执行</small><span className="grow"/><small>{rows.length} 项{current?.why?'　'+current.why:''}</small></>}>
  <div className="cmd-field"><Search size={19}/><input role="combobox" autoComplete="off" spellCheck={false} aria-controls="cmd-list" aria-label="搜索工具和工程" aria-expanded="true" aria-activedescendant={current?'cmd-'+index:undefined} data-autofocus maxLength={160} value={q} onChange={e=>{Q(e.target.value);P(0)}} placeholder="搜索工具、素材、标记和片段…" onKeyDown={e=>{
   if(e.nativeEvent.isComposing||!rows.length)return
   if(e.key==='Enter'){e.preventDefault();apply(current)}
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();P((index+(e.key==='ArrowUp'?-1:1)+rows.length)%rows.length)}
  }}/></div>
  <div className="cmd-tips">{[['>','工具'],['@','素材'],['#','标记和片段'],[':','秒数或时间码']].map(([tag,label])=><button key={tag} onClick={()=>{Q(tag);P(0);document.querySelector<HTMLInputElement>('.cmd-field input')?.focus()}}><kbd>{tag}</kbd>{label}</button>)}</div>
  <div className="cmd-list scroll" ref={list} id="cmd-list" role="listbox" aria-label="匹配项">
  {rows.map((x,i)=><div key={x.label+i} id={'cmd-'+i} role="option" aria-selected={index===i} aria-disabled={!!x.why} title={x.why||x.tip||x.label} onPointerMove={e=>{if(Math.abs(e.movementX)+Math.abs(e.movementY)>0&&pick!==i)P(i)}} onClick={()=>{P(i);apply(x)}}><x.icon size={17}/><div><b className="ellipsis">{x.label}</b><small className="ellipsis">{x.why||x.tip}</small></div>{x.keys&&<kbd>{x.keys}</kbd>}<span>{x.section}</span></div>)}
  {!rows.length&&<Empty icon={ListFilter} title="没有匹配项">简化关键词，或选择上方分类查看可用内容。</Empty>}
  </div>
 </Modal>
}
