import assert from 'node:assert/strict'
import {agentBrief,agentClients,agentName,isClient,type Transfer} from '../core/agent-transfer'
import {off} from '../core/access'
const access={...off(),on:true,words:true,frames:true,script:true,edit:true,export:true,directOnly:true,ids:['do-not-expose-this-id']}
const sample:Transfer={client:'toml',bridge:'zx-agent.exe',access,project:'project-a',sequence:'seq-a',prompt:'删掉重复镜头',movie:true,captions:true,speech:true,record:true}
const body=agentBrief(sample)
for(const v of ['Codex','zx-agent.exe','project-a','seq-a','删掉重复镜头','zx_handbook','zx_script','zx_status','zx_transcribe','zx_screen','zx_simulate','zx_export','editable=true','zx_report','zx_output','禁止转交'])assert(body.includes(v),v)
assert(!body.includes('zx_finish')&&!body.includes('do-not-expose-this-id'))
for(const client of ['local','unknown','cmd','deepseek','__proto__']){
 assert(!isClient(client))
 assert.throws(()=>agentBrief({...sample,client}))
}
assert.throws(()=>agentBrief({...sample,access:off()}))
assert.throws(()=>agentBrief({...sample,project:''}))
assert.throws(()=>agentBrief({...sample,sequence:''}))
assert.equal(agentClients[0][0],'toml')
for(const [client] of agentClients){
 assert(isClient(client))
 assert(agentBrief({...sample,client}).includes(agentName(client)))
}
const noModels=agentBrief({...sample,speech:false})
assert(noModels.includes('已有字幕')&&!noModels.includes('zx_transcribe'))
const read=agentBrief({...sample,access:{...off(),on:true}})
for(const token of ['zx_export','zx_note','zx_script','zx_output','zx_contact','zx_edit','zx_screen','zx_transcribe'])assert(!read.includes(token),token)
assert(read.includes('只读'))
const text=agentBrief({...sample,access:{...access,frames:false,script:false},movie:false,record:false,captions:false})
assert(!text.includes('zx_script')&&!text.includes('zx_note')&&!text.includes('zx_contact')&&!text.includes('zx_export')&&!text.includes('zx_transcribe'))
const batch=agentBrief({...sample,project:undefined,sequence:undefined,series:{batch:'batch-a',session:'session-a',count:2}})
for(const token of ['zx_finish','batch-a','session-a','2 集','next=true','next=false'])assert(batch.includes(token))
console.log('通过外部任务生成、只读与子集授权、无模型、客户端选择和批次区分')
