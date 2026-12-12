export const RELAY_ORIGIN='https://relay-planner.netlify.app';
export function isRelayNavigation(value){
  try{const url=new URL(value);return url.origin===RELAY_ORIGIN&&!url.username&&!url.password;}catch{return false;}
}
export function externalHttpsOrigin(value){
  try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.origin:null;}catch{return null;}
}
