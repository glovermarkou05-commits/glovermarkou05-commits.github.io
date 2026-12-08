'use strict';
// G22 is a cryptographic VERIFIER for offline, synthetic QA batches.
// It does NOT prove that the witness saw authoritative database changes,
// that events are complete, that a receipt is unique, or that Supabase is safe.
const {createHash,createPublicKey,verify}=require('node:crypto');
const QA='tbfhiqkivsoeuudlpkgi';
const SCHEMA='mg_qa_owner_permissions';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX=/^[0-9a-f]{64}$/;
const B64=/^[A-Za-z0-9_-]{86}$/; // 64-byte Ed25519 signature in base64url
const EVENT_KEYS=['ordinal','changeId','subject','organizationId','siteId',
 'actor','operation','previousActive','currentActive','previousRevoked',
 'currentRevoked','observedAtSec'];
const CHECKPOINT_KEYS=['version','projectRef','schema','batchId','witnessId',
 'eventCount','firstChangeId','lastChangeId','rootHash','issuedAtSec'];
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null)&&
 Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
const positive=x=>Number.isSafeInteger(x)&&x>0;
const digest=x=>createHash('sha256').update(x).digest('hex');
const deny=code=>Object.freeze({ok:false,code,
 cryptographicWitnessSignatureVerified:false,
 independentSourceConnected:false,independentIngestionVerified:false,
 continuityOrCompletenessVerified:false,revocationAtomic:false,
 ownerPrivilegesAuthorized:false,v98RealPass:false,formalV67Pass:0,
 productionAuthorized:false,decision:'NO_GO'});
const verified=()=>Object.freeze({ok:true,
 code:'G22_OFFLINE_CHECKPOINT_SIGNATURE_VERIFIED_NOT_AUTHORIZED',
 cryptographicWitnessSignatureVerified:true,
 independentSourceConnected:false,independentIngestionVerified:false,
 continuityOrCompletenessVerified:false,revocationAtomic:false,
 ownerPrivilegesAuthorized:false,v98RealPass:false,formalV67Pass:0,
 productionAuthorized:false,decision:'NO_GO'});
function validateEvent(e,ordinal,priorChange,issuedAt){
 if(!exact(e,EVENT_KEYS)||e.ordinal!==ordinal||
    !positive(e.changeId)||e.changeId<=priorChange||
    !UUID.test(e.subject||'')||!UUID.test(e.organizationId||'')||
    !UUID.test(e.siteId||'')||e.actor!=='mg_qa_owner_maintainer'||
    !['INSERT','UPDATE'].includes(e.operation)||
    !(e.previousActive===true||e.previousActive===false||e.previousActive===null)||
    typeof e.currentActive!=='boolean'||
    !(e.previousRevoked===null||positive(e.previousRevoked))||
    !(e.currentRevoked===null||positive(e.currentRevoked))||
    !positive(e.observedAtSec)||e.observedAtSec>issuedAt)return false;
 if(e.operation==='INSERT'&&
    (e.previousActive!==null||e.previousRevoked!==null))return false;
 if(e.operation==='UPDATE'&&e.previousActive===null)return false;
 if(e.currentRevoked!==null&&e.currentActive===true)return false;
 return true;
}
function eventCanonical(e){
 return JSON.stringify(Object.fromEntries(EVENT_KEYS.map(k=>[k,e[k]])));
}
function chainRoot(events){
 let hash='0'.repeat(64);
 for(const e of events)hash=digest('MG-G22-OWNER-EVENT-V1\n'+hash+'\n'+eventCanonical(e));
 return hash;
}
function checkpointBytes(c){
 return Buffer.from('MG-G22-OWNER-WITNESS-CHECKPOINT-V1\n'+
  JSON.stringify(Object.fromEntries(CHECKPOINT_KEYS.map(k=>[k,c[k]]))),'utf8');
}
function verifyG22IndependentAudit({events,checkpoint,signatureBase64url,
 publicKeyPem,expectedWitnessId,expectedBatchId,expectedKeyFingerprint,
 nowSec}={}){
 try{
  if(!Array.isArray(events)||events.length<1||events.length>500||
     !exact(checkpoint,CHECKPOINT_KEYS)||checkpoint.version!==1||
     checkpoint.projectRef!==QA||checkpoint.schema!==SCHEMA||
     !UUID.test(checkpoint.batchId||'')||
     checkpoint.batchId!==expectedBatchId||
     typeof expectedWitnessId!=='string'||expectedWitnessId.length<4||
     expectedWitnessId.length>128||
     checkpoint.witnessId!==expectedWitnessId||
     !positive(checkpoint.eventCount)||checkpoint.eventCount!==events.length||
     !positive(checkpoint.firstChangeId)||!positive(checkpoint.lastChangeId)||
     !HEX.test(checkpoint.rootHash||'')||
     !positive(checkpoint.issuedAtSec)||!positive(nowSec)||
     checkpoint.issuedAtSec>nowSec+30||
     nowSec-checkpoint.issuedAtSec>300)
   return deny('G22_CHECKPOINT_ENVELOPE_REJECTED');
  let previous=0;
  for(let i=0;i<events.length;i++){
   if(!validateEvent(events[i],i+1,previous,checkpoint.issuedAtSec))
    return deny('G22_EVENT_SEQUENCE_REJECTED');
   previous=events[i].changeId;
  }
  if(checkpoint.firstChangeId!==events[0].changeId||
     checkpoint.lastChangeId!==previous||
     checkpoint.rootHash!==chainRoot(events))
    return deny('G22_CHAIN_MISMATCH');
  if(typeof signatureBase64url!=='string'||!B64.test(signatureBase64url)||
     typeof publicKeyPem!=='string'||publicKeyPem.length>4096||
     typeof expectedKeyFingerprint!=='string'||!HEX.test(expectedKeyFingerprint))
    return deny('G22_WITNESS_KEY_OR_SIGNATURE_REJECTED');
  const key=createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519'||
     digest(key.export({type:'spki',format:'der'}))!==expectedKeyFingerprint)
    return deny('G22_WITNESS_KEY_OR_SIGNATURE_REJECTED');
  const sig=Buffer.from(signatureBase64url,'base64url');
  if(sig.length!==64||sig.toString('base64url')!==signatureBase64url||
     !verify(null,checkpointBytes(checkpoint),key,sig))
    return deny('G22_WITNESS_SIGNATURE_INVALID');
  return verified();
 }catch{return deny('G22_INVALID_OR_UNAVAILABLE_EVIDENCE');}
}
module.exports={verifyG22IndependentAudit,chainRoot,checkpointBytes,
 QA,SCHEMA};
