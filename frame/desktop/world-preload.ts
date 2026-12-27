
import {ipcRenderer} from 'electron'
// The hidden renderer never gets access to studio IPC. A dedicated channel
// carries only in-memory scene data, frame numbers, reports and image bytes.
ipcRenderer.once('world',event=>{
 window.postMessage('world','*',[event.ports[0]])
})
