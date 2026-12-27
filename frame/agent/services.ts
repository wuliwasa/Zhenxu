import {canSendImages} from '../core/connections'
export type Chat={url:string;model:string;apiKey?:string;provider?:string}
function validated(url:string){
 let u:URL
 try{u=new URL(url)}catch{throw Error('请填写模型服务的完整地址')}
 if(u.password||u.username||u.search||u.hash||!(u.protocol==='https:'||(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname))))throw Error('仅支持 HTTPS 地址或本机的 HTTP 模型服务')
 return u.href.replace(/\/+$/,'')
}
export function endpoint(url:string,provider?:string){
 const clean=validated(url),suffix=provider==='claude'?'/messages':'/chat/completions'
 return clean.endsWith(suffix)?clean:clean+suffix
}
const headers=(c:Chat):Record<string,string>=>c.provider==='claude'
 ?{'anthropic-version':'2023-06-01',...(c.apiKey?{'x-api-key':c.apiKey}:{})}
 :c.apiKey?{Authorization:'Bearer '+c.apiKey}:{}
function failure(status:number){
 const hints:Record<number,string>={400:'检查模型 ID、视觉能力和输入格式',401:'请重新填写本服务的 API 密钥',402:'请检查服务额度',403:'请检查密钥的地域、模型权限或可用区域',404:'请核对接口地址和模型名称',413:'请减少缩略图和文字',429:'请检查额度或稍后重试'}
 return Error('模型服务返回 HTTP '+status+'，'+(hints[status]||'请核对地址、模型权限和服务状态')+'。')
}
export async function listModels(c:Chat,signal:AbortSignal=AbortSignal.timeout(16000)){
 const url=validated(c.url).replace(/\/(chat\/completions|messages)$/,'')+'/models'
 const r=await fetch(url,{method:'GET',headers:headers(c),signal,redirect:'error'})
 if(!r.ok)throw failure(r.status)
 const result:any=await r.json().catch(()=>null)
 const rows=result?.data||result?.models
 if(!Array.isArray(rows))throw Error('该服务未提供标准的模型列表，请直接填写可用的模型 ID。')
 const ids:string[]=rows.map((a:any)=>a?.id||a?.name).filter((s:unknown)=>typeof s==='string'&&s.trim()&&s.length<=120&&!/[\x00-\x1f]/.test(s))
 if(!ids.length)throw Error('未读取到可用模型，可手动填写模型 ID。')
 return [...new Set(ids)].sort().slice(0,1500)
}
export function requestBody(c:Chat,original:any){
 const b={...original}
 if(!canSendImages(c.provider,c.model)&&b.messages.some((m:any)=>Array.isArray(m.content)&&m.content.some((p:any)=>p.type==='image_url')))throw Error('当前模型仅适合文字。请关闭发送缩略图或切换到视觉模型。')
 if(c.provider==='claude'){
   const system=b.messages.find((m:any)=>m.role==='system')?.content
   const messages=b.messages.filter((m:any)=>m.role!=='system').map((m:any)=>{
      if(!Array.isArray(m.content))return m
      return {...m,content:m.content.map((p:any)=>p.type==='image_url'?{type:'image',source:{type:'base64',media_type:'image/jpeg',data:p.image_url.url.split(',')[1]}}:p)}
   })
   return {model:c.model,max_tokens:b.max_tokens,stream:false,system,messages}
 }
 if(c.provider==='deepseek'){
   b.thinking={type:'disabled'}
   b.response_format={type:'json_object'}
 }
 if(c.provider==='qwen'&&/^qwen(3|-(plus|flash|max))/i.test(c.model))b.enable_thinking=false
 if(c.provider==='glm'&&/^glm-[45]/i.test(c.model))b.thinking={type:'disabled'}
 if(c.provider==='kimi'){
   if(/^kimi-k2\.[56]/i.test(c.model))b.thinking={type:'disabled'}
   delete b.temperature
 }
 if(c.provider==='openai'){
   b.max_completion_tokens=b.max_tokens
   delete b.max_tokens
   if(/^(gpt-5|o\d)/i.test(c.model)){
     delete b.temperature
     b.max_completion_tokens=Math.max(1200,b.max_completion_tokens*2)
   }
 }
 if(['gemini','minimax','xai','router'].includes(c.provider||'')){
    delete b.temperature
    b.max_tokens=Math.max(1400,b.max_tokens*2)
 }
 return b
}
export async function serviceReply(c:Chat,original:any,signal:AbortSignal){
 const r=await fetch(endpoint(c.url,c.provider),{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json',...headers(c)},body:JSON.stringify(requestBody(c,original))})
 if(!r.ok)throw failure(r.status)
 const msg:any=await r.json().catch(()=>null)
 if(!msg||typeof msg!=='object')throw Error('服务未返回有效 JSON，检查接口地址。')
 if(c.provider!=='claude')return msg
 const content=Array.isArray(msg.content)?msg.content.filter((p:any)=>p.type==='text').map((p:any)=>p.text).join(''):''
 return {choices:[{message:{content}}],usage:{prompt_tokens:msg.usage?.input_tokens,completion_tokens:msg.usage?.output_tokens}}
}
