'use strict';
// G07 has no network access and uses only synthetic fixture values.
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {createG07SupabaseAuthAalQaProbe}=require('../server/g07-supabase-auth-aal-qa-probe.cjs');
const {createG05OwnerIdentityQaContract}=require('../server/g05-owner-identity-qa-contract.cjs');
const REF='tbfhiqkivsoeuudlpkgi';
const URL='https://'+REF+'.supabase.co';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORG='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TOKEN='SYNTHETIC_TEST_JWT_NOT_REAL';
const input=(patch={})=>({subject:USER,accessToken:TOKEN,signal:undefined,...patch});
const setup=(overrides={})=>{
 const calls={user:[],aal:[],session:0};
 const client={
  supabaseUrl:URL,
  auth:{
   getUser:async token=>{calls.user.push(token);return{data:{user:{id:USER}},error:null};},
   mfa:{getAuthenticatorAssuranceLevel:async token=>{calls.aal.push(token);
    return{data:{currentLevel:'aal2',nextLevel:'aal2',currentAuthenticationMethods:[]},error:null};}},
   getSession:async()=>{calls.session++;throw Error('MUST_NOT_CALL_GET_SESSION');}
  }
 };
 const c={...client,...overrides};
 if(overrides.auth)c.auth={...client.auth,...overrides.auth};
 return {probe:createG07SupabaseAuthAalQaProbe({
  scope:'G07_OFFLINE_QA_PROBE_ONLY',projectRef:REF,authClient:c
 }),calls};
};
const fakeAal=(level='aal2')=>({data:{currentLevel:level},error:null});
test('01 success with synthetic user and AAL2 is NOT authorization',async()=>{
 const {probe,calls}=setup();
 const result=await probe.probe(input());
 assert.deepEqual(result,{ok:true,code:'USER_AND_AAL2_OBSERVED_QA_PROBE_ONLY',
  authorized:false,realMfaEventVerified:false,revocationAtomic:false,
  organizationOwnerVerified:false,productionAuthorized:false});
 assert.ok(Object.isFrozen(result));
 assert.deepEqual(calls.user,[TOKEN]);
 assert.deepEqual(calls.aal,[TOKEN]);
 assert.equal(calls.session,0);
});
test('02 exact Auth QA project required and never BAZAR-ONLINE',()=>{
 const client={supabaseUrl:URL,auth:{getUser:async()=>{},mfa:{getAuthenticatorAssuranceLevel:async()=>{}}}};
 for(const patch of [{scope:'PRODUCTION'},{scope:undefined},
  {projectRef:'nnjodlywrlwysbingbax'},
  {authClient:{...client,supabaseUrl:'https://nnjodlywrlwysbingbax.supabase.co'}},
  {authClient:null},{authClient:{supabaseUrl:URL,auth:{getUser:async()=>{}}}},
  {authClient:{supabaseUrl:URL,auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>{}}}}}]){
  assert.throws(()=>createG07SupabaseAuthAalQaProbe({
    scope:'G07_OFFLINE_QA_PROBE_ONLY',projectRef:REF,authClient:client,...patch
  }),TypeError);
 }
});
test('03 only exact strict input accepted; no client role or metadata',async()=>{
 const {probe,calls}=setup();
 const invalid=[null,undefined,{},[],{...input(),role:'OWNER'},
  {...input(),user_metadata:{admin:true}},input({subject:OTHER.toUpperCase()}),
  input({subject:OTHER.slice(0,12)}),input({accessToken:'x'}),
  input({accessToken:'x'.repeat(8200)}),input({signal:7})];
 for(const item of invalid)assert.equal((await probe.probe(item)).ok,false);
 assert.deepEqual(calls.user,[]);
 assert.deepEqual(calls.aal,[]);
});
test('04 other user ID refused even with user_metadata OWNER claim',async()=>{
 const {probe,calls}=setup({auth:{getUser:async token=>{
  calls.user.push(token);return{data:{user:{id:OTHER,user_metadata:{role:'OWNER'}}},error:null};
 }}});
 assert.equal((await probe.probe(input())).code,'GET_USER_NOT_VERIFIED');
 assert.deepEqual(calls.aal,[]);
});
test('05 getUser result must include null error and user object',async()=>{
 for(const response of [null,{},[],{data:{user:{id:USER}}},
  {data:{user:null},error:null},{data:{user:{id:USER}},error:{code:'401'}},
  {data:{user:{id:OTHER}},error:null},{data:{user:{id:USER}},error:'bad'}]){
  const {probe,calls}=setup({auth:{getUser:async()=>response}});
  assert.equal((await probe.probe(input())).code,'GET_USER_NOT_VERIFIED');
  assert.equal(calls.aal.length,0);
 }
});
test('06 no local getSession fallback after getUser error',async()=>{
 const {probe,calls}=setup({auth:{getUser:async()=>({data:null,error:{code:'401'}})}});
 assert.equal((await probe.probe(input())).ok,false);
 assert.equal(calls.session,0);
});
test('07 AAL1 refused even when identity is correct',async()=>{
 const {probe}=setup({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>fakeAal('aal1')}}});
 assert.equal((await probe.probe(input())).code,'AAL2_NOT_VERIFIED');
});
test('08 absent or malformed AAL evidence refused',async()=>{
 for(const response of [null,[],{}, {data:null,error:null},
  {data:{currentLevel:'aal2'},error:1},{data:{currentLevel:'aal1'},error:null},
  {data:{nextLevel:'aal2'},error:null},{data:{currentLevel:'AAL2'},error:null}]){
  const {probe}=setup({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>response}}});
  assert.equal((await probe.probe(input())).ok,false);
 }
});
test('09 MFA SDK must receive JWT explicitly, never no-arg call',async()=>{
 const {probe,calls}=setup();
 await probe.probe(input());
 assert.equal(calls.aal.length,1);
 assert.equal(calls.aal[0],TOKEN);
});
test('10 getUser must receive JWT explicitly, never browser session',async()=>{
 const {probe,calls}=setup();
 await probe.probe(input());
 assert.equal(calls.user.length,1);
 assert.equal(calls.user[0],TOKEN);
});
test('11 getUser provider exception denied without leaking a secret',async()=>{
 const {probe}=setup({auth:{getUser:async()=>{throw Error('PRIVATE_QA_TOKEN');}}});
 const result=await probe.probe(input());
 assert.equal(result.code,'SUPABASE_PROBE_FAILED_CLOSED');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_QA_TOKEN/);
});
test('12 MFA provider exception denied without leaking a secret',async()=>{
 const {probe}=setup({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>{throw Error('PRIVATE_TOTP');}}}});
 const result=await probe.probe(input());
 assert.equal(result.code,'SUPABASE_PROBE_FAILED_CLOSED');
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_TOTP/);
});
test('13 pre-aborted request never queries the stub API',async()=>{
 const ctrl=new AbortController();ctrl.abort();
 const {probe,calls}=setup();
 assert.equal((await probe.probe(input({signal:ctrl.signal}))).ok,false);
 assert.equal(calls.user.length,0);
});
test('14 abort following getUser prevents querying AAL',async()=>{
 const ctrl=new AbortController();
 const {probe,calls}=setup({auth:{getUser:async()=>{ctrl.abort();
  return{data:{user:{id:USER}},error:null};}}});
 assert.equal((await probe.probe(input({signal:ctrl.signal}))).code,'REQUEST_ABORTED');
 assert.equal(calls.aal.length,0);
});
test('15 abort following MFA prevents probe passing',async()=>{
 const ctrl=new AbortController();
 const {probe}=setup({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>{
  ctrl.abort();return fakeAal('aal2');}}}});
 assert.equal((await probe.probe(input({signal:ctrl.signal}))).code,'REQUEST_ABORTED');
});
test('16 denied results are frozen and cannot grant privileges',async()=>{
 const {probe}=setup({auth:{getUser:async()=>null}});
 const result=await probe.probe(input());
 assert.ok(Object.isFrozen(result));
 assert.equal(result.authorized,false);
 assert.equal(result.productionAuthorized,false);
});
test('17 readiness explicitly says unconnected, no release',()=>{
 const {probe}=setup();
 assert.equal(probe.readiness.realProjectConnectionVerified,false);
 assert.equal(probe.readiness.authoritativeFactorVerified,false);
 assert.equal(probe.readiness.realSessionRevocationVerified,false);
 assert.equal(probe.readiness.productionAuthorized,false);
 assert.equal(probe.readiness.decision,'NO_GO');
 assert.ok(Object.isFrozen(probe.readiness));
});
test('18 G07 cannot be passed as V98 trusted-assurance adapter',()=>{
 const {probe}=setup();
 assert.equal(typeof probe.readTrustedAssurance,'undefined');
 assert.throws(()=>createG05OwnerIdentityQaContract({
  scope:'G05_CONTRACT_OFFLINE_ONLY',projectRef:REF,ownerSubject:USER,
  organizationId:ORG,getUserWithJwt:async()=>({data:{user:{id:USER}},error:null}),
  readOwnerBinding:async()=>({}),assurance:probe
 }),TypeError);
});
test('19 module does not import network, SQL, cookie/session store or log secrets',()=>{
 const source=readFileSync(resolve(__dirname,'../server/g07-supabase-auth-aal-qa-probe.cjs'),'utf8');
 for(const needle of ["require('pg')","require('http')","require('https')",
  'fetch(','.query(','.listen(','console.log(', 'service_role','sb_secret_'])
  assert.equal(source.includes(needle),false,needle);
 assert.doesNotMatch(source,/\.getSession\s*\(/);
});
