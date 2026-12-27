/**
 * Closed AVC GOP, ISO length-prefixed form. For a single random access
 * picture only, simple non-reference slices away from the target are
 * disposable. Ambiguity, extensions and parameter updates stay in the stream.
 */
export function prefixSize(a:Uint8Array){
 if(a.length<7||a[0]!==1||(a[4]&252)!==252)return 0
 const size=1+(a[4]&3)
 return size===3?0:size
}
export function nonReference(a:Uint8Array,size:number){
 if(size!==1&&size!==2&&size!==4)return false
 let slice=false,units=0
 for(let i=0;i<a.length;){
    if(++units>384||i+size>=a.length)return false
    let n=0
    for(let j=0;j<size;j++)n=n*256+a[i++]
    if(n===0||i+n>a.length)return false
    const header=a[i]
    if(header===1){if(n<2)return false;slice=true}
    else if(header!==6&&header!==9&&header!==12)return false
    i+=n
 }
 return slice
}
