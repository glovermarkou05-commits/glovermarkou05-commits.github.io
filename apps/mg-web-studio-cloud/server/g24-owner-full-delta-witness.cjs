'use strict';
// G24 — offline Ed25519 v2 witness receipt verifier. No signing key, DB,
// HTTP, Supabase Auth, trusted source or production authorization here.
// Signed G23 actions and microsecond validity delta fields are mandatory.
const {createHash,createPublicKey,verify}=require('node:crypto');
const QA='tbfhiqkivsoeuudlpkgi';
const SCHEMA='mg_qa_owner_permissions';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const B64=/^[A-Za-z0-9_-]{86}$/;
const ACTIONS=new Set(['billing','members','publish']);
const E=['ordinal','changeId','subject','organizationId','siteId',
 'actor','operation','previousSubject','previousOrganizationId',
 'previousSiteId','previousActive','currentActive','previousActions',
 'currentActions','previousNotBeforeUs','currentNotBeforeUs',
 'previousNotAfterUs','currentNotAfterUs',
 'previousRevokedUs','currentRevokedUs','observedAtUs'];
const C=['version','projectRef','schema','streamId','batchId','witnessId',
 'previousCheckpointDigest','eventCount','firstChangeId','lastChangeId',
 'rootHash','issuedAtSec'];
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)&&
 Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
