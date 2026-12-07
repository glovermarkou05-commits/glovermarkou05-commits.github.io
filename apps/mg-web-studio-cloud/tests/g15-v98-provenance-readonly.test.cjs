'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {classifyG15QaV98Provenance}=require('../server/g15-v98-provenance-gate.cjs');
const {createTrustedAssuranceAdapterV98}=require('../server/v98-trusted-assurance-adapter.cjs');
const {createG07SupabaseAuthAalQaProbe}=require('../server/g07-supabase-auth-aal-qa-probe.cjs');
const {createG08QaLocalTotpTrial}=require('../qa/g08-qa-totp-local-trial.cjs');
const QA='tbfhiqkivsoeuudlpkgi';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FACTOR='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CHALLENGE='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const TOKEN='synthetic.test.jwt.placeholder-123456789';
const NOW=2000000000;
const snapshot=(p={})=>({
 database_name:'postgres',replica:false,auth_user_count:1,
 verified_totp_factor_count:1,pending_totp_factor_count:0,
 verified_challenge_count:1,primary_session_row_count:0,
 aal2_session_row_count:0,amr_claim_row_count:0,...p
});
const v98=(overrides={})=>createTrustedAssuranceAdapterV98({
 nowSec:()=>NOW,
 verifyBoundJwt:async()=>({verified:true,issuerVerified:true,
  audienceVerified:true,subject:USER,sessionId:SESSION,
  aal:'aal2',iat:NOW-30,exp:NOW+600}),
 readPrimarySession:async()=>({subject:USER,sessionId:SESSION,
  active:true,primaryRead:true,revocationChecked:true,
  checkedAtSec:NOW-1,expiresAtSec:NOW+100}),
 readAuthoritativeFactor:async()=>null,
 ...overrides
});
const runV98=adapter=>adapter.readTrustedAssurance({subject:USER,accessToken:TOKEN});
test('01 G15 source SQL is aggregate-only SELECT and reads the intended auth tables',()=>{
 const sql=fs.readFileSync(path.resolve(__dirname,'../qa/g15-v98-provenance-readonly.sql'),'utf8');
 const code=sql.replace(/--[^\n]*/g,'');
 assert.match(code,/^\s*SELECT\b/i);
 assert.match(code,/auth\.sessions/);
 assert.match(code,/auth\.mfa_challenges/);
 assert.match(code,/auth\.mfa_factors/);
 assert.match(code,/auth\.mfa_amr_claims/);
 assert.match(code,/verified_at IS NOT NULL/);
 assert.match(code,/status = 'verified'/);
 assert.doesNotMatch(code,/\b(INSERT|DELETE|UPDATE|ALTER|CREATE|DROP|TRUNCATE|GRANT|REVOKE|EXECUTE|PERFORM|INTO|COPY|WITH RECURSIVE)\b/i);
 assert.doesNotMatch(code,/\b(email|phone|secret|password|token|raw_user_meta_data|last_ip)\b/i);
 assert.equal((code.match(/;/g)||[]).length,1);
});
test('02 QA historical evidence is captured but never constitutes trusted V98/OWNER',()=>{
 const r=classifyG15QaV98Provenance(snapshot());
 assert.equal(r.code,'HISTORICAL_TOTP_VERIFIED_NO_ACTIVE_SESSION_QA_ONLY');
 assert.equal(r.ok,true);
 assert.equal(r.historicalSnapshotOnly,true);
 assert.equal(r.productionAuthorized,false);
 assert.equal(r.v98TrustedAssuranceEstablished,false);
 assert.equal(r.organizationOwnerVerified,false);
 assert.equal(r.atomicRevocationBeforeCommitVerified,false);
 assert.equal(r.formalV67Pass,0);
 assert.equal(r.decision,'NO_GO');
 assert.ok(Object.isFrozen(r));
});
test('03 even present AAL2 session and AMR data cannot bypass independent V98 gates',()=>{
 const r=classifyG15QaV98Provenance(snapshot({
  primary_session_row_count:1,aal2_session_row_count:1,amr_claim_row_count:1
 }));
 assert.equal(r.code,'LIVE_SESSION_NEEDS_INDEPENDENT_V98_PROVIDERS');
 assert.equal(r.v98TrustedAssuranceEstablished,false);
 assert.equal(r.productionAuthorized,false);
});
test('04 pending factor triggers manual review, no release',()=>{
 const r=classifyG15QaV98Provenance(snapshot({pending_totp_factor_count:1}));
 assert.equal(r.ok,false);
 assert.equal(r.code,'PENDING_TOTP_REVIEW_REQUIRED');
 assert.equal(r.productionAuthorized,false);
});
test('05 insufficient historical challenge or enrolled factor fails closed',()=>{
 for(const patch of [{auth_user_count:0},{verified_totp_factor_count:0},
  {verified_challenge_count:0}]){
  const r=classifyG15QaV98Provenance(snapshot(patch));
  assert.equal(r.ok,false);
  assert.equal(r.code,'NO_COMPLETE_HISTORICAL_MFA_EVIDENCE');
 }
});
test('06 non-aggregate, altered DB, extra user field, strange or mixed counters fail closed',()=>{
 const variants=[
  null,{},[],{...snapshot(),subject:USER},
  {...snapshot(),jwt:TOKEN},{...snapshot(),database_name:'tenant_prod'},
  {...snapshot(),replica:true},{...snapshot(),auth_user_count:-1},
  {...snapshot(),verified_challenge_count:'1'},
  {...snapshot(),primary_session_row_count:0,aal2_session_row_count:1},
  {...snapshot(),verified_totp_factor_count:NaN},
  {...snapshot(),amr_claim_row_count:Infinity}
 ];
 for(const value of variants){
  const r=classifyG15QaV98Provenance(value);
  assert.equal(r.code,'INVALID_READONLY_QA_SNAPSHOT');
  assert.equal(r.productionAuthorized,false);
 }
});
test('07 V98 never accepts Supabase Auth challenge historical row as session-bound factor attestation',async()=>{
 const adapter=v98({readAuthoritativeFactor:async()=>({
  factor_id:FACTOR,verified_at:NOW-5,factor_type:'totp',
  user_id:USER
 })});
 assert.equal(await runV98(adapter),null);
});
test('08 V98 never accepts standalone G14 TOTP outcome as fresh authoritative event',async()=>{
 const adapter=v98({readAuthoritativeFactor:async()=>({
  ok:true,code:'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY',
  ownerAuthorized:false,productionAuthorized:false
 })});
 assert.equal(await runV98(adapter),null);
});
test('09 V98 never accepts stale historical challenge even with all correct fields',async()=>{
 const adapter=v98({readAuthoritativeFactor:async()=>({
  subject:USER,sessionId:SESSION,source:'AUTH_SERVER_VERIFIED_MFA',
  factorVerified:true,aal:'aal2',factorType:'totp',
  checkedAtSec:NOW-1,factorConfirmedAtSec:NOW-301
 })});
 assert.equal(await runV98(adapter),null);
});
test('10 V98 never accepts a revoked or absent primary session even with AAL2 token',async()=>{
 for(const provider of [async()=>null,async()=>({
  subject:USER,sessionId:SESSION,active:false,primaryRead:true,
  revocationChecked:true,checkedAtSec:NOW-1,expiresAtSec:NOW+100
 })]){
  let factorCalls=0;
  const adapter=v98({readPrimarySession:provider,
   readAuthoritativeFactor:async()=>{factorCalls++;throw Error('never');}});
  assert.equal(await runV98(adapter),null);
  assert.equal(factorCalls,0);
 }
});
test('11 G07 AAL2 SDK observation cannot become a V98 trusted provider',async()=>{
 const client={supabaseUrl:'https://'+QA+'.supabase.co',auth:{
  getUser:async()=>({data:{user:{id:USER}},error:null}),
  mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2'},error:null})}
 }};
 const probe=createG07SupabaseAuthAalQaProbe({
  scope:'G07_OFFLINE_QA_PROBE_ONLY',projectRef:QA,authClient:client
 });
 const observation=await probe.probe({subject:USER,accessToken:TOKEN,signal:undefined});
 assert.equal(observation.code,'USER_AND_AAL2_OBSERVED_QA_PROBE_ONLY');
 assert.equal(observation.productionAuthorized,false);
 const adapter=v98({readPrimarySession:async()=>observation});
 assert.equal(await runV98(adapter),null);
});
test('12 offline QA Auth response success never means organization OWNER',async()=>{
 const responses={
  'POST /token?grant_type=password':()=>({status:200,ok:true,
   data:{access_token:TOKEN,user:{id:USER}}}),
  'GET /user':()=>({status:200,ok:true,
   data:{id:USER,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]}}),
  ['POST /factors/'+FACTOR+'/challenge']:()=>({status:200,ok:true,
   data:{id:CHALLENGE}}),
  ['POST /factors/'+FACTOR+'/verify']:()=>({status:200,ok:true,
   data:{access_token:'next-verified-jwt-fake-123456789'}}),
  'POST /logout?scope=local':()=>({status:204,ok:true,data:null})
 };
 const req=async args=>responses[args.method+' '+args.path]?.()??null;
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:req
 });
 assert.equal((await trial.signIn({email:'qa@example.invalid',
  password:'synthetic-password-123456'})).ok,true);
 assert.equal((await trial.readFactors()).code,'VERIFIED_TOTP_FACTOR_FOUND');
 const result=await trial.verifyTotp('123456');
 assert.equal(result.code,'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY');
 assert.equal(result.ownerOrganizationAuthorizationVerified,false);
 assert.equal(result.atomicRevocationBeforeCommit,false);
 assert.equal((await trial.signOut()).ok,true);
});
test('13 V98's explicit readiness remains NO_GO even if injected tests pass',()=>{
 const adapter=v98();
 assert.equal(adapter.readiness.productionAuthorized,false);
 assert.equal(adapter.readiness.realMfaProofConnected,false);
 assert.equal(adapter.readiness.primarySessionConnected,false);
 assert.equal(adapter.readiness.tokenClaimBindingCertified,false);
 assert.equal(adapter.readiness.decision,'NO_GO');
});
