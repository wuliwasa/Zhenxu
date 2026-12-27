'use strict'
const fs=require('node:fs'),path=require('node:path')
process.chdir(path.join(__dirname,'..'))
const escape=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')
const svg=read('assets/logo.svg'),book=JSON.parse(read('assets/handbook.json'))
const title='帧序使用手册'
const issue=require('../package.json').version
const agent=require('./handbook-static.cjs')
const data=book.map(([cat,head,intro,blocks,samples],i)=>{
 const code=String(i+1).padStart(2,'0')
 return {
  nav:`<a href="#page${code}"><i>${code}</i>${escape(head)}</a>`,
  page:`<section id="page${code}" tabindex="-1">
    <div class="cap">${escape(cat)}<b></b>${code} / ${book.length}</div>
    <h2>${escape(head)}</h2>
    <p class="intro">${escape(intro)}</p>
    ${blocks.map(([name,body],n)=>`<div class="step"><span>${n+1}</span><div><h3>${escape(name)}</h3><p>${escape(body)}</p></div></div>`).join('\n')}
    ${samples?.length?`<div class="samples"><h3>试试这些剪辑要求</h3>${samples.map(t=>`<p>${escape(t)}</p>`).join('')}</div>`:''}
  </section>`
 }
})
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title} · Windows</title><style>
*{box-sizing:border-box}html{scroll-padding-top:1.2rem}body{margin:0;color:#162729;background:#f8faf9;font:16px/1.85 'Segoe UI','Microsoft YaHei UI',sans-serif}
body>div{display:grid;grid-template-columns:280px 1fr;max-width:1220px;margin:auto;gap:clamp(25px,5vw,90px);padding:0 max(20px,3vw)}
h1,h2,h3,p{margin:0}main{padding:42px 0}aside{position:sticky;top:0;height:100vh;overflow:auto;padding:36px 10px 24px 0;scrollbar-width:thin}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:23px}svg{height:38px;width:38px}.brand small{font-weight:400;font-size:13px;color:#57716d;margin-left:auto}
input,button{font:inherit;color:inherit;background:white;border:1px solid #c8d8d5;border-radius:7px;font-size:14px}input{padding:7px 11px;width:100%;margin:26px 0 12px}
button{cursor:pointer;padding:6px 12px}button:hover{border-color:#008869}nav a{font-size:14px;color:#2a4244;text-decoration:none;display:flex;align-items:center;gap:10px;padding:8px;border-radius:7px;margin-bottom:2px}
nav a.on,nav a:hover{background:#dfefe9;color:#006c54}nav i{font:12px Consolas,monospace;color:#678380}header{border-radius:20px;background:#122e2e;color:#f6fcfb;padding:clamp(24px,4vw,56px);position:relative;overflow:hidden}
header:after{content:"";position:absolute;right:-56px;bottom:-85px;width:40%;height:140%;transform:skew(-34deg);background:repeating-linear-gradient(0deg,#185950 0 32px,transparent 32px 52px);opacity:.55;pointer-events:none}
header div{position:relative;z-index:1}h1{font-size:36px;letter-spacing:2px}header p{color:#b7d4ce;font-size:15px;margin:0 0 20px}.cap{display:flex;align-items:center;gap:16px;font:14px 'Segoe UI','Microsoft YaHei UI',sans-serif;color:#087461;font-weight:600}
.cap b{width:46px;border-bottom:1px solid #87b2a9}section{padding:50px 0;border-bottom:1px solid #dbe4e2}h2{font-size:28px;line-height:1.5;margin:15px 0 9px}.intro{font-size:17px;color:#46635e;margin-bottom:26px}
.step{display:flex;gap:16px;margin-top:22px}.step span{background:#e3f1eb;color:#096c54;border-radius:8px;text-align:center;height:30px;flex:0 0 30px;line-height:30px;font-weight:bold;font-size:14px}
h3{font-size:17px;font-weight:600;line-height:30px;margin-bottom:3px}.step p{color:#37494b}.samples{background:#ebf4f1;border-radius:12px;margin-top:22px;padding:20px 26px;color:#0d5144;font-size:15px}
.samples p{border-top:1px solid #cee3dc;padding-top:10px;margin-top:10px}.samples p:last-child{margin-bottom:0}.samples p::selection{color:white;background:#10725e}
[hidden]{display:none!important}a,button,input{outline-offset:3px}a:focus-visible,button:focus-visible,input:focus-visible{outline:2px solid #009a7b}#empty{padding:24px 0}footer{font-size:13px;color:#516c67;padding-top:24px}
@media(max-width:820px){body>div{display:block}aside{position:static;height:auto;padding-right:0}nav{max-height:220px;overflow:auto}main{padding-top:0}h1{font-size:29px}h2{font-size:23px}section{padding:28px 0}}
@page{size:A4;margin:18mm}
@media print{body{color:#111;background:white;font-size:11pt}body>div,main{display:block;padding:0}aside,header,footer,#empty{display:none}section,section[hidden]{display:block!important;break-before:page;padding:0;border:none}section:first-of-type{break-before:auto}h2{font-size:18pt}.step,.samples{break-inside:avoid}.intro,.samples{font-size:11pt}h3{font-size:12pt}.step{margin-top:14px}}
${agent.css}</style></head>
<body><div><aside><div class="brand">${svg}帧序<small>Windows · v${issue}</small></div><div class="manual-tools"><input id="find" type="search" placeholder="搜索章节与操作" aria-label="搜索章节与操作">${agent.button}</div><nav aria-label="使用手册目录">${data.map(x=>x.nav).join('\n')}</nav></aside>
<main><header><div><h1>本地剪辑使用手册</h1><p>在帧序里，按 Shift F1 查看本手册。按 Ctrl K 查找工具。</p><button id="print">打印或另存全部章节</button></div></header>
<p role="status" id="empty" hidden>没有匹配的章节。可以试试「音轨」「导出」或「代理」。</p>
${data.map(x=>x.page).join('\n')}
<footer>帧序　/　离线帮助　·　从工程开始，逐帧检查交付。</footer>
</main></div>
${agent.dialog}
<script>
const sections=Array.from(document.querySelectorAll('section')),links=Array.from(document.querySelectorAll('nav a')),find=document.querySelector('#find')
const norm=t=>t.normalize('NFKC').replace(/\\s+/g,'').toLowerCase(),content=sections.map(p=>norm(p.textContent))
const filter=()=>{const term=norm(find.value);let n=0;sections.forEach((p,i)=>{p.hidden=links[i].hidden=!content[i].includes(term);if(!p.hidden)n++});document.querySelector('#empty').hidden=!!n;window.scrollTo(0,0)}
find.oninput=filter;find.onkeydown=e=>{if(e.key==='Enter')links.find(a=>!a.hidden)?.click()}
document.querySelector('#print').onclick=()=>window.print()
function current(){let i=sections.findLastIndex(p=>!p.hidden&&p.getBoundingClientRect().y<innerHeight*.24)
if(i<0)i=sections.findIndex(p=>!p.hidden)
links.forEach((l,k)=>{l.classList.toggle('on',i===k);if(i===k)l.setAttribute('aria-current','location');else l.removeAttribute('aria-current')})}
let frame=0;window.addEventListener('scroll',()=>{if(!frame)frame=requestAnimationFrame(()=>{frame=0;current()})},{passive:true});find.addEventListener('input',current);current()
</script>
<script>${agent.script()}</script></body></html>`
fs.mkdirSync('docs',{recursive:true})
fs.writeFileSync('docs/'+title+'.html',html)
console.log(book.length+' 节 · '+title+'.html')