const n=x=>Number.isSafeInteger(x)&&x>0;
const us=x=>x===null||n(x);
const sha=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>Object.freeze({
 ok:false,code,cryptographicReceiptVerified:false,
 expectedCheckpointLinked:false,
 independentWitnessConnected:false,sourceIngestionVerified:false,
 sourceEventCompletenessVerified:false,
 externallyPersistedReplayProtectionVerified:false,
 privilegeAuthorizationVerified:false,realV98Pass:false,
 atomicRevocationVerified:false,formalV67Pass:0,productionAuthorized:false,
 decision:'NO_GO'
});
const good=checkpointDigest=>Object.freeze({
 ok:true,code:'G24_OFFLINE_FULL_DELTA_RECEIPT_VERIFIED_NOT_AUTHORIZED',
 checkpointDigest,cryptographicReceiptVerified:true,
 expectedCheckpointLinked:true,
 independentWitnessConnected:false,sourceIngestionVerified:false,
 sourceEventCompletenessVerified:false,
 externallyPersistedReplayProtectionVerified:false,
 privilegeAuthorizationVerified:false,realV98Pass:false,
 atomicRevocationVerified:false,formalV67Pass:0,productionAuthorized:false,
 decision:'NO_GO'
});
function actions(a){
 return Array.isArray(a)&&a.length>=1&&a.length<=3&&
  a.every((v,i)=>typeof v==='string'&&ACTIONS.has(v)&&
   (i===0||a[i-1]<v));
}
function validEvent(e,ordinal,prior,issuedAtSec){
 if(!exact(e,E)||e.ordinal!==ordinal||!n(e.changeId)||
  e.changeId<=prior||!UUID.test(e.subject||'')||
  !UUID.test(e.organizationId||'')||!UUID.test(e.siteId||'')||
  e.actor!=='mg_qa_owner_maintainer'||
  !['INSERT','UPDATE'].includes(e.operation)||
  !(e.previousActive===null||typeof e.previousActive==='boolean')||
  typeof e.currentActive!=='boolean'||!actions(e.currentActions)||
  !n(e.currentNotBeforeUs)||!us(e.currentNotAfterUs)||
  !us(e.currentRevokedUs)||!us(e.previousRevokedUs)||
  !n(e.observedAtUs)||
  Math.floor(e.observedAtUs/1000000)>issuedAtSec||
  (e.currentNotAfterUs!==null&&e.currentNotAfterUs<=e.currentNotBeforeUs)||
  (e.currentRevokedUs!==null&&e.currentActive))return false;
 if(e.operation==='INSERT'){
  return e.previousSubject===null&&e.previousOrganizationId===null&&
   e.previousSiteId===null&&e.previousActive===null&&
   e.previousActions===null&&e.previousNotBeforeUs===null&&
   e.previousNotAfterUs===null&&e.previousRevokedUs===null&&
   e.currentRevokedUs===null;
 }
 if(e.previousSubject!==e.subject||
   e.previousOrganizationId!==e.organizationId||
   e.previousSiteId!==e.siteId||
   typeof e.previousActive!=='boolean'||!actions(e.previousActions)||
   !n(e.previousNotBeforeUs)||!us(e.previousNotAfterUs)||
   (e.previousNotAfterUs!==null&&
    e.previousNotAfterUs<=e.previousNotBeforeUs))return false;
 if(e.previousRevokedUs!==null&&(
   e.currentRevokedUs!==e.previousRevokedUs||
   e.currentActive!==e.previousActive||
   JSON.stringify(e.currentActions)!==JSON.stringify(e.previousActions)||
   e.currentNotBeforeUs!==e.previousNotBeforeUs||
   e.currentNotAfterUs!==e.previousNotAfterUs))return false;
 return true;
}
function canonicalEvent(e){
 return JSON.stringify(Object.fromEntries(E.map(k=>[k,e[k]])));
}
function chainRoot(events){
 if(!Array.isArray(events))throw TypeError('G24_ARRAY_REQUIRED');
 let hash='0'.repeat(64);
 for(const event of events)
  hash=sha('MG-G24-OWNER-EVENT-V2\n'+hash+'\n'+canonicalEvent(event));
 return hash;
}
function checkpointBytes(c){
 return Buffer.from('MG-G24-OWNER-WITNESS-CHECKPOINT-V2\n'+
  JSON.stringify(Object.fromEntries(C.map(k=>[k,c[k]]))),'utf8');
}
function signedCheckpointDigest(c,sig){
 return sha(Buffer.concat([checkpointBytes(c),Buffer.from('\n'),
   Buffer.from(sig,'ascii')]));
}
function verifyG24FullDeltaWitness({events,checkpoint,signatureBase64url,
 publicKeyPem,expectedKeyFingerprint,expectedWitnessId,
 expectedStreamId,expectedBatchId,expectedPreviousCheckpointDigest,
 expectedPreviousLastChangeId,nowSec}={}){
 try{
  if(!Array.isArray(events)||events.length<1||events.length>500||
   !exact(checkpoint,C)||checkpoint.version!==2||
   checkpoint.projectRef!==QA||checkpoint.schema!==SCHEMA||
   !UUID.test(checkpoint.streamId||'')||
   checkpoint.streamId!==expectedStreamId||
   !UUID.test(checkpoint.batchId||'')||
   checkpoint.batchId!==expectedBatchId||
   typeof expectedWitnessId!=='string'||
   expectedWitnessId.length<4||expectedWitnessId.length>128||
   checkpoint.witnessId!==expectedWitnessId||
   !HEX.test(checkpoint.previousCheckpointDigest||'')||
   !HEX.test(expectedPreviousCheckpointDigest||'')||
   checkpoint.previousCheckpointDigest!==expectedPreviousCheckpointDigest||
   !Number.isSafeInteger(expectedPreviousLastChangeId)||
   expectedPreviousLastChangeId<0||
   checkpoint.eventCount!==events.length||
   !n(checkpoint.firstChangeId)||!n(checkpoint.lastChangeId)||
   checkpoint.firstChangeId<=expectedPreviousLastChangeId||
   !HEX.test(checkpoint.rootHash||'')||
   !n(checkpoint.issuedAtSec)||!n(nowSec)||
   checkpoint.issuedAtSec>nowSec+30||
   nowSec-checkpoint.issuedAtSec>300)
   return deny('G24_CHECKPOINT_ENVELOPE_REJECTED');
  let prior=expectedPreviousLastChangeId;
  for(let i=0;i<events.length;i++){
   if(!validEvent(events[i],i+1,prior,checkpoint.issuedAtSec))
    return deny('G24_FULL_DELTA_EVENT_REJECTED');
   prior=events[i].changeId;
  }
  if(checkpoint.firstChangeId!==events[0].changeId||
     checkpoint.lastChangeId!==prior||
     checkpoint.rootHash!==chainRoot(events))
   return deny('G24_HASH_CHAIN_MISMATCH');
  if(typeof signatureBase64url!=='string'||!B64.test(signatureBase64url)||
   typeof publicKeyPem!=='string'||publicKeyPem.length>4096||
   typeof expectedKeyFingerprint!=='string'||!HEX.test(expectedKeyFingerprint))
   return deny('G24_WITNESS_KEY_REJECTED');
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519'||
   sha(key.export({type:'spki',format:'der'}))!==expectedKeyFingerprint)
   return deny('G24_WITNESS_KEY_REJECTED');
  const sig=Buffer.from(signatureBase64url,'base64url');
  if(sig.length!==64||sig.toString('base64url')!==signatureBase64url||
   !verify(null,checkpointBytes(checkpoint),key,sig))
   return deny('G24_WITNESS_SIGNATURE_REJECTED');
  return good(signedCheckpointDigest(checkpoint,signatureBase64url));
 }catch{return deny('G24_UNVERIFIABLE_EVIDENCE');}
}
module.exports={verifyG24FullDeltaWitness,chainRoot,checkpointBytes,
 signedCheckpointDigest,QA,SCHEMA,E,C};
