'use strict'
// Render the same Markdown as the app and CLI. The offline file has no dependency
// on a running editor, a project, a server or localStorage.
const path=require('node:path')
const es=require('esbuild')

exports.button=`<button id="agent-open" class="agent-primary" aria-haspopup="dialog" aria-controls="agent-dialog">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10l7.5 3.5L14 21zM10.5 13.5 21 3"/></svg>发给 Agent
</button>`

exports.dialog=`<dialog id="agent-dialog" aria-labelledby="agent-heading" aria-describedby="agent-help">
  <div class="agent-heading"><h2 id="agent-heading">发给 Agent</h2><button id="agent-close" aria-label="关闭">关闭</button></div>
  <p id="agent-help">把说明复制给 Agent 或作为文件附在对话中，再写下你的剪辑要求。只包含内置手册，不会上传内容或授予工程权限。</p>
  <div class="agent-row">
    <select id="agent-scope" aria-label="发送范围" autofocus>
      <option value="guide">剪辑指南（推荐）</option>
      <option value="chapter">当前章节</option>
      <option value="all">完整手册</option>
    </select>
    <span id="agent-count"></span>
  </div>
  <textarea id="agent-preview" aria-label="待发送的 Markdown 内容" readonly spellcheck="false"></textarea>
  <div class="agent-actions">
    <span id="agent-status" role="status"></span>
    <button id="agent-save">下载 Markdown</button>
    <button id="agent-copy" class="agent-primary">复制给 Agent</button>
  </div>
</dialog>`

exports.css=`
.manual-tools{position:sticky;top:0;z-index:3;background:#f8faf9;padding:18px 0 12px;display:flex;flex-direction:column;gap:9px}
.manual-tools input{margin:0}
.agent-primary{color:white;border-color:#006c54;background:#006c54;font-weight:600}
.agent-primary:hover{background:#005541;border-color:#005541}
#agent-open{display:flex;align-items:center;justify-content:center;gap:7px}
#agent-open svg{width:17px;height:17px}
html:has(#agent-dialog[open]){overflow:hidden}
#agent-dialog{width:min(780px,96vw);max-width:96vw;max-height:94vh;border:none;border-radius:15px;padding:clamp(14px,3vw,28px);color:#162729;font:14px/1.65 'Segoe UI','Microsoft YaHei UI',sans-serif;box-shadow:0 28px 90px #001b1d33}
#agent-dialog[open]{display:flex;flex-direction:column;gap:14px}
#agent-dialog::backdrop{background:#081f22a3}
.agent-heading,.agent-row,.agent-actions{display:flex;align-items:center;justify-content:space-between;gap:10px}
#agent-heading{font-size:22px;margin:0}
#agent-help,#agent-count{color:#46635e}
#agent-count{flex-shrink:0;font-variant-numeric:tabular-nums}
#agent-scope,#agent-preview{background:#f8faf9;color:inherit;border:1px solid #c8d8d5;border-radius:7px;outline-offset:2px}
#agent-scope{font:inherit;min-width:0;max-width:100%;padding:7px}
#agent-preview{font:14px/1.7 'Segoe UI','Microsoft YaHei UI',sans-serif;padding:14px;width:100%;height:48vh;min-height:110px;resize:none;overflow-wrap:anywhere}
#agent-status{color:#006c54;font-size:13px;flex:1}
@media(max-width:820px){#agent-open{position:fixed;bottom:16px;right:16px;z-index:2;box-shadow:0 3px 14px #001b1d30}body>div{padding-bottom:50px}}
@media(max-width:580px){.agent-actions{flex-wrap:wrap;justify-content:flex-end}#agent-status{flex-basis:100%}.agent-actions button{padding:6px 8px}#agent-dialog[open]{gap:10px}}
@media print{#agent-dialog[open],#agent-open{display:none}html:has(#agent-dialog[open]){overflow:visible}}
`

function initHandbook(handbookText){
 const get=id=>document.getElementById('agent-'+id)
 const dialog=get('dialog'),scope=get('scope'),preview=get('preview'),status=get('status')
 const option=scope.querySelector('option[value="chapter"]')
 let chapter,revision=0
 function refresh(){
  revision++
  preview.value=handbookText(scope.value,chapter)
  preview.setSelectionRange(0,0)
  preview.scrollTop=0
  get('count').textContent=preview.value.length.toLocaleString('zh-CN')+' 字符'
  status.textContent=''
 }
 get('open').onclick=()=>{
  // Use the chapter highlighted by the manual, including filtered searches.
  current()
  const selected=document.querySelector('nav a[aria-current="location"]')
  const section=selected&&document.getElementById(selected.hash.slice(1))
  chapter=section?Number(section.id.slice(4)):undefined
  option.disabled=!chapter
  option.textContent=chapter?'当前章节 · '+chapter+' '+section.querySelector('h2').textContent:'当前章节（无匹配）'
  scope.value='guide'
  refresh()
  dialog.showModal()
 }
 get('close').onclick=()=>dialog.close()
 scope.onchange=refresh
 get('copy').onclick=async()=>{
  const before=revision
  try{
   await navigator.clipboard.writeText(preview.value)
   if(before===revision)status.textContent='已复制，粘贴到 Agent 对话中即可。'
  }catch{
   if(before!==revision||!dialog.open)return
   preview.focus()
   preview.select()
   status.textContent='内容已选中，请按 Ctrl+C 复制，或使用设备的复制菜单。'
  }
 }
 get('save').onclick=()=>{
  const link=document.createElement('a')
  const name={guide:'剪辑指南',chapter:'手册第'+chapter+'章',all:'完整手册'}[scope.value]
  const url=URL.createObjectURL(new Blob([preview.value],{type:'text/markdown;charset=utf-8'}))
  link.href=url
  link.download='帧序-Agent-'+name+'.md'
  dialog.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
}

exports.script=()=>{
 const root=path.resolve(__dirname,'..')
 const contents=`import {handbookText} from './core/agent-handbook.ts';(${initHandbook.toString()})(handbookText)`
 const result=es.buildSync({stdin:{contents,resolveDir:root},bundle:true,write:false,minify:true,
  format:'iife',platform:'browser',target:'es2020',charset:'utf8',legalComments:'none',supported:{'inline-script':true}})
 return result.outputFiles[0].text
}
