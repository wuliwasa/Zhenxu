// Cache keys refer to integer source samples, never a rounded timeline frame.
export const hz=48000
export const pageSize=4*hz
export const toSample=(time:number)=>Math.round(time*hz)
