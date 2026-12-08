'use strict';
// G29: OFFLINE simulated origin/custody/third watermark reconciliation.
// These JSON inputs are assertions, NOT authenticated CDC/COMMIT evidence.
// Matching manifests do not prove completeness of their common source.
const QA='tbfhiqkivsoeuudlpkgi';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX=/^[a-f0-9]{64}$/;
const POS=/^[1-9][0-9]{0,14}$/;
const EVENT=['index','transactionId','commitPosition','eventDigest','claimedCommitted'];
const SOURCE=['role','projectRef','streamId','adminDomain','events'];
const CUSTODY=['role','projectRef','streamId','adminDomain','events'];
const WATERMARK=['role','projectRef','streamId','adminDomain','lastCommittedIndex','lastCommitPosition','lastEventDigest'];
const INPUT=['scope','projectRef','streamId','source','custody','watermark'];
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&
 (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null)&&
 Object.keys(v).length===keys.length&&keys.every(k=>own(v,k));
const n=x=>Number.isSafeInteger(x)&&x>=0;
const named=x=>typeof x==='string'&&/^[a-z][a-z0-9-]{3,63}$/.test(x);
const flags=Object.freeze({
 simulatedOnly:true,independentOriginVerified:false,
 originCommitVerified:false,authenticatedWatermarkVerified:false,
 genuineExternalCustody:false,globalEventCompletenessVerified:false,
 immutableWORMVerified:false,v98RealPass:false,v67FormalPass:0,
 obs04Closed:false,qaMigrationAuthorized:false,productionAuthorized:false,
 decision:'NO_GO'
});
const result=(ok,code,missingCount=0)=>Object.freeze({ok,code,missingCount,...flags});
function validateEvents(events){
 if(!Array.isArray(events)||events.length>500)return false;
 let prev=0n,priorTx=null,priorPosition=null;
 for(let i=0;i<events.length;i++){
  const e=events[i];
  if(!exact(e,EVENT)||e.index!==i+1||!UUID.test(e.transactionId||'')||
   !POS.test(e.commitPosition||'')||!HEX.test(e.eventDigest||'')||
   e.claimedCommitted!==true)return false;
  const current=BigInt(e.commitPosition);
  if(current<prev|| (i>0 && current===prev && e.transactionId!==priorTx)||
    (i>0 && current>prev && e.transactionId===priorTx))return false;
  prev=current;priorTx=e.transactionId;priorPosition=e.commitPosition;
 }
 return true;
}
function evaluateG29SyntheticReconciliation(input){
 if(!exact(input,INPUT)||input.scope!=='G29_OFFLINE_RECONCILIATION_ONLY'||
  input.projectRef!==QA||!UUID.test(input.streamId||'')||
  !exact(input.source,SOURCE)||!exact(input.custody,CUSTODY)||
  !exact(input.watermark,WATERMARK))
  return result(false,'G29_INVALID_ENVELOPE');
 const {source,custody,watermark,streamId}=input;
 const domains=[source.adminDomain,custody.adminDomain,watermark.adminDomain];
 if(source.projectRef!==QA||custody.projectRef!==QA||
  watermark.projectRef!==QA||
  source.streamId!==streamId||custody.streamId!==streamId||
  watermark.streamId!==streamId||
  source.role!=='ASSERTED_COMMITTED_SOURCE'||
  custody.role!=='ASSERTED_CUSTODY_RECEIPTS'||
  watermark.role!=='ASSERTED_INDEPENDENT_WATERMARK'||
  !domains.every(named)||new Set(domains).size!==3)
  return result(false,'G29_SIMULATED_TRUST_DOMAIN_CONFLICT');
 if(!validateEvents(source.events)||!validateEvents(custody.events))
  return result(false,'G29_EVENT_SEQUENCE_INVALID');
 if(!n(watermark.lastCommittedIndex)||watermark.lastCommittedIndex>500||
  !(watermark.lastCommittedIndex===0&&watermark.lastCommitPosition===null&&
     watermark.lastEventDigest===null||
     watermark.lastCommittedIndex>0&&
     POS.test(watermark.lastCommitPosition||'')&&
     HEX.test(watermark.lastEventDigest||'')))
  return result(false,'G29_WATERMARK_INVALID');
 const sourceLen=source.events.length,custodyLen=custody.events.length;
 if(watermark.lastCommittedIndex>sourceLen)
  return result(false,'G29_SOURCE_BEHIND_ASSERTED_WATERMARK',
    watermark.lastCommittedIndex-sourceLen);
 if(watermark.lastCommittedIndex<sourceLen)
  return result(false,'G29_SOURCE_AHEAD_OF_ASSERTED_WATERMARK',
    sourceLen-watermark.lastCommittedIndex);
 if(sourceLen){
  const last=source.events.at(-1);
  if(last.commitPosition!==watermark.lastCommitPosition||
    last.eventDigest!==watermark.lastEventDigest)
   return result(false,'G29_WATERMARK_LAST_EVENT_CONFLICT');
 }
 const min=Math.min(sourceLen,custodyLen);
 for(let i=0;i<min;i++){
  const a=source.events[i],b=custody.events[i];
  if(a.transactionId!==b.transactionId||
   a.commitPosition!==b.commitPosition||
   a.eventDigest!==b.eventDigest||
   a.claimedCommitted!==b.claimedCommitted)
   return result(false,'G29_EVENT_OR_TRANSACTION_FORK');
 }
 if(custodyLen>sourceLen)
  return result(false,'G29_CUSTODY_AHEAD_OF_SOURCE',
   custodyLen-sourceLen);
 if(custodyLen<sourceLen)
  return result(false,'G29_CUSTODY_BEHIND_ASSERTED_SOURCE',
   sourceLen-custodyLen);
 return result(true,'G29_SIMULATED_MANIFESTS_MATCH_NOT_AUTHORIZED');
}
module.exports={evaluateG29SyntheticReconciliation,validateEvents,QA};
