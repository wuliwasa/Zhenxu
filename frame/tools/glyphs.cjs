
const p=require('node:path'),cp=require('node:child_process'),fs=require('node:fs')
const root=p.resolve(__dirname,'..')
fs.mkdirSync(p.join(root,'build'),{recursive:true})
cp.execFileSync(p.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),['/nologo','/optimize+','/platform:x64','/target:exe','/r:System.Drawing.dll','/r:System.Web.Extensions.dll','/out:build\\glyphs.exe','/codepage:65001','tools\\glyphs.cs'],{cwd:root,stdio:'inherit',windowsHide:true})
