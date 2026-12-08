'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createG18PrivilegedPrecommitQaContract,QA_REF}=
 require('../server/g18-privileged-precommit-qa-contract.cjs');
const NOW=2000000000;
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORG='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SITE='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const EVENT='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const REF='ffffffff-ffff-4fff-8fff-ffffffffffff';
const ALT='11111111-1111-4111-8111-111111111111';
const JWT='synthetic.secured.aal2.jwt-not-for-auth-123456789';
const request=(p={})=>({accessToken:JWT,action:'publish',organizationId:ORG,
 proofReference:REF,siteId:SITE,...p});
function fixture(settings={}){
 const events=[],counts={token:0,session:0,factor:0,owner:0,transaction:0,
  precommit:0};
 let revoked=false,removeOwner=false,expiredMfa=false,spent=new Set();
 const contracts={
  scope:'G18_OFFLINE_SYNTHETIC_ONLY',projectRef:QA_REF,nowSec:()=>NOW,
  verifySignedJwt:async()=>{counts.token++;return {
   verified:true,issuerVerified:true,audienceVerified:true,
   aal:'aal2',subject:USER,sessionId:SESSION,expiresAtSec:NOW+600,
   ...(settings.jwtPatch||{})
  };},
  readPrimarySession:async()=>{counts.session++;return {
   active:!revoked,primaryRead:true,revocationChecked:true,
   checkedAtSec:NOW-1,expiresAtSec:NOW+40,
   subject:USER,sessionId:SESSION,...(settings.sessionPatch||{})
  };},
  readAuthoritativeMfaEvent:async()=>{counts.factor++;return {
   subject:USER,sessionId:SESSION,eventId:EVENT,
   proofReference:REF,source:'AUTH_SERVER_VERIFIED_MFA',
   verified:true,method:'totp',checkedAtSec:NOW-1,
   verifiedAtSec:expiredMfa?NOW-301:NOW-15,...(settings.factorPatch||{})
  };},
  readOwnerBinding:async()=>{counts.owner++;return {
   subject:USER,organizationId:ORG,siteId:SITE,
   role:removeOwner?'MEMBER':'OWNER',active:true,
   source:'PRIVATE_QA_OWNER_ROLE_STORE',
   checkedAtSec:NOW-1,...(settings.ownerPatch||{})
  };},
  runDisposableAtomicTransaction:async({context,precommitCheck})=>{
   counts.transaction++;events.push('BEGIN_SIMULATED');
   if(settings.beforePrecommit)settings.beforePrecommit({
    revoke(){revoked=true},deauthorize(){removeOwner=true},
    expireMfa(){expiredMfa=true}
   });
   if(settings.skipPrecommit)return {ok:true,commitReported:true};
   const passes=await precommitCheck();counts.precommit++;
   events.push('PRECOMMIT_RECHECK');
   if(settings.extraPrecommit)await precommitCheck();
   if(!passes||spent.has(context.proofReference)){
    events.push('ROLLBACK_SIMULATED');
    return {ok:false,commitReported:false};
   }
   if(settings.unknownCommit)return {ok:false,commitReported:false};
   spent.add(context.proofReference);
   events.push('COMMIT_SIMULATED');
   return {ok:true,commitReported:true};
  }
 };
 const gate=createG18PrivilegedPrecommitQaContract({
  ...contracts,...(settings.providers||{})
 });
 return {gate,events,counts,
  revoke(){revoked=true},deauthorize(){removeOwner=true},
  expireMfa(){expiredMfa=true},spent};
}
test('01 correct synthetic sequence is NOT a real authorization or V67 control',async()=>{
 const f=fixture();
 const res=await f.gate.dryRun(request());
 assert.equal(res.ok,true);
 assert.equal(res.code,'G18_SYNTHETIC_PRECOMMIT_SEQUENCE_OBSERVED_NO_GO');
 assert.equal(res.ownerAuthorized,false);
 assert.equal(res.realMfaSessionProof,false);
 assert.equal(res.realRevocationAtomic,false);
 assert.equal(res.productionAuthorized,false);
 assert.equal(res.formalV67Pass,0);
 assert.equal(res.decision,'NO_GO');
 assert.deepEqual(f.events,[
  'BEGIN_SIMULATED','PRECOMMIT_RECHECK','COMMIT_SIMULATED'
 ]);
 assert.deepEqual(f.counts,{token:1,session:2,factor:2,owner:2,transaction:1,
  precommit:1});
 assert.ok(Object.isFrozen(res));
});
test('02 missing real providers and QA exact scope cannot be installed as permissive fallback',()=>{
 const f=fixture();
 assert.equal(f.gate.readiness.productionAuthorized,false);
 assert.equal(f.gate.readiness.trustedJwtConnected,false);
 assert.equal(f.gate.readiness.authoritativeSessionConnected,false);
 assert.equal(f.gate.readiness.realMfaReceiptConnected,false);
 assert.equal(f.gate.readiness.privateOwnerStoreConnected,false);
 assert.equal(f.gate.readiness.sharedRevocationCommitLockVerified,false);
 for(const k of ['verifySignedJwt','readPrimarySession',
  'readAuthoritativeMfaEvent','readOwnerBinding',
  'runDisposableAtomicTransaction']){
  const callbacks={
   verifySignedJwt:async()=>{},readPrimarySession:async()=>{},
   readAuthoritativeMfaEvent:async()=>{},readOwnerBinding:async()=>{},
   runDisposableAtomicTransaction:async()=>{}
  };
  callbacks[k]=undefined;
  assert.throws(()=>createG18PrivilegedPrecommitQaContract({
   scope:'G18_OFFLINE_SYNTHETIC_ONLY',projectRef:QA_REF,...callbacks
  }),TypeError);
 }
 assert.throws(()=>createG18PrivilegedPrecommitQaContract({
  scope:'PRODUCTION',projectRef:QA_REF}),TypeError);
});
test('03 malformed request, fake claims or client role never calls providers',async()=>{
 const f=fixture();
 for(const x of [
  null,{},[],request({role:'OWNER'}),request({user_metadata:{admin:true}}),
  request({organizationId:'bad'}),request({siteId:'bad'}),
  request({action:'delete-user'}),request({proofReference:'invalid'}),
  request({accessToken:'x'}),request({accessToken:123})
 ]){
  const r=await f.gate.dryRun(x);
  assert.equal(r.ok,false);
  assert.equal(r.code,'G18_INVALID_SYNTHETIC_INPUT');
 }
 assert.equal(f.counts.token,0);
 assert.equal(f.counts.transaction,0);
});
test('04 an unverified AAL2 or forged JWT subject never reaches business transaction',async()=>{
 for(const patch of [{verified:false},{aal:'aal1'},
  {subject:ALT},{issuerVerified:false},{audienceVerified:false},
  {sessionId:'wrong'}, {expiresAtSec:NOW}]){
  const f=fixture({jwtPatch:patch});
  const r=await f.gate.dryRun(request());
  assert.equal(r.ok,false);
  assert.equal(f.counts.transaction,0);
 }
});
test('05 revoked session denied at initial session check',async()=>{
 const f=fixture({sessionPatch:{active:false}});
 const r=await f.gate.dryRun(request());
 assert.equal(r.code,'G18_PRECHECK_DENIED');
 assert.equal(f.counts.factor,0);
 assert.equal(f.counts.owner,0);
 assert.equal(f.counts.transaction,0);
});
test('06 wrong session binding, stale checks and claim-only session denied',async()=>{
 for(const patch of [
  {subject:ALT},{sessionId:ALT},{checkedAtSec:NOW-9},
  {checkedAtSec:NOW+1},{revocationChecked:false},
  {primaryRead:false},{expiresAtSec:NOW},{ip:'127.0.0.1'}
 ]){
  const f=fixture({sessionPatch:patch});
  assert.equal((await f.gate.dryRun(request())).ok,false);
  assert.equal(f.counts.transaction,0);
 }
});
test('07 factor must be verified event tied to exact session and proof reference',async()=>{
 for(const patch of [
  {subject:ALT},{sessionId:ALT},{proofReference:ALT},
  {eventId:'bad'},{source:'JWT_AAL2_CLAIM'},
  {verified:false},{method:'password'},{verifiedAtSec:NOW-301},
  {verifiedAtSec:NOW+1},{checkedAtSec:NOW-8},{role:'OWNER'}
 ]){
  const f=fixture({factorPatch:patch});
  assert.equal((await f.gate.dryRun(request())).ok,false);
  assert.equal(f.counts.owner,0);
  assert.equal(f.counts.transaction,0);
 }
});
test('08 OWNER source must match actor, organization, site and fresh role',async()=>{
 for(const patch of [
  {subject:ALT},{organizationId:ALT},{siteId:ALT},
  {role:'MEMBER'},{active:false},{source:'user_metadata'},
  {checkedAtSec:NOW-8},{checkedAtSec:NOW+1},{debug:'extra'}
 ]){
  const f=fixture({ownerPatch:patch});
  assert.equal((await f.gate.dryRun(request())).ok,false);
  assert.equal(f.counts.transaction,0);
 }
});
test('09 revocation after initial check before simulated precommit denies',async()=>{
 const f=fixture({beforePrecommit:({revoke})=>revoke()});
 const r=await f.gate.dryRun(request());
 assert.equal(r.ok,false);assert.equal(r.code,'G18_DISPOSABLE_TRANSACTION_NOT_CONFIRMED');
 assert.ok(!f.events.includes('COMMIT_SIMULATED'));
 assert.ok(f.events.includes('ROLLBACK_SIMULATED'));
});
test('10 owner removal after initial check before precommit denies',async()=>{
 const f=fixture({beforePrecommit:({deauthorize})=>deauthorize()});
 assert.equal((await f.gate.dryRun(request())).ok,false);
 assert.ok(!f.events.includes('COMMIT_SIMULATED'));
});
test('11 MFA expires before precommit denies',async()=>{
 const f=fixture({beforePrecommit:({expireMfa})=>expireMfa()});
 assert.equal((await f.gate.dryRun(request())).ok,false);
 assert.ok(!f.events.includes('COMMIT_SIMULATED'));
});
test('12 simulated transaction must call precommit exactly once, no shortcut',async()=>{
 for(const settings of [{skipPrecommit:true},{extraPrecommit:true}]){
  const f=fixture(settings);
  assert.equal((await f.gate.dryRun(request())).ok,false);
 }
});
test('13 repeat proof reference is refused in disposable once-only ledger',async()=>{
 const f=fixture();
 assert.equal((await f.gate.dryRun(request())).ok,true);
 const duplicated=await f.gate.dryRun(request());
 assert.equal(duplicated.ok,false);
 assert.deepEqual(f.events.slice(-3),[
  'BEGIN_SIMULATED','PRECOMMIT_RECHECK','ROLLBACK_SIMULATED'
 ]);
});
test('14 unknown COMMIT response cannot be claimed rolled back or successful',async()=>{
 const f=fixture({unknownCommit:true});
 const r=await f.gate.dryRun(request());
 assert.equal(r.ok,false);assert.equal(r.productionAuthorized,false);
});
test('15 injected provider failure cannot grant a permission',async()=>{
 for(const k of ['verifySignedJwt','readPrimarySession',
  'readAuthoritativeMfaEvent','readOwnerBinding',
  'runDisposableAtomicTransaction']){
  const f=fixture({providers:{
   [k]:async()=>{throw Error('sensitive fake secret');}
  }});
  const r=await f.gate.dryRun(request());
  assert.equal(r.ok,false);assert.equal(r.productionAuthorized,false);
  assert.doesNotMatch(JSON.stringify(r),/sensitive fake secret/);
 }
});
test('16 existing V98/G05/G17 components remain non-authorizing when no real providers',()=>{
 const {createTrustedAssuranceAdapterV98}=
  require('../server/v98-trusted-assurance-adapter.cjs');
 const a=createTrustedAssuranceAdapterV98({
  verifyBoundJwt:async()=>null,
  readPrimarySession:async()=>null,
  readAuthoritativeFactor:async()=>null
 });
 assert.equal(a.readiness.productionAuthorized,false);
 assert.equal(a.readiness.primarySessionConnected,false);
 const source=fs.readFileSync(path.resolve(
  __dirname,'../server/g18-privileged-precommit-qa-contract.cjs'),'utf8');
 assert.match(source,/OFFLINE_SYNTHETIC_ONLY/);
 assert.match(source,/sharedRevocationCommitLockVerified:false/);
 assert.doesNotMatch(source,/require\(['"](?:pg|@supabase\/supabase-js)['"]\)/);
});
