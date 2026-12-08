'use strict';
// G25 INJECTED-STORE LABORATORY ONLY. This module has no database, network,
// filesystem, signing key or external witness. No real persistence / WORM.
// A caller-provided "sourceCommitAsserted" flag is NOT trusted CDC evidence.
const {createHash}=require('node:crypto');
const {verifyG24FullDeltaWitness,QA}=require('./g24-owner-full-delta-witness.cjs');
const HEX=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ZERO='0'.repeat(64);
const MAX=500; // bounded fixture, no unsafe pruning/compaction
const keys=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 (Object.getPrototypeOf(x)===Object.prototype||
  Object.getPrototypeOf(x)===null)&&
 Object.keys(x).length===k.length&&k.every(y=>Object.prototype.hasOwnProperty.call(x,y));
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const pos=x=>uint(x)&&x>0;
const sha=x=>createHash('sha256').update(x).digest('hex');
const DENIED={
 simulatedOnly:true,productionAuthorized:false,formalV67Pass:0,
 realWitnessConnected:false,realCDCConnected:false,
 committedSourceEventProven:false,sourceCompletenessVerified:false,
 durableExternalStorageVerified:false,immutableWORMVerified:false,
 externalAntiRollbackAnchorVerified:false,realV98Pass:false,
 atomicRevocationVerified:false,decision:'NO_GO'
};
const result=(ok,code)=>Object.freeze({ok,code,...DENIED});
const STATE=['revision','lastDeliverySeq','lastChangeId','checkpointDigest','records'];
const REC=['deliverySeq','sourceCommitRef','batchId','checkpointDigest',
 'receiptHash','lastChangeId'];
const INPUT=['deliverySeq','sourceCommitRef','sourceCommitAsserted',
 'batchId','receipt'];
