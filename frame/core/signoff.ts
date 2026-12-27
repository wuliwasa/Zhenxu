
import type {Report} from './model'
/** Values in this summary are observations. Only a human action creates a Decision. */
export type Criterion={name:string;status:'ok'|'check'|'info';actual:string;detail?:string;f?:number}
export type Deliverable={fps:number;width:number;height:number;frames:number;checks:Criterion[];videoSha?:string;videoSize?:number;snapshot?:string;snapshotSha?:string;fingerprint:string}
export type Decision={time:string;task:string;index:number;type:'accepted'|'changes';text:string;frame:number;reviewer:string;project:string;sequence:string;videoSha:string;sheet:string}
export type SignoffInfo={missing?:string[];live:boolean;available:boolean;snapshot:boolean;decisions:Decision[]}
export type DeliveryView={id:string;reports:Report[];index:number}
