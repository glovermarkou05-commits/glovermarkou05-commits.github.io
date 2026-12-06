'use strict';
// G05 - OFFLINE CONTRACT ONLY. This is NOT a Supabase integration, HTTP handler,
// login mechanism, or release gate. All providers are injected test doubles.
// Never expose the synthetic provider objects to untrusted request data.
const QA_PROJECT_REF = 'tbfhiqkivsoeuudlpkgi';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEYS = ['aal','active','checkedAtSec','expiresAtSec','factorConfirmedAtSec',
 'factorVerified','revocationChecked','sessionId','subject','tokenSessionIdVerified'];
const BINDING_KEYS = ['active','checkedAtSec','organizationId','projectRef',
 'role','source','subject'];
const has = Object.prototype.hasOwnProperty;
const plain = x => x!==null && typeof x==='object' && !Array.isArray(x) &&
 (Object.getPrototypeOf(x)===Object.prototype || Object.getPrototypeOf(x)===null);
const exact = (x,keys) => plain(x) && Object.keys(x).length===keys.length &&
 keys.every(k=>has.call(x,k));
const nowValid = n => Number.isSafeInteger(n) && n>0;
const validUuid = x => typeof x==='string' && UUID.test(x);
function createG05OwnerIdentityQaContract({
 scope,projectRef,ownerSubject,organizationId,getUserWithJwt,
 readOwnerBinding,assurance,nowSec=()=>Math.floor(Date.now()/1000)
}={}) {
 if(scope!=='G05_CONTRACT_OFFLINE_ONLY' || projectRef!==QA_PROJECT_REF ||
   !validUuid(ownerSubject) || !validUuid(organizationId) ||
   typeof getUserWithJwt!=='function' || typeof readOwnerBinding!=='function' ||
   !assurance || typeof assurance.readTrustedAssurance!=='function' ||
   typeof nowSec!=='function')
  throw new TypeError('G05_OFFLINE_CONTRACT_REQUIRES_EXPLICIT_MOCK_PROVIDERS');

 async function readTrustedAssurance(input) {
  if(!plain(input) ||
    Object.keys(input).some(k=>!['subject','accessToken','signal'].includes(k)) ||
    input.subject!==ownerSubject ||
    typeof input.accessToken!=='string'||input.accessToken.length<20||
    input.accessToken.length>8192 ||
    (input.signal!==undefined && !(input.signal instanceof AbortSignal)) ||
    input.signal?.aborted) return null;
  try {
   // The eventual real adapter must call supabase.auth.getUser(jwt) server-side.
   // A local getSession() result, an unsigned decoded JWT, or user_metadata
   // cannot substitute for identity, MFA, revocation and owner privileges.
   const reply=await getUserWithJwt(input.accessToken);
   if(input.signal?.aborted||!plain(reply)||reply.error!==null||
      !plain(reply.data)||!plain(reply.data.user)||
      reply.data.user.id!==ownerSubject) return null;
   const binding=await readOwnerBinding(Object.freeze({
    projectRef:QA_PROJECT_REF,subject:ownerSubject,organizationId,
    signal:input.signal
   }));
   if(input.signal?.aborted)return null;
   let at=nowSec();
   if(!nowValid(at)||!exact(binding,BINDING_KEYS)||
     binding.projectRef!==QA_PROJECT_REF ||
     binding.organizationId!==organizationId ||
     binding.subject!==ownerSubject ||
     binding.role!=='OWNER' || binding.source!=='PRIVATE_QA_OWNER_ROLE_STORE' ||
     binding.active!==true ||
     !nowValid(binding.checkedAtSec) ||
     binding.checkedAtSec>at || at-binding.checkedAtSec>2)return null;

   // V98 is responsible for verified JWT binding, active primary session,
   // independently verified recent TOTP/phone factor, and expirations.
   const proof=await assurance.readTrustedAssurance(Object.freeze({
    subject:ownerSubject,accessToken:input.accessToken,signal:input.signal
   }));
   if(input.signal?.aborted)return null;
   at=nowSec();
   if(!nowValid(at)||!exact(proof,KEYS)||proof.subject!==ownerSubject ||
    !validUuid(proof.sessionId)||proof.aal!=='aal2'||proof.active!==true ||
    proof.factorVerified!==true||proof.revocationChecked!==true||
    proof.tokenSessionIdVerified!==true ||
    !nowValid(proof.factorConfirmedAtSec)||
    proof.factorConfirmedAtSec>at||at-proof.factorConfirmedAtSec>300||
    !nowValid(proof.checkedAtSec)||
    proof.checkedAtSec>at||at-proof.checkedAtSec>2||
    !nowValid(proof.expiresAtSec)||proof.expiresAtSec<=at ||
    at-binding.checkedAtSec>2) return null;
   // Contract-proof only; not a privilege to connect to a real service.
   return Object.freeze(Object.fromEntries(KEYS.map(k=>[k,proof[k]])));
  }catch { return null; }
 }
 return Object.freeze({
  readTrustedAssurance,
  readiness:Object.freeze({
   scope:'OFFLINE_MOCK_PROVIDER_CONTRACT_ONLY',
   qaProjectRef:QA_PROJECT_REF,
   realGetUserConnected:false,
   realRevocationConnected:false,
   realAuthoritativeFactorConnected:false,
   supabaseProjectActive:false,
   organizationAuthorizationVerified:false,
   productionAuthorized:false,
   decision:'NO_GO'
  })
 });
}
module.exports={createG05OwnerIdentityQaContract,QA_PROJECT_REF};
