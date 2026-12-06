'use strict';
// G07: SERVER-ONLY OFFLINE rehearsal of Supabase getUser(jwt) + MFA AAL lookup.
// A successful probe is NOT a privileged authorization decision.
// This module creates no Supabase client, connection, JWT or credential.
const QA_REF='tbfhiqkivsoeuudlpkgi';
const QA_URL='https://tbfhiqkivsoeuudlpkgi.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const own=Object.prototype.hasOwnProperty;
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 (Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null);
const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&
 keys.every(k=>own.call(o,k));
const denied=code=>Object.freeze({ok:false,code,
 authorized:false,realMfaEventVerified:false,revocationAtomic:false,
 productionAuthorized:false});
function createG07SupabaseAuthAalQaProbe({
 scope,projectRef,authClient
}={}) {
 if(scope!=='G07_OFFLINE_QA_PROBE_ONLY'||projectRef!==QA_REF||
  !authClient||authClient.supabaseUrl!==QA_URL||
  !authClient.auth||typeof authClient.auth.getUser!=='function'||
  !authClient.auth.mfa||
  typeof authClient.auth.mfa.getAuthenticatorAssuranceLevel!=='function')
  throw new TypeError('G07_QA_SCOPED_SUPABASE_CLIENT_REQUIRED');

 async function probe(input){
  if(!exact(input,['subject','accessToken','signal'])||
   typeof input.subject!=='string'||!UUID.test(input.subject)||
   typeof input.accessToken!=='string'||
   input.accessToken.length<20||input.accessToken.length>8192||
   (input.signal!==undefined&&!(input.signal instanceof AbortSignal))||
   input.signal?.aborted)return denied('INVALID_PROBE_INPUT');
  try{
   // The JWT argument is mandatory. An implicit local browser session
   // would NOT prove that the specific supplied JWT belongs to this user.
   const result=await authClient.auth.getUser(input.accessToken);
   if(input.signal?.aborted)return denied('REQUEST_ABORTED');
   if(!plain(result)||result.error!==null||!plain(result.data)||
    !plain(result.data.user)||result.data.user.id!==input.subject)
    return denied('GET_USER_NOT_VERIFIED');

   // Passing jwt explicitly forces server-oriented AAL check (per SDK docs).
   // It does NOT provide authoritative fresh TOTP verification event,
   // atomic revocation or organization RBAC required by V98 and G05.
   const aal=await authClient.auth.mfa.getAuthenticatorAssuranceLevel(input.accessToken);
   if(input.signal?.aborted)return denied('REQUEST_ABORTED');
   if(!plain(aal)||aal.error!==null||!plain(aal.data)||
    aal.data.currentLevel!=='aal2')
    return denied('AAL2_NOT_VERIFIED');

   // Intentionally do NOT expose subject/token/session or export a trusted
   // assurance callback; G05/V98 must independently enforce stronger gates.
   return Object.freeze({
    ok:true,code:'USER_AND_AAL2_OBSERVED_QA_PROBE_ONLY',
    authorized:false,realMfaEventVerified:false,revocationAtomic:false,
    organizationOwnerVerified:false,productionAuthorized:false
   });
  }catch {return denied('SUPABASE_PROBE_FAILED_CLOSED');}
 }
 return Object.freeze({
  probe,
  readiness:Object.freeze({
   mode:'SERVER_INJECTED_CLIENT_OFFLINE_TEST_DOUBLES_ONLY',
   qaProjectRef:QA_REF,
   clientProjectUrlChecked:true,
   realProjectConnectionVerified:false,
   authorized:false,
   authoritativeFactorVerified:false,
   realSessionRevocationVerified:false,
   productionAuthorized:false,
   decision:'NO_GO'
  })
 });
}
module.exports={createG07SupabaseAuthAalQaProbe};
