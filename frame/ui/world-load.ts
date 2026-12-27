
let flight:Promise<typeof import('./three-engine')>|undefined
export function viewport3D(){
 const url=new URL('world.mjs',location.href).href
 return flight??=import(url).catch(e=>{flight=undefined;throw e})
}
