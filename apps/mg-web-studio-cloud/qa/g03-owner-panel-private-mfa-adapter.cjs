'use strict';
// G03 OWNER PANEL CONTRACT -- QA synthetic PG17 ONLY.
// Not a HTTP endpoint and not connected to Supabase or real owners.
// Requires caller-provided V98 trusted MFA assurance + server-held token.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNALS=new Set(['A1','A2']);
const STATUSES=new Set(['TODOS','PENDIENTE_QA','EN_REVISION_QA','RESUELTO_QA']);
const REASONS=new Set(['MITIGATED','FALSE_POSITIVE','CAPACITY_REVIEW','MANUAL_HANDOFF']);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 [Object.prototype,null].includes(Object.getPrototypeOf(x))&&
 Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const safeWindow=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000;
const denied=code=>Object.freeze({ok:false,code,realAlertSent:false,productionAuthorized:false});
const publicResult=(code,additional={})=>Object.freeze({ok:true,code,
 mode:'QA_ONLY_AUTH_PROVIDER_INJECTED',realAlertSent:false,
 productionAuthorized:false,...additional});
function createG03OwnerPanelQa({pool,assurance,getServerAccessToken,ownerSubject,
 nowSec=()=>Math.floor(Date.now()/1000)}={}){
 if(!pool||typeof pool.query!=='function'||typeof pool.connect!=='function'||
  !assurance||typeof assurance.readTrustedAssurance!=='function'||
  typeof getServerAccessToken!=='function'||
  typeof ownerSubject!=='string'||!UUID.test(ownerSubject)||
  ownerSubject!==ownerSubject.toLowerCase()||
  typeof nowSec!=='function')
  throw new TypeError('G03: explicit trusted owner MFA and disposable DB required');
 const proofKeys=['aal','active','checkedAtSec','expiresAtSec','factorConfirmedAtSec',
  'factorVerified','revocationChecked','sessionId','subject','tokenSessionIdVerified'];
 async function authorize(){
  let token,proof,now;
  try{
   token=await getServerAccessToken();
   if(typeof token!=='string'||token.length<20||token.length>8192)return null;
   proof=await assurance.readTrustedAssurance({subject:ownerSubject,accessToken:token});
   now=nowSec();
  }catch{return null;}
  if(!Number.isSafeInteger(now)||now<=0||
   !exact(proof,proofKeys)||proof.subject!==ownerSubject||
   !UUID.test(proof.sessionId)||proof.aal!=='aal2'||proof.active!==true||
   proof.factorVerified!==true||proof.revocationChecked!==true||
   proof.tokenSessionIdVerified!==true||
   !Number.isSafeInteger(proof.expiresAtSec)||proof.expiresAtSec<=now||
   !Number.isSafeInteger(proof.checkedAtSec)||proof.checkedAtSec>now||
   now-proof.checkedAtSec>2)return null;
  return Object.freeze({sessionId:proof.sessionId,checkedAtSec:proof.checkedAtSec});
 }
 async function list(input){
  if(!exact(input,['signal','status'])||
   !['TODOS','A1','A2'].includes(input.signal)||
   !STATUSES.has(input.status))return denied('INVALID_FILTER');
  if(!await authorize())return denied('OWNER_MFA_REQUIRED');
  try{
   const q=await pool.query(
    `SELECT w.window_index,w.signal,w.status,w.version,w.resolution_code,
      i.severity,o.channel,o.state AS channel_state
     FROM mg_g03_qa.owner_workflow w
     JOIN mg_g03_qa.incident i USING(window_index,signal)
     JOIN mg_g03_qa.outbox o USING(window_index,signal)
     WHERE ($1='TODOS' OR w.signal=$1) AND ($2='TODOS' OR w.status=$2)
     ORDER BY w.window_index,w.signal,o.channel LIMIT 100`,
    [input.signal,input.status]);
   const records=new Map();
   for(const row of q.rows){
    if(!safeWindow(row.window_index)||!SIGNALS.has(row.signal)||
      !STATUSES.has(row.status)||
      !Number.isSafeInteger(row.version)||row.version<1||
      !['HIGH','MEDIUM'].includes(row.severity)||
      !['WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL'].includes(row.channel)||
      !['QUEUED_SIMULATED','LEASED_SIMULATED','ACCEPTED_SIMULATED','TERMINAL_SIMULATED'].includes(row.channel_state))
      return denied('UNSAFE_DB_RECORD');
    const id=row.window_index+':'+row.signal;
    if(!records.has(id))records.set(id,{
     id:'G03-QA-'+String(row.window_index).padStart(4,'0')+'-'+row.signal,
     windowIndex:row.window_index,signal:row.signal,severity:row.severity,
     status:row.status,version:row.version,
     resolutionCode:row.resolution_code,ownerRole:'OWNER_MFA_GATE_QA_ONLY',
     backup:'NO_BACKUP_ASSIGNED',channels:[]
    });
    records.get(id).channels.push(Object.freeze({
     channel:row.channel,state:row.channel_state,realDeliveryConfirmed:false
    }));
   }
   return publicResult('OWNER_PANEL_READ_QA',{incidents:Object.freeze(
    [...records.values()].map(row=>Object.freeze({...row,channels:Object.freeze(row.channels)}))
   )});
  }catch{return denied('READ_FAILED_CLOSED')}
 }
 async function change(input){
  if(!exact(input,['windowIndex','signal','version','action','resolutionCode'])||
   !safeWindow(input.windowIndex)||!SIGNALS.has(input.signal)||
   !Number.isSafeInteger(input.version)||input.version<1||
   !['REVISAR','RESOLVER','REABRIR'].includes(input.action)||
   (input.action==='RESOLVER'?!REASONS.has(input.resolutionCode):input.resolutionCode!==null))
   return denied('INVALID_CHANGE');
  const before=await authorize();
  if(!before)return denied('OWNER_MFA_REQUIRED');
  let client,started=false,commitAttempted=false,discard=false;
  try{
   client=await pool.connect();
   const startedResult=await client.query('BEGIN');started=true;
   if(startedResult?.command!=='BEGIN')throw Error('BEGIN_FAILED');
   const target=input.action==='REVISAR'?'EN_REVISION_QA':
    input.action==='RESOLVER'?'RESUELTO_QA':'PENDIENTE_QA';
   const expected=input.action==='REVISAR'?'PENDIENTE_QA':
    input.action==='RESOLVER'?'EN_REVISION_QA':'RESUELTO_QA';
   const updated=await client.query(
    `UPDATE mg_g03_qa.owner_workflow
     SET status=$4,version=version+1,resolution_code=$5,updated_at=clock_timestamp()
     WHERE window_index=$1 AND signal=$2 AND version=$3 AND status=$6
     RETURNING window_index,signal,status,version,resolution_code`,
    [input.windowIndex,input.signal,input.version,target,input.resolutionCode,expected]);
   if(updated?.rowCount!==1)return denied('VERSION_OR_TRANSITION_CONFLICT');
   const row=updated.rows[0];
   const audit=await client.query(
    `INSERT INTO mg_g03_qa.owner_audit
      (window_index,signal,action,version_after,result_state,resolution_code)
      VALUES($1,$2,$3,$4,$5,$6)`,
    [row.window_index,row.signal,input.action,row.version,row.status,row.resolution_code]);
   if(audit?.rowCount!==1)return denied('AUDIT_FAILED');
   // Check current trusted MFA again before committing. Still not
   // atomic with remote session revocation; do not claim otherwise.
   const after=await authorize();
   if(!after||after.sessionId!==before.sessionId)return denied('OWNER_RECHECK_FAILED');
   commitAttempted=true;discard=true;
   const committed=await client.query('COMMIT');
   if(committed?.command!=='COMMIT')return denied('COMMIT_UNCERTAIN');
   started=false;discard=false;
   return publicResult('OWNER_QA_CHANGE_COMMITTED',{
    incident:Object.freeze({
     windowIndex:row.window_index,signal:row.signal,status:row.status,
     version:row.version,resolutionCode:row.resolution_code
    }),authenticatedHumanReceipt:false
   });
  }catch{return denied('TRANSACTION_FAILED_CLOSED')}
  finally{
   if(client){
    if(started&&!commitAttempted){
     try{const r=await client.query('ROLLBACK');if(r?.command!=='ROLLBACK')discard=true;}
     catch{discard=true;}
    }
    try{client.release(discard?new Error('G03_UNCERTAIN_SESSION'):undefined)}catch{}
   }
  }
 }
 return Object.freeze({
  list,change,
  readiness:Object.freeze({
   privateQaOnly:true,serverSuppliedOwnerSubject:true,
   freshAal2MfaRequired:true,reauthorizeBeforeCommit:true,
   realOwnerSupabaseConnected:false,publicEndpointWired:false,
   productionAuthorized:false,formalV67Pass:0,decision:'NO_GO'
  })
 });
}
module.exports={createG03OwnerPanelQa};
