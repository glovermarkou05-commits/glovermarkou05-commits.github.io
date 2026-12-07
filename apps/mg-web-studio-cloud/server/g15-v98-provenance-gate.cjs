'use strict';
// G15 V98: aggregate-only QA evidence classifier, NEVER a trusted Auth,
// revocation, organization-owner, or production authorization provider.
// The SQL snapshot MUST be read by a separate privileged QA observer.
// This module cannot open connections, decode JWTs, or issue permissions.
const KEYS=Object.freeze([
 'database_name','replica','auth_user_count',
 'verified_totp_factor_count','pending_totp_factor_count',
 'verified_challenge_count','primary_session_row_count',
 'aal2_session_row_count','amr_claim_row_count'
]);
const has=Object.prototype.hasOwnProperty;
const isPlain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 (Object.getPrototypeOf(x)===Object.prototype||
  Object.getPrototypeOf(x)===null);
const exact=x=>isPlain(x)&&Object.keys(x).length===KEYS.length&&
  KEYS.every(k=>has.call(x,k));
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=100000;
function classifyG15QaV98Provenance(snapshot){
 const safe=Object.freeze({
  productionAuthorized:false,
  v98TrustedAssuranceEstablished:false,
  organizationOwnerVerified:false,
  atomicRevocationBeforeCommitVerified:false,
  historicalSnapshotOnly:true,
  formalV67Pass:0,
  decision:'NO_GO'
 });
 if(!exact(snapshot)||snapshot.database_name!=='postgres'||
    snapshot.replica!==false||
    !KEYS.slice(2).every(k=>count(snapshot[k]))||
    snapshot.aal2_session_row_count>snapshot.primary_session_row_count||
    snapshot.verified_challenge_count>100000)
  return Object.freeze({ok:false,code:'INVALID_READONLY_QA_SNAPSHOT',...safe});
 if(snapshot.auth_user_count===0||
    snapshot.verified_totp_factor_count===0||
    snapshot.verified_challenge_count===0)
  return Object.freeze({ok:false,code:'NO_COMPLETE_HISTORICAL_MFA_EVIDENCE',...safe});
 if(snapshot.pending_totp_factor_count>0)
  return Object.freeze({ok:false,code:'PENDING_TOTP_REVIEW_REQUIRED',...safe});
 if(snapshot.primary_session_row_count===0)
  return Object.freeze({ok:true,code:'HISTORICAL_TOTP_VERIFIED_NO_ACTIVE_SESSION_QA_ONLY',...safe});
 // A live session + historical challenge is STILL NOT a trusted V98 proof:
 // session_id binding, JWT signature, event freshness and owner remain unknown.
 return Object.freeze({ok:true,code:'LIVE_SESSION_NEEDS_INDEPENDENT_V98_PROVIDERS',...safe});
}
module.exports={classifyG15QaV98Provenance};