const RECEIPT=['events','checkpoint','signatureBase64url'];
function initialG25SyntheticState(){
 return{revision:0,lastDeliverySeq:0,lastChangeId:0,
  checkpointDigest:ZERO,records:[]};
}
function validState(s){
 if(!keys(s,STATE)||!uint(s.revision)||
    !uint(s.lastDeliverySeq)||s.revision!==s.lastDeliverySeq||
    !uint(s.lastChangeId)||!HEX.test(s.checkpointDigest||'')||
    !Array.isArray(s.records)||s.records.length!==s.lastDeliverySeq||
    s.records.length>MAX)return false;
 if(s.records.length===0)return s.lastChangeId===0&&s.checkpointDigest===ZERO;
 let prior=0;
 for(let i=0;i<s.records.length;i++){
  const r=s.records[i];
  if(!keys(r,REC)||r.deliverySeq!==i+1||
     !UUID.test(r.sourceCommitRef||'')||
     !UUID.test(r.batchId||'')||
     !HEX.test(r.checkpointDigest||'')||
     !HEX.test(r.receiptHash||'')||
     !pos(r.lastChangeId)||r.lastChangeId<=prior)return false;
  prior=r.lastChangeId;
 }
 const end=s.records.at(-1);
 return s.lastChangeId===prior&&s.checkpointDigest===end.checkpointDigest;
}
function createG25SyntheticCustody({
 scope,projectRef,streamId,witnessId,
 witnessPublicKeyPem,witnessKeyFingerprint,
 store,nowSec=()=>Math.floor(Date.now()/1000)
}={}){
 if(scope!=='G25_SYNTHETIC_CUSTODY_QA_ONLY'||projectRef!==QA||
    !UUID.test(streamId||'')||
    typeof witnessId!=='string'||witnessId.length<4||
    witnessId.length>128||
    typeof witnessPublicKeyPem!=='string'||
    witnessPublicKeyPem.length>4096||
    !HEX.test(witnessKeyFingerprint||'')||
    !store||typeof store.load!=='function'||
    typeof store.compareAndSwap!=='function'||typeof nowSec!=='function')
  throw TypeError('G25_OFFLINE_INJECTED_STORE_REQUIRED');
 async function readState(){
  try{const s=await store.load();return validState(s)?s:null;}
  catch{return null;}
 }
 async function ingest(message){
  if(!keys(message,INPUT)||!pos(message.deliverySeq)||
     !UUID.test(message.sourceCommitRef||'')||
     message.sourceCommitAsserted!==true||
     !UUID.test(message.batchId||'')||
     !keys(message.receipt,RECEIPT)||
     !Array.isArray(message.receipt.events)||
     !keys(message.receipt.checkpoint,
      ['version','projectRef','schema','streamId','batchId','witnessId',
       'previousCheckpointDigest','eventCount','firstChangeId',
       'lastChangeId','rootHash','issuedAtSec'])||
     typeof message.receipt.signatureBase64url!=='string')
   return result(false,'G25_INVALID_INJECTED_DELIVERY');
  const s=await readState();
  if(!s)return result(false,'G25_STORE_STATE_UNAVAILABLE_OR_UNTRUSTED');
  const receiptHash=sha(JSON.stringify(message.receipt));
  if(message.deliverySeq<=s.lastDeliverySeq){
   const old=s.records[message.deliverySeq-1];
   if(old&&old.receiptHash===receiptHash&&
      old.batchId===message.batchId&&
      old.sourceCommitRef===message.sourceCommitRef)
    return result(true,'G25_DUPLICATE_DELIVERY_IDEMPOTENT_NO_WRITE');
   return result(false,'G25_REPLAY_OR_CONFLICTING_DELIVERY_DENIED');
  }
  if(message.deliverySeq!==s.lastDeliverySeq+1)
   return result(false,'G25_GAP_IN_ASSERTED_DELIVERY_SEQUENCE');
  if(s.records.length>=MAX)
   return result(false,'G25_SYNTHETIC_LEDGER_CAPACITY_REACHED');
  const receipt=message.receipt;
  if(receipt.checkpoint.batchId!==message.batchId)
   return result(false,'G25_ENVELOPE_BATCH_MISMATCH');
  const at=nowSec();
  if(!pos(at))return result(false,'G25_CLOCK_NOT_TRUSTED');
  const verified=verifyG24FullDeltaWitness({
   events:receipt.events,
   checkpoint:receipt.checkpoint,
   signatureBase64url:receipt.signatureBase64url,
   publicKeyPem:witnessPublicKeyPem,
   expectedKeyFingerprint:witnessKeyFingerprint,
   expectedWitnessId:witnessId,
   expectedStreamId:streamId,
   expectedBatchId:message.batchId,
   expectedPreviousCheckpointDigest:s.checkpointDigest,
   expectedPreviousLastChangeId:s.lastChangeId,
   nowSec:at
  });
  if(verified?.ok!==true||
     verified.code!=='G24_OFFLINE_FULL_DELTA_RECEIPT_VERIFIED_NOT_AUTHORIZED'||
     !HEX.test(verified.checkpointDigest||''))
   return result(false,'G25_V2_SIGNATURE_OR_ANCHOR_INVALID');
  const record={
   deliverySeq:message.deliverySeq,
   sourceCommitRef:message.sourceCommitRef,
   batchId:message.batchId,
   checkpointDigest:verified.checkpointDigest,
   receiptHash,
   lastChangeId:receipt.checkpoint.lastChangeId
  };
  const next={
   revision:s.revision+1,lastDeliverySeq:message.deliverySeq,
   lastChangeId:record.lastChangeId,
   checkpointDigest:verified.checkpointDigest,
   records:[...s.records,record]
  };
  try{
   const committed=await store.compareAndSwap(s.revision,next);
   if(committed!==true)
    return result(false,'G25_CONCURRENT_CUSTODY_VERSION_CONFLICT');
  }catch{
   // Commit result unknown after an exception: caller must READ state and
   // retry same delivery. If present identically, duplicate ACK is safe.
   return result(false,'G25_CUSTODY_COMMIT_OUTCOME_UNKNOWN');
  }
  return result(true,'G25_SYNTHETIC_CUSTODY_ADVANCED_NO_GO');
 }
 async function reconcileSyntheticWatermark(input){
  if(!keys(input,['lastDeliverySeq','lastChangeId'])||
     !uint(input.lastDeliverySeq)||!uint(input.lastChangeId))
   return result(false,'G25_BAD_SYNTHETIC_SOURCE_WATERMARK');
  const s=await readState();
  if(!s)return result(false,'G25_STORE_STATE_UNAVAILABLE_OR_UNTRUSTED');
  if(input.lastDeliverySeq>s.lastDeliverySeq||
     input.lastChangeId>s.lastChangeId)
   return result(false,'G25_SYNTHETIC_FEED_BEHIND_SOURCE_WATERMARK');
  if(input.lastDeliverySeq<s.lastDeliverySeq||
     input.lastChangeId<s.lastChangeId)
   return result(false,'G25_SYNTHETIC_SOURCE_WATERMARK_REGRESSED');
  return result(true,'G25_SYNTHETIC_WATERMARK_MATCH_NOT_COMPLETENESS');
 }
 return Object.freeze({
  ingest,reconcileSyntheticWatermark,
  readiness:Object.freeze({
   scope:'G25_SYNTHETIC_CUSTODY_QA_ONLY',qaProjectRef:QA,
   trustedCDCCommittedFeedConnected:false,
   realWitnessSignerConnected:false,
   durableOffsiteCASConnected:false,
   WORMRetentionVerified:false,
   independentWatermarkAuthorityConnected:false,
   realAuthSessionOrOwnerAuthorization:false,
   productionAuthorized:false,decision:'NO_GO'
  })
 });
}
module.exports={createG25SyntheticCustody,initialG25SyntheticState,
 validState,QA,ZERO};
