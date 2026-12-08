'use strict';
// G18 OFFLINE ONLY: Privileged-action precommit sequencing CONTRACT.
// All providers are injected synthetic stubs; no real DB, Auth, HTTP or writes.
// Passing this contract does NOT mean Supabase revocation is atomic with COMMIT.
const QA_REF='tbfhiqkivsoeuudlpkgi';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS=new Set(['publish','members','billing']);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 [Object.prototype,null].includes(Object.getPrototypeOf(x));
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&keys.every(k=>own(o,k));
const sec=n=>Number.isSafeInteger(n)&&n>0;
const TOKEN=['aal','audienceVerified','expiresAtSec','issuerVerified','sessionId','subject','verified'];
const SESSION=['active','checkedAtSec','expiresAtSec','primaryRead','revocationChecked','sessionId','subject'];
const FACTOR=['checkedAtSec','eventId','method','proofReference','sessionId','source','subject','verified','verifiedAtSec'];
const OWNER=['active','checkedAtSec','organizationId','role','siteId','source','subject'];
const COMMIT=['commitReported','ok'];
const denied=code=>Object.freeze({ok:false,code,simulationOnly:true,
 ownerAuthorized:false,realMfaSessionProof:false,
 realRevocationAtomic:false,productionAuthorized:false,
 formalV67Pass:0,decision:'NO_GO'});
const simulated=()=>Object.freeze({ok:true,
 code:'G18_SYNTHETIC_PRECOMMIT_SEQUENCE_OBSERVED_NO_GO',
 simulationOnly:true,ownerAuthorized:false,realMfaSessionProof:false,
 realRevocationAtomic:false,productionAuthorized:false,
 formalV67Pass:0,decision:'NO_GO'});
function createG18PrivilegedPrecommitQaContract({
 scope,projectRef,verifySignedJwt,readPrimarySession,
 readAuthoritativeMfaEvent,readOwnerBinding,
 runDisposableAtomicTransaction,nowSec=()=>Math.floor(Date.now()/1000)
}={}){
 if(scope!=='G18_OFFLINE_SYNTHETIC_ONLY'||projectRef!==QA_REF||
   [verifySignedJwt,readPrimarySession,readAuthoritativeMfaEvent,
    readOwnerBinding,runDisposableAtomicTransaction,nowSec]
    .some(x=>typeof x!=='function'))
  throw TypeError('G18_REQUIRES_OFFLINE_QA_TRUSTED_PROVIDER_FIXTURES');
 function clock(){try{let t=nowSec();return sec(t)?t:null;}catch{return null;}}
 async function safe(provider,payload){try{return await provider(Object.freeze(payload));}catch{return null;}}
 async function evaluate(input,token,at){
  const identity=token.subject,sessionId=token.sessionId;
  const context={subject:identity,sessionId};
  const session=await safe(readPrimarySession,context);
  if(!exact(session,SESSION)||session.subject!==identity||
     session.sessionId!==sessionId||session.active!==true||
     session.primaryRead!==true||session.revocationChecked!==true||
     !sec(session.checkedAtSec)||session.checkedAtSec>at||
     at-session.checkedAtSec>2||!sec(session.expiresAtSec)||
     session.expiresAtSec<=at)return false;
  const factor=await safe(readAuthoritativeMfaEvent,{
   ...context,proofReference:input.proofReference
  });
  if(!exact(factor,FACTOR)||factor.subject!==identity||
     factor.sessionId!==sessionId||
     factor.proofReference!==input.proofReference||
     !UUID.test(factor.eventId||'')||
     factor.source!=='AUTH_SERVER_VERIFIED_MFA'||
     factor.verified!==true||!['totp','phone'].includes(factor.method)||
     !sec(factor.checkedAtSec)||factor.checkedAtSec>at||
     at-factor.checkedAtSec>2||!sec(factor.verifiedAtSec)||
     factor.verifiedAtSec>at||at-factor.verifiedAtSec>300)return false;
  const owner=await safe(readOwnerBinding,{subject:identity,
   organizationId:input.organizationId,siteId:input.siteId,action:input.action
  });
  if(!exact(owner,OWNER)||owner.subject!==identity||
     owner.organizationId!==input.organizationId||
     owner.siteId!==input.siteId||owner.role!=='OWNER'||
     owner.source!=='PRIVATE_QA_OWNER_ROLE_STORE'||owner.active!==true||
     !sec(owner.checkedAtSec)||owner.checkedAtSec>at||
     at-owner.checkedAtSec>2)return false;
  return true;
 }
 async function dryRun(input){
  if(!exact(input,['accessToken','action','organizationId','proofReference','siteId'])||
   typeof input.accessToken!=='string'||input.accessToken.length<20||
   input.accessToken.length>8192||!ACTIONS.has(input.action)||
   !UUID.test(input.organizationId||'')||!UUID.test(input.siteId||'')||
   !UUID.test(input.proofReference||''))
   return denied('G18_INVALID_SYNTHETIC_INPUT');
  const token=await safe(verifySignedJwt,{accessToken:input.accessToken});
  const started=clock();
  if(started===null||!exact(token,TOKEN)||token.verified!==true||
    token.issuerVerified!==true||token.audienceVerified!==true||
    !UUID.test(token.subject||'')||!UUID.test(token.sessionId||'')||
    token.aal!=='aal2'||!sec(token.expiresAtSec)||
    token.expiresAtSec<=started)
    return denied('G18_JWT_NOT_TRUSTED');
  const initial=await evaluate(input,token,started);
  if(!initial)return denied('G18_PRECHECK_DENIED');
  let calls=0,allPrecommitPass=true;
  const precommitCheck=async()=>{
   calls++;
   // A real integration MUST coordinate this check with a revocation lock
   // shared by Auth and the business transaction. No such lock exists here.
   const at=clock();
   if(at===null||at>=token.expiresAtSec){allPrecommitPass=false;return false;}
   const ok=await evaluate(input,token,at);
   if(!ok)allPrecommitPass=false;
   return ok;
  };
  const result=await safe(runDisposableAtomicTransaction,{
   context:Object.freeze({
    action:input.action,organizationId:input.organizationId,
    siteId:input.siteId,proofReference:input.proofReference,
    subject:token.subject,sessionId:token.sessionId
   }),
   precommitCheck
  });
  if(calls!==1||allPrecommitPass!==true||!exact(result,COMMIT)||
     result.ok!==true||result.commitReported!==true)
   return denied('G18_DISPOSABLE_TRANSACTION_NOT_CONFIRMED');
  return simulated();
 }
 return Object.freeze({
  dryRun,readiness:Object.freeze({
   scope:'OFFLINE_INJECTED_FIXTURES_ONLY',qaProjectRef:QA_REF,
   trustedJwtConnected:false,authoritativeSessionConnected:false,
   realMfaReceiptConnected:false,privateOwnerStoreConnected:false,
   sharedRevocationCommitLockVerified:false,
   businessOperationReal:false,productionAuthorized:false,
   formalV67Pass:0,decision:'NO_GO'
  })
 });
}
module.exports={createG18PrivilegedPrecommitQaContract,QA_REF};
