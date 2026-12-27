// Build the standalone 16-bit pass with the Windows framework compiler.
const p=require('node:path'),cp=require('node:child_process'),fs=require('node:fs')
const root=p.resolve(__dirname,'..')
fs.mkdirSync(p.join(root,'build'),{recursive:true})
cp.execFileSync(p.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),['/nologo','/optimize+','/platform:x64','/target:exe','/out:build\\surface.exe','/codepage:65001','tools\\surface.cs'],{cwd:root,stdio:'inherit',windowsHide:true})
