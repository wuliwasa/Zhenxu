'use strict'
const fs=require('node:fs'),p=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const here=p.join(__dirname,'../assets/open-fonts'),fonts=require('../assets/open-fonts/catalog.json')
const supplied=p.join(__dirname,'../../deps/fonts')
const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex')
function verifyFonts(base=supplied){
 const files=[],seen=new Set()
 for(const face of fonts){
    const license=fs.readFileSync(p.join(here,face.id+'-OFL.txt'))
    assert(sha(license)===face.licenseSHA256&&/SIL OPEN FONT LICENSE/i.test(license.toString()),'字体许可有变动 '+face.label)
    for(const f of face.files){
       assert(/^[A-Za-z0-9-]+\.(ttf|otf)$/.test(f.file)&&!seen.has(f.file))
       seen.add(f.file)
       const raw=fs.readFileSync(p.join(base,f.file))
       assert(raw.length===f.bytes&&sha(raw)===f.sha256,'内置字体校验未通过 '+f.file)
       files.push(f.file)
    }
 }
 return files
}
function installFonts(res,license){
 const files=verifyFonts()
 fs.mkdirSync(res,{recursive:true});fs.mkdirSync(license,{recursive:true})
 for(const file of files)fs.copyFileSync(p.join(supplied,file),p.join(res,file))
 for(const file of [...fonts.map(x=>x.id+'-OFL.txt'),'catalog.json'])fs.copyFileSync(p.join(here,file),p.join(license,file))
 console.log('内置开源字体',fonts.length,'个家族，',verifyFonts(res).length,'个文件已核对')
}
module.exports={verifyFonts,installFonts}
if(require.main===module)console.log('开源字体文件及许可证校验通过',verifyFonts().length)
