'use strict';
// G27 READER ONLY. Ed25519 signature verification against a pinned public key
// from an injected simulated authority. NO trusted network/WORM/CDC here.
// An old signed receipt can be replayed when the provider is not independent.
const {createHash,createPublicKey,verify}=require('node:crypto');
const {QA,validState,ZERO}=require('./g25-synthetic-external-custody.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX=/^[0-9a-f]{64}$/;
const SIGNATURE=/^[A-Za-z0-9_-]{86}$/;
const KEYS=['version','projectRef','streamId','authorityId','revision',
 'lastDeliverySeq','lastChangeId','checkpointDigest','previousAnchorDigest',
 'issuedAtSec'];
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,k)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 (Object.getPrototypeOf(o)===Object.prototype||
 Object.getPrototypeOf(o)===null)&&Object.keys(o).length===k.length&&
 k.every(x=>has(o,x));
const safe=x=>Number.isSafeInteger(x)&&x>=0;
const sha=x=>createHash('sha256').update(x).digest('hex');
function anchorBytes(a){
 return Buffer.from('MG-G27-SIMULATED-EXTERNAL-ANCHOR-V1\n'+
 JSON.stringify(Object.fromEntries(KEYS.map(k=>[k,a[k]]))),'utf8');
}
function receiptDigest(receipt){
 return sha(Buffer.concat([anchorBytes(receipt.anchor),Buffer.from('\n'),
  Buffer.from(receipt.signatureBase64url,'ascii')]));
}
const hold=code=>Object.freeze({
 ok:false,code,simulatedOnly:true,cryptographicAnchorValid:false,
 genuineIndependentAuthority:false,realExternalKms:false,
 externalAntiRollbackAnchorVerified:false,
 offsiteImmutableWORM:false,sourceTransactionCompleteness:false,
 crossSystemAtomicityVerified:false,externallyGuaranteedHighestRevision:false,
 productionAuthorized:false,formalV67Pass:0,realV98Pass:false,
 decision:'NO_GO'
});
const matched=()=>Object.freeze({
 ok:true,code:'G27_SIMULATED_ANCHOR_MATCH_NO_GO',
 simulatedOnly:true,cryptographicAnchorValid:true,
 genuineIndependentAuthority:false,realExternalKms:false,
 externalAntiRollbackAnchorVerified:false,
 offsiteImmutableWORM:false,sourceTransactionCompleteness:false,
 crossSystemAtomicityVerified:false,externallyGuaranteedHighestRevision:false,
 productionAuthorized:false,formalV67Pass:0,realV98Pass:false,
 decision:'NO_GO'
});
function createG27SeparateAnchorVerifier({
 scope,projectRef,streamId,authorityId,pinnedPublicKeyPem,
 pinnedPublicKeyFingerprint,fetchLatestReceipt,nowSec
}={}){
 if(scope!=='G27_SIMULATED_AUTHORITY_OFFLINE_ONLY'||projectRef!==QA||
  !UUID.test(streamId||'')||typeof authorityId!=='string'||
  authorityId.length<5||authorityId.length>128||
  typeof pinnedPublicKeyPem!=='string'||pinnedPublicKeyPem.length>4096||
  !HEX.test(pinnedPublicKeyFingerprint||'')||
  typeof fetchLatestReceipt!=='function'||typeof nowSec!=='function')
  throw TypeError('G27_OFFLINE_SIMULATED_WITNESS_REQUIRED');
 async function assess(localState){
  if(!validState(localState))
   return hold('G27_UNTRUSTED_LOCAL_STATE');
  let envelope;
  try{envelope=await fetchLatestReceipt();}
  catch{return hold('G27_AUTHORITY_UNAVAILABLE_NO_GO');}
  if(!exact(envelope,['anchor','signatureBase64url'])||
     !exact(envelope.anchor,KEYS))
   return hold('G27_MISSING_OR_MALFORMED_ANCHOR');
  const a=envelope.anchor;
  if(a.version!==1||a.projectRef!==QA||
    a.streamId!==streamId||a.authorityId!==authorityId||
    !safe(a.revision)||a.lastDeliverySeq!==a.revision||
    !safe(a.lastChangeId)||!HEX.test(a.checkpointDigest||'')||
    !HEX.test(a.previousAnchorDigest||'')||
    !safe(a.issuedAtSec)||a.issuedAtSec>nowSec()+30||
    (a.revision===0&&(a.lastChangeId!==0||
       a.checkpointDigest!==ZERO||a.previousAnchorDigest!==ZERO))||
    (a.revision>0&&(a.lastChangeId===0||a.checkpointDigest===ZERO))||
    !SIGNATURE.test(envelope.signatureBase64url||''))
   return hold('G27_ANCHOR_CONTRACT_REJECTED');
  try{
   const key=createPublicKey(pinnedPublicKeyPem);
   const signature=Buffer.from(envelope.signatureBase64url,'base64url');
   if(key.asymmetricKeyType!=='ed25519'||
      sha(key.export({type:'spki',format:'der'}))!==pinnedPublicKeyFingerprint||
      signature.length!==64||
      signature.toString('base64url')!==envelope.signatureBase64url||
      !verify(null,anchorBytes(a),key,signature))
    return hold('G27_ANCHOR_SIGNATURE_OR_KEY_REJECTED');
  }catch{return hold('G27_ANCHOR_SIGNATURE_OR_KEY_REJECTED');}
  if(localState.revision<a.revision||localState.lastDeliverySeq<a.lastDeliverySeq||
     localState.lastChangeId<a.lastChangeId)
   return hold('G27_LOCAL_HISTORY_ROLLED_BACK_DENIED');
  if(localState.revision>a.revision||localState.lastDeliverySeq>a.lastDeliverySeq||
     localState.lastChangeId>a.lastChangeId)
   return hold('G27_LOCAL_COMMITTED_BUT_UNANCHORED_DENIED');
  if(localState.checkpointDigest!==a.checkpointDigest)
   return hold('G27_LOCAL_ANCHOR_DIVERGENCE_DENIED');
  return matched();
 }
 return Object.freeze({assess,readiness:Object.freeze({
  scope:'G27_SIMULATED_AUTHORITY_OFFLINE_ONLY',projectRef:QA,
  cryptoKeyPinned:true,externalHighestAnchorGuaranteed:false,
  trustedCDCConnected:false,realAuthoritySeparated:false,
  productionAuthorized:false,decision:'NO_GO'
 })});
}
module.exports={createG27SeparateAnchorVerifier,anchorBytes,receiptDigest,QA,ZERO};
