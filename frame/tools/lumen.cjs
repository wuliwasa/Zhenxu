// Compile only our own static shader source into the Windows executable.
const path=require('node:path'),cp=require('node:child_process'),fs=require('node:fs')
const root=path.resolve(__dirname,'..'),out=path.resolve(root,'build','optic-bank.cjs')
fs.mkdirSync(path.join(root,'build'),{recursive:true})
require('esbuild').buildSync({absWorkingDir:root,entryPoints:['core/optic-shader.ts'],bundle:true,platform:'node',target:'node22',outfile:out})
const {programBank}=require(out),lib=programBank()
function num(n){const v=Buffer.alloc(4);v.writeUInt32LE(n);return v}
const parts=[num(lib.length)]
for(const text of lib){
 const data=Buffer.from(text,'utf8')
 parts.push(num(data.length),data)
}
fs.writeFileSync(path.join(root,'build','shaders.bin'),Buffer.concat(parts))
cp.execFileSync(path.join(process.env.WINDIR,'Microsoft.NET','Framework64','v4.0.30319','csc.exe'),['/nologo','/unsafe+','/optimize+','/platform:x64','/target:exe','/out:build\\lumen.exe','/resource:build\\shaders.bin,Programs','/codepage:65001','tools\\lumen.cs'],{cwd:root,stdio:'inherit',windowsHide:true})
