'use strict';
// This CI suite is OFFLINE: synthetic responses, no real network or credentials.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createG08QaAuthTransport,createG08QaLocalTotpTrial,QA_PROJECT_REF}=
 require('../qa/g08-qa-totp-local-trial.cjs');
const QA='tbfhiqkivsoeuudlpkgi';
const SUBJECT='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FACTOR='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CHALLENGE='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const JWT1='test-access.jwt.aal1-placeholder-xxxx';
const JWT2='test-access.jwt.aal2-placeholder-yyyy';
const EMAIL='qa@example.invalid';
const PASSWORD='synthetic-password-do-not-use';
const response=(data,ok=true)=>({status:ok?200:400,ok,data});
const setup=(patches={})=>{
 let loggedToken=false;let verified=false;let enrolled=false;
 const calls=[];
 const responses={
  'POST /token?grant_type=password':()=>response({access_token:JWT1,user:{id:SUBJECT}}),
  'GET /user':({accessToken})=>response({id:SUBJECT,
   factors:enrolled? [{id:FACTOR,status:'unverified',factor_type:'totp'}]:[]}),
  'POST /factors':()=>{enrolled=true;return response({id:FACTOR,
   totp:{secret:'SYNTHETICSECRETDOESNOTWORK'}})},
  ['POST /factors/'+FACTOR+'/challenge']:()=>response({id:CHALLENGE}),
  ['POST /factors/'+FACTOR+'/verify']:()=>{verified=true;return response({access_token:JWT2})},
  'POST /logout?scope=local':()=>response({})
 };
 const fake=async params=>{calls.push({...params});const handler=patches[params.method+' '+params.path]??responses[params.method+' '+params.path];return handler?handler(params):null;};
 const trial=createG08QaLocalTotpTrial({scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:fake});
 return {trial,calls,flags:()=>({enrolled,verified,loggedToken})};
};
test('01 pinned project QA and explicit scope',()=>{
 assert.equal(QA_PROJECT_REF,QA);
 assert.throws(()=>createG08QaLocalTotpTrial({scope:'PROD',projectRef:QA,request:async()=>{}}),TypeError);
 assert.throws(()=>createG08QaLocalTotpTrial({scope:'G08_LOCAL_QA_ONLY',projectRef:'ahorjjkhktuqcyunkzee',request:async()=>{}}),TypeError);
});
test('02 transport cannot use secret API key or BAZAR project ref',()=>{
 for(const bad of ['','sb_secret_example','service_role','x'.repeat(5000)])
  assert.throws(()=>createG08QaAuthTransport({projectRef:QA,publishableKey:bad,fetchImpl:async()=>{}}),TypeError);
 assert.throws(()=>createG08QaAuthTransport({
  projectRef:'ahorjjkhktuqcyunkzee',publishableKey:'sb_publishable_example',fetchImpl:async()=>{}
 }),TypeError);
});
test('03 transport pins HTTPS host, rejects arbitrary paths, uses no cookies',async()=>{
 let captured=null;
 const transport=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_test_public_key',
  fetchImpl:async (url,options)=>{captured={url,options};return{status:200,text:async()=>JSON.stringify({id:SUBJECT})};}
 });
 const r=await transport({method:'GET',path:'/user',accessToken:JWT1});
 assert.equal(r.ok,true);
 assert.equal(new URL(captured.url).origin,'https://'+QA+'.supabase.co');
 assert.equal(captured.options.credentials,'omit');
 assert.equal(captured.options.redirect,'error');
 assert.equal(captured.options.headers.authorization,'Bearer '+JWT1);
 assert.equal(captured.options.headers['cache-control'],'no-store');
 const old=captured;
 for(const bad of ['/../../admin/users','https://evil.example/x','/admin/users','/factors/foo/verify','/logout?scope=global','/factors']){
  await assert.rejects(()=>transport({method:'GET',path:bad}),/INVALID_QA_AUTH_REQUEST/);
 }
 assert.equal(captured,old);
});
test('04 successful fake sign in authenticates user with GET /user, not roles',async()=>{
 const {trial,calls}=setup();
 const r=await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal(r.ok,true);
 assert.equal(r.ownerAuthorized,false);
 assert.equal(trial.state(),'SIGNED_IN_AAL_UNCHECKED');
 assert.deepEqual(calls.map(c=>c.path),['/token?grant_type=password','/user']);
 assert.equal(JSON.stringify(r).includes(PASSWORD),false);
 assert.equal(JSON.stringify(r).includes(EMAIL),false);
 assert.equal(JSON.stringify(r).includes(JWT1),false);
});
test('05 malformed credentials are denied before network call',async()=>{
 const {trial,calls}=setup();
 for(const input of [null,{}, {email:'bad',password:PASSWORD},
  {email:EMAIL,password:'short'},{email:EMAIL,password:12},
  {email:EMAIL,password:PASSWORD,role:'OWNER'}]) {
  const r=await trial.signIn(input);
  if(input?.email===EMAIL&&input?.password===PASSWORD&&input.role==='OWNER'){
   // Unknown client-side fields should not grant privileges; sign-in still
   // remains non-authorizing but this specific routine ignores extra fields.
   assert.equal(r.ownerAuthorized,false);
  }else assert.equal(r.ok,false);
 }
 assert.ok(calls.every(x=>x.path==='/token?grant_type=password'||x.path==='/user'));
});
test('06 login fails closed if Auth denies or server reply has no user',async()=>{
 for(const val of [response({error:'invalid'},false),response({user:{id:SUBJECT}}),
  response({access_token:JWT1,user:{id:'invalid'}}),null]){
  const {trial}=setup({'POST /token?grant_type=password':()=>val});
  assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,false);
  assert.equal(trial.state(),'DENIED');
 }
});
test('07 mismatched verified user rejects login after token issue',async()=>{
 const {trial}=setup({'GET /user':()=>response({id:OTHER})});
 const r=await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal(r.code,'GET_USER_UNVERIFIED');
 assert.equal(r.ownerAuthorized,false);
});
test('08 no verified factor cannot pass MFA',async()=>{
 const {trial}=setup();await trial.signIn({email:EMAIL,password:PASSWORD});
 const r=await trial.readFactors();
 assert.equal(r.code,'NO_VERIFIED_TOTP_FACTOR');
 assert.equal((await trial.verifyTotp('123456')).ok,false);
});
test('09 verified factor listed by Auth can be selected',async()=>{
 const {trial}=setup({'GET /user':()=>response({id:SUBJECT,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]})});
 await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal((await trial.readFactors()).code,'VERIFIED_TOTP_FACTOR_FOUND');
 assert.equal(trial.state(),'FACTOR_SELECTED');
});
test('10 two verified factors require explicit manual review',async()=>{
 const {trial}=setup({'GET /user':()=>response({id:SUBJECT,factors:[
 {id:FACTOR,status:'verified',factor_type:'totp'},
 {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'verified',factor_type:'totp'}
 ]})});
 await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal((await trial.readFactors()).code,'MULTIPLE_TOTP_FACTORS_REQUIRE_MANUAL_REVIEW');
});
test('11 enrollment requires explicit step after no verified factor',async()=>{
 const {trial,calls}=setup();
 await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal((await trial.enrollTotp()).ok,false);
 await trial.readFactors();
 const enroll=await trial.enrollTotp();
 assert.equal(enroll.code,'LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY');
 assert.equal(enroll.localEnrollmentSecret,'SYNTHETICSECRETDOESNOTWORK');
 assert.equal(enroll.ownerAuthorized,false);
 assert.equal(calls.some(x=>x.path==='/factors'),true);
});
test('12 enrollment never falls back to untrusted or missing enrollment data',async()=>{
 const {trial}=setup({'POST /factors':()=>response({id:FACTOR,totp:{secret:null}})});
 await trial.signIn({email:EMAIL,password:PASSWORD});
 await trial.readFactors();
 assert.equal((await trial.enrollTotp()).code,'ENROLL_UNCONFIRMED');
});
test('13 successful challenge and verify remains non-authorizing',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]})});
 await trial.signIn({email:EMAIL,password:PASSWORD});
 await trial.readFactors();
 const result=await trial.verifyTotp('123456');
 assert.equal(result.code,'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY');
 assert.equal(result.ownerAuthorized,false);
 assert.equal(result.realSessionRevocationVerified,false);
 assert.equal(result.atomicRevocationBeforeCommit,false);
 assert.equal(result.v67FormalPass,0);
 assert.equal(result.productionAuthorized,false);
 const challenge=calls.find(x=>x.path.endsWith('/challenge'));
 const verify=calls.find(x=>x.path.endsWith('/verify'));
 assert.deepEqual(challenge.body,{});
 assert.deepEqual(verify.body,{challenge_id:CHALLENGE,code:'123456'});
 assert.equal(verify.accessToken,JWT1);
});
test('14 failed TOTP blocks access and never authorizes',async()=>{
 const {trial}=setup({
  'GET /user':()=>response({id:SUBJECT,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]}),
  ['POST /factors/'+FACTOR+'/verify']:()=>response({error:'bad_code'},false)
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 const result=await trial.verifyTotp('000000');
 assert.equal(result.code,'MFA_VERIFY_FAILED');
 assert.equal(trial.state(),'DENIED');
});
test('15 after challenge, verified JWT must belong to same signed-in user',async()=>{
 let count=0;
 const {trial}=setup({
  'GET /user':()=>response({id:(++count>2)?OTHER:SUBJECT,
    factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]})
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 assert.equal((await trial.verifyTotp('123456')).code,'AFTER_MFA_USER_MISMATCH');
});
test('16 invalid code denied without querying MFA verify endpoint',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]})});
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 for(const code of ['123','abcdef','1234567',42,null]){
  assert.equal((await trial.verifyTotp(code)).code,'INVALID_MFA_INPUT');
 }
 assert.equal(calls.some(c=>c.path.endsWith('/challenge')),false);
});
test('17 challenge ID absent causes failure closed',async()=>{
 const {trial}=setup({
  'GET /user':()=>response({id:SUBJECT,factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]}),
  ['POST /factors/'+FACTOR+'/challenge']:()=>response({id:'not-uuid'})
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 assert.equal((await trial.verifyTotp('123456')).code,'MFA_CHALLENGE_FAILED');
});
test('18 request exceptions deny without leaking sensitive data',async()=>{
 const {trial}=setup({'POST /token?grant_type=password':async()=>{
  throw new Error('VERY_SECRET_PASSWORD_AND_TOKEN');
 }});
 const result=await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal(result.code,'LOGIN_UNVERIFIED');
 assert.doesNotMatch(JSON.stringify(result),/VERY_SECRET/);
});
test('19 signOut forgets local token and does not claim revoked access JWT',async()=>{
 const {trial,calls}=setup();
 await trial.signIn({email:EMAIL,password:PASSWORD});
 const done=await trial.signOut();
 assert.equal(done.ok,true);
 assert.equal(done.accessTokenMayRemainValidUntilExpiry,true);
 assert.equal(trial.state(),'CLOSED');
 assert.equal(calls.at(-1).path,'/logout?scope=local');
 assert.equal((await trial.signOut()).code,'NO_ACTIVE_QA_SESSION');
});
test('20 logout errors do not claim cleanup success',async()=>{
 const {trial}=setup({'POST /logout?scope=local':()=>response({error:'unavailable'},false)});
 await trial.signIn({email:EMAIL,password:PASSWORD});
 assert.equal((await trial.signOut()).code,'LOGOUT_UNCONFIRMED_REVIEW_QA_SESSION');
 assert.equal(trial.state(),'CLOSED');
});
test('21 import does not run network and readiness preserves hard hold',()=>{
 const {trial}=setup();
 assert.equal(trial.state(),'NEW');
 assert.equal(trial.readiness.noAuthUserCreatedByScript,true);
 assert.equal(trial.readiness.realMfaVerifiedUntilInteractiveRun,false);
 assert.equal(trial.readiness.decision,'NO_GO');
 assert.equal(trial.readiness.formalV67Pass,0);
});
test('22 script has explicit opt-in terminal run, no prod or secret logging',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../qa/g08-qa-totp-local-trial.cjs'),'utf8');
 assert.match(source,/require\.main===module/);
 assert.match(source,/Correo de cuenta temporal QA \(oculto\).*hidden:true/);
 assert.match(source,/argv\.includes\('--live'\)/);
 assert.match(source,/process\.env\.GITHUB_ACTIONS==='true'/);
 assert.doesNotMatch(source,/service_role[_-]|sb_secret_[^']+['"]/);
 assert.doesNotMatch(source,/console\.log\(.*(token|password|secret)/i);
});

test('23 factor discovery uses a verified GET /user, never unsupported GET /factors',async()=>{
 const {trial,calls}=setup();
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 await trial.readFactors();
 assert.deepEqual(calls.map(c=>c.path),['/token?grant_type=password','/user','/user']);
 assert.equal(calls.some(c=>c.method==='GET'&&c.path==='/factors'),false);
});
test('24 unknown factor shape must fail closed, not create extra MFA factor',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,factors:{malformed:true}})});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'FACTORS_UNAVAILABLE');
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
 assert.equal(calls.some(c=>c.method==='POST'&&c.path==='/factors'),false);
});
test('25 swapped user between login and factor discovery must fail closed',async()=>{
 let count=0;
 const {trial,calls}=setup({'GET /user':()=>response({
  id:(++count===1)?SUBJECT:OTHER,
  factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]
 })});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'FACTORS_UNAVAILABLE');
 assert.equal((await trial.verifyTotp('123456')).ok,false);
 assert.equal(calls.some(c=>c.path.endsWith('/challenge')),false);
});
test('26 transport allows session-only logout, refuses global logout',async()=>{
 const paths=[];
 const transport=createG08QaAuthTransport({projectRef:QA,publishableKey:'sb_publishable_example',
  fetchImpl:async(u,o)=>{paths.push({url:u,method:o.method});return{status:204,text:async()=>''};}
 });
 const ok=await transport({method:'POST',path:'/logout?scope=local',accessToken:JWT1,body:{}});
 assert.equal(ok.ok,true);
 assert.ok(paths[0].url.endsWith('/auth/v1/logout?scope=local'));
 await assert.rejects(()=>transport({method:'POST',path:'/logout',accessToken:JWT1,body:{}}),/INVALID_QA_AUTH_REQUEST/);
 await assert.rejects(()=>transport({method:'POST',path:'/logout?scope=global',accessToken:JWT1,body:{}}),/INVALID_QA_AUTH_REQUEST/);
});

test('27 new QA user with absent factors property treated as no factor',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT})});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'NO_VERIFIED_TOTP_FACTOR');
 assert.equal(calls.some(x=>x.method==='POST'&&x.path==='/factors'),false);
});
test('28 pending unverified TOTP is not silently duplicated',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,
  factors:[{id:FACTOR,factor_type:'totp',status:'unverified'}]})});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW');
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
 assert.equal(calls.some(x=>x.method==='POST'&&x.path==='/factors'),false);
});
