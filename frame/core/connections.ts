/** Only stable protocol settings and suggestions. The user may supply any enabled model id. */
export type Profile={url:string;model:string;hasKey:boolean}
export type Profiles=Record<string,Profile>
type Service={id:string;name:string;url:string;models:string[];hint?:string}
export const services:Service[]=[
 {id:'deepseek',name:'DeepSeek · 深度求索',url:'https://api.deepseek.com',models:['deepseek-flash','deepseek-v4-pro'],hint:'Flash 支持选镜缩略图。V4 Pro 请使用文字。'},
 {id:'qwen',name:'通义千问 · 阿里云百炼',url:'https://dashscope.aliyuncs.com/compatible-mode/v1',models:['qwen-plus','qwen-flash','qwen-vl-plus','qwen-vl-max'],hint:'默认北京地域。发送画面时请选择支持视觉的模型。'},
 {id:'kimi',name:'Kimi · 月之暗面',url:'https://api.moonshot.cn/v1',models:['kimi-k3.1-pro','kimi-k2.5','moonshot-v1-32k']},
 {id:'glm',name:'智谱 GLM · BigModel',url:'https://open.bigmodel.cn/api/paas/v4',models:['glm-4.5-flash','glm-4.6v']},
 {id:'doubao',name:'豆包 · 火山方舟',url:'https://ark.cn-beijing.volces.com/api/v3',models:[],hint:'可填写模型 ID 或已开通的 ep- 推理接入点 ID。'},
 {id:'minimax',name:'MiniMax · 稀宇',url:'https://api.minimaxi.com/v1',models:['MiniMax-M4','MiniMax-M2.7']},
 {id:'hunyuan',name:'腾讯混元',url:'https://api.hunyuan.cloud.tencent.com/v1',models:['hunyuan-turbos-latest','hunyuan-vision']},
 {id:'qianfan',name:'百度千帆 · 文心',url:'https://qianfan.baidubce.com/v2',models:[],hint:'填写已开通的千帆模型 ID。'},
 {id:'silicon',name:'硅基流动 · SiliconFlow',url:'https://api.siliconflow.cn/v1',models:[]},
 {id:'openai',name:'OpenAI · GPT',url:'https://api.openai.com/v1',models:['gpt-4.1-mini','gpt-4.1','gpt-5-mini'],hint:'选择支持 Chat Completions 的模型。使用 API 密钥，和 Codex 登录分开。'},
 {id:'claude',name:'Anthropic · Claude',url:'https://api.anthropic.com/v1',models:['claude-sonnet-4-6','claude-haiku-4-5'],hint:'使用原生 Messages 接口。'},
 {id:'gemini',name:'Google · Gemini',url:'https://generativelanguage.googleapis.com/v1beta/openai',models:[],hint:'使用 Gemini API 的 OpenAI 兼容接口。'},
 {id:'xai',name:'xAI · Grok',url:'https://api.x.ai/v1',models:[]},
 {id:'router',name:'OpenRouter',url:'https://openrouter.ai/api/v1',models:[]},
 {id:'ollama',name:'Ollama · 本机',url:'http://127.0.0.1:11434/v1',models:[],hint:'启动 Ollama 后读取本机模型列表。'},
 {id:'lmstudio',name:'LM Studio · 本机',url:'http://127.0.0.1:1234/v1',models:[],hint:'请先在 LM Studio 开启本机服务。'},
 {id:'custom',name:'自定义 · OpenAI 兼容',url:'',models:[],hint:'使用 HTTPS 或本机 HTTP 的 Chat Completions 接口。'}
]
export function service(id?:string){return services.find(s=>s.id===id)||services.at(-1)!}
export function profile(profiles:Profiles|undefined,id?:string):Profile{
 const s=service(id)
 return profiles?.[s.id]||{url:s.url,model:s.models[0]||'',hasKey:false}
}
export function canSendImages(id:string|undefined,model:string){
 if(id==='deepseek')return !/^(deepseek-v4-pro|deepseek-chat|deepseek-reasoner)$/i.test(model.trim())
 if(id==='qwen'&&/^qwen-(plus|flash|max)$/i.test(model))return false
 if(id==='kimi'&&/^moonshot-v1-/.test(model))return false
 if(id==='minimax'&&/^minimax-m2/i.test(model))return false
 if(id==='glm'&&/^glm-4\.5-flash$/i.test(model))return false
 return true
}
export const clients:[string,string][]=[
 ['toml','Codex · TOML'],['workbuddy','WorkBuddy'],['claude','Claude Code'],['desktop','Claude Desktop'],['gemini','Gemini CLI'],['cursor','Cursor'],['vscode','VS Code · Copilot'],['windsurf','Windsurf'],['cline','Cline'],['roo','Roo Code'],['cherry','Cherry Studio'],['trae','TRAE'],['opencode','OpenCode 2'],['opencode1','OpenCode 1'],['json','通用 MCP · JSON'],['cmd','PowerShell · 检查连接']
]
export function clientConfig(style:string,exe:string){
 const server={command:exe,args:['--mcp']}
 const local={type:'local',command:[exe,'--mcp']}
 const json=(x:unknown)=>JSON.stringify(x,null,2)
 if(style==='toml')return '[mcp_servers.zhenxu]\ncommand = '+JSON.stringify(exe)+'\nargs = ["--mcp"]'
 if(style==='cmd')return "& '"+exe.replaceAll("'","''")+"' status"
 if(style==='vscode')return json({servers:{zhenxu:{type:'stdio',...server}}})
 if(style==='opencode')return json({mcp:{servers:{zhenxu:local}}})
 if(style==='opencode1')return json({mcp:{zhenxu:{...local,enabled:true}}})
 return json({mcpServers:{zhenxu:style==='claude'?{type:'stdio',...server}:server}})
}
export function configTip(style:string){
 if(style==='toml')return '加入 Codex 的 config.toml，重新载入后请用 zx_status 检查连接。'
 if(style==='cmd')return '检查当前工程是否已开启外部连接。'
 if(style==='vscode')return '合并到 VS Code 的 mcp.json 中，保留已有 servers 条目。'
 if(style.startsWith('opencode'))return '合并到 opencode.json 已有的 mcp 配置中。'
 if(style==='workbuddy')return '在 WorkBuddy 侧栏打开「插件 → MCP 服务器 → 配置 MCP」，把下方 zhenxu 条目合并到 mcpServers 后保存。'
 if(style==='gemini')return '合并到 Gemini CLI 的 settings.json 中。'
 if(style==='claude')return '合并到 Claude Code 项目的 .mcp.json 中。'
 return '在客户端的 MCP 设置中合并配置，或选 stdio 并分别填写命令和参数。'
}
