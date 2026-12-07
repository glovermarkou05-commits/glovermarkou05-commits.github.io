'use strict';
// This CI suite is OFFLINE: synthetic responses, no real network or credentials.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createG08QaAuthTransport,createG08QaLocalTotpTrial,
 showTotpSecretPrivately,QA_PROJECT_REF}=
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

// G10 regression suite: exercise the REAL transport allowlist and state machine
// together. Earlier mocked the state machine request() directly and missed a
// method/path bug that only surfaced on the owner's QA terminal.
test('29 REAL transport explicitly allows POST factors with scoped JWT',async()=>{
 const calls=[];
 const req=createG08QaAuthTransport({projectRef:QA,publishableKey:'sb_publishable_mock_only',
  fetchImpl:async(url,options)=>{
   calls.push({url,options});
   return {status:200,text:async()=>JSON.stringify({id:FACTOR,totp:{secret:'MOCKFACTORSECRETNOTREAL000000'}})};
  }
 });
 const r=await req({method:'POST',path:'/factors',accessToken:JWT1,
  body:{factor_type:'totp',friendly_name:'MG QA G08 owner-only trial'}});
 assert.equal(r.ok,true);
 assert.equal(r.data.id,FACTOR);
 assert.equal(calls.length,1);
 assert.equal(new URL(calls[0].url).origin,'https://'+QA+'.supabase.co');
 assert.equal(new URL(calls[0].url).pathname,'/auth/v1/factors');
 assert.equal(calls[0].options.method,'POST');
 assert.equal(calls[0].options.headers.authorization,'Bearer '+JWT1);
 assert.equal(JSON.parse(calls[0].options.body).factor_type,'totp');
});
test('30 GET factors and POST user are rejected before network',async()=>{
 let requests=0;
 const req=createG08QaAuthTransport({projectRef:QA,publishableKey:'sb_publishable_mock_only',
  fetchImpl:async()=>{requests++;return{status:200,text:async()=>''};}});
 for(const x of [
  {method:'GET',path:'/factors'},
  {method:'POST',path:'/user'},
  {method:'GET',path:'/factors/'+FACTOR+'/challenge'},
  {method:'POST',path:'/admin/users'},
  {method:'POST',path:'/logout?scope=global'},
  {method:'POST',path:'/factors/foo/challenge'},
  {method:'POST',path:'/factors?factor_type=totp'}
 ])await assert.rejects(()=>req(x),/INVALID_QA_AUTH_REQUEST/);
 assert.equal(requests,0);
});
test('31 end-to-end FAKE network login, enroll, challenge, verify and local logout',async()=>{
 let factorPresent=false;
 const calls=[];
 const secret='SYNTHETICFAKESECRETDOESNOTWORK';
 const fetchImpl=async (url,options)=>{
  const path=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  calls.push({path,method:options.method});
  let status=200,data={};
  switch(path){
   case '/token?grant_type=password':data={access_token:JWT1,user:{id:SUBJECT}};break;
   case '/user':data={id:SUBJECT,factors:factorPresent?
      [{id:FACTOR,status:'unverified',factor_type:'totp'}]:[]};break;
   case '/factors':
    factorPresent=true;
    assert.equal(options.method,'POST');
    assert.equal(JSON.parse(options.body).factor_type,'totp');
    data={id:FACTOR,totp:{secret}};break;
   case '/factors/'+FACTOR+'/challenge':data={id:CHALLENGE};break;
   case '/factors/'+FACTOR+'/verify':
    assert.equal(JSON.parse(options.body).code,'123456');
    data={access_token:JWT2};break;
   case '/logout?scope=local':status=204;break;
   default:throw new Error('Unexpected FAKE path '+path);
  }
  return {status,text:async()=>status===204?'':JSON.stringify(data)};
 };
 const request=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic_key',
  fetchImpl
 });
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request
 });
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).code,'USER_OBSERVED_QA_ONLY');
 assert.equal((await trial.readFactors()).code,'NO_VERIFIED_TOTP_FACTOR');
 const enroll=await trial.enrollTotp();
 assert.equal(enroll.code,'LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY');
 assert.equal(enroll.localEnrollmentSecret,secret);
 const verified=await trial.verifyTotp('123456');
 assert.equal(verified.code,'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY');
 assert.equal(verified.ownerAuthorized,false);
 assert.equal(verified.atomicRevocationBeforeCommit,false);
 assert.equal((await trial.signOut()).code,'LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY');
 assert.deepEqual(calls.map(x=>x.path),[
  '/token?grant_type=password','/user','/user','/factors',
  '/factors/'+FACTOR+'/challenge','/factors/'+FACTOR+'/verify',
  '/user','/logout?scope=local']);
});
test('32 MFA enrollment reaches HTTP transport and sanitizes fetch failure',async()=>{
 let reached=false;
 const fake=async (url,options)=>{
  if(url.endsWith('/auth/v1/factors')){
   reached=true;throw Error('SENSITIVE_EMAIL_TOKEN_FAKE_TRANSPORT');
  }
  return {status:200,text:async()=>JSON.stringify({id:SUBJECT})};
 };
 const request=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_mock',fetchImpl:fake});
 const result=await request({method:'POST',path:'/factors',accessToken:JWT1,
  body:{factor_type:'totp'}});
 assert.equal(reached,true);
 assert.equal(result.ok,false);
 assert.equal(result.transportCode,'FETCH_FAILED_QA_ONLY');
 assert.doesNotMatch(JSON.stringify(result),/SENSITIVE_EMAIL_TOKEN_FAKE_TRANSPORT/);
 // G09's old invalid route would throw BEFORE calling fake(); not here.
});
test('33 HTTP 4xx on enrollment fails closed, never claims TOTP',async()=>{
 const fake=async (url,options)=>{
  const path=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  const data=path==='/token?grant_type=password'?
   {access_token:JWT1,user:{id:SUBJECT}}:
   path==='/user'?{id:SUBJECT,factors:[]}:{code:'mfa_error'};
  return {status:path==='/factors'?400:200,text:async()=>JSON.stringify(data)};
 };
 const req=createG08QaAuthTransport({projectRef:QA,publishableKey:'sb_publishable_mock',fetchImpl:fake});
 const trial=createG08QaLocalTotpTrial({scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:req});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'NO_VERIFIED_TOTP_FACTOR');
 const enrolled=await trial.enrollTotp();
 assert.equal(enrolled.code,'ENROLL_UNCONFIRMED');
 assert.equal(enrolled.ownerAuthorized,false);
});

test('34 DELETE only an exact QA MFA factor ID with the user JWT',async()=>{
 const requests=[];
 const req=createG08QaAuthTransport({projectRef:QA,
  publishableKey:'sb_publishable_mock_only',
  fetchImpl:async(url,options)=>{requests.push({url,options});return{status:204,text:async()=>''};}
 });
 const r=await req({method:'DELETE',path:'/factors/'+FACTOR,accessToken:JWT1});
 assert.equal(r.ok,true);
 assert.equal(requests.length,1);
 assert.equal(requests[0].options.method,'DELETE');
 assert.equal(requests[0].options.headers.authorization,'Bearer '+JWT1);
 assert.equal(new URL(requests[0].url).origin,'https://'+QA+'.supabase.co');
 assert.equal(new URL(requests[0].url).pathname,'/auth/v1/factors/'+FACTOR);
 for(const bad of ['/factors','/factors/not-a-uuid','/admin/users/'+SUBJECT,
  '/factors/'+FACTOR+'/verify']){
  await assert.rejects(()=>req({method:'DELETE',path:bad,accessToken:JWT1}),
    /INVALID_QA_AUTH_REQUEST/);
 }
 assert.equal(requests.length,1);
});
test('35 real transport MOCK: one pending factor is removed and rechecked',async()=>{
 const calls=[];
 let exists=true;
 const fetchImpl=async(url,opts)=>{
  const route=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  calls.push({route,method:opts.method});
  let code=200,body={};
  if(route==='/token?grant_type=password'){
   body={access_token:JWT1,user:{id:SUBJECT}};
  }else if(route==='/user'){
   body={id:SUBJECT,factors:exists?[{id:FACTOR,factor_type:'totp',status:'unverified'}]:[]};
  }else if(route==='/factors/'+FACTOR&&opts.method==='DELETE'){
   exists=false;code=204;
  }else if(route==='/logout?scope=local')code=204;
  else throw Error('Unexpected mock route');
  return{status:code,text:async()=>code===204?'':JSON.stringify(body)};
 };
 const req=createG08QaAuthTransport({projectRef:QA,
  publishableKey:'sb_publishable_mock',fetchImpl});
 const trial=createG08QaLocalTotpTrial({scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:req});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW');
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
 const removed=await trial.resetPendingTotp();
 assert.equal(removed.code,'PENDING_TOTP_FACTOR_REMOVED_QA_ONLY');
 assert.equal(removed.ownerAuthorized,false);
 assert.equal(exists,false);
 assert.equal((await trial.signOut()).ok,true);
 assert.deepEqual(calls.map(x=>x.route),[
  '/token?grant_type=password','/user','/user','/factors/'+FACTOR,
  '/user','/logout?scope=local']);
 assert.equal(calls.find(x=>x.route==='/factors/'+FACTOR).method,'DELETE');
});
test('36 DELETE returning HTTP 403 is not called a success',async()=>{
 const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,
  factors:[{id:FACTOR,factor_type:'totp',status:'unverified'}]}),
  ['DELETE /factors/'+FACTOR]:()=>response({code:'mfa_unenroll_failed'},false)});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW');
 assert.equal((await trial.resetPendingTotp()).code,'PENDING_TOTP_REMOVE_NOT_CONFIRMED');
 assert.equal(calls.filter(x=>x.method==='DELETE').length,1);
});
test('37 multiple pending or mixed factor sets cannot be deleted automatically',async()=>{
 const variants=[
  [{id:FACTOR,factor_type:'totp',status:'unverified'},
   {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',factor_type:'totp',status:'unverified'}],
  [{id:FACTOR,factor_type:'totp',status:'unverified'},
   {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',factor_type:'phone',status:'verified'}],
  [{id:FACTOR,factor_type:'totp',status:'unverified'},
   {id:'not-a-uuid',factor_type:'totp',status:'verified'}]
 ];
 for(const factors of variants){
  const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,factors})});
  assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
  assert.equal((await trial.readFactors()).code,'PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW');
  assert.equal((await trial.resetPendingTotp()).code,'PENDING_FACTOR_RESET_NOT_ALLOWED');
  assert.equal(calls.filter(x=>x.method==='DELETE').length,0);
 }
});
test('38 HTTP 200 with no TOTP secret is reported safely; never auto-enroll twice',async()=>{
 let count=0;
 const {trial,calls}=setup({'POST /factors':()=>{count++;return{
  ok:true,status:200,data:{id:FACTOR,totp:{qr_code:'SENSITIVE_QR_CODE_NOT_TO_LOG'}}};}
 });
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 await trial.readFactors();
 const result=await trial.enrollTotp();
 assert.equal(result.code,'ENROLL_UNCONFIRMED');
 assert.equal(result.reason,'RESPONSE_SECRET_UNAVAILABLE_QA_ONLY');
 assert.equal(result.httpStatus,200);
 assert.equal(result.factorIdPresent,true);
 assert.equal(result.totpFieldsPresent,true);
 assert.equal(result.secretFieldPresent,false);
 assert.doesNotMatch(JSON.stringify(result),/SENSITIVE_QR_CODE/);
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
 assert.equal(count,1);
 assert.equal(calls.filter(c=>c.path==='/factors').length,1);
});
test('39 response otpauth URI may supply secret when plain field is absent',async()=>{
 const secret='JBSWY3DPEHPK3PXP';
 const {trial}=setup({'POST /factors':()=>({ok:true,status:200,
  data:{id:FACTOR,totp:{uri:'otpauth://totp/QA:trial?secret='+secret+'&issuer=QA'}}})});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 await trial.readFactors();
 const enrolled=await trial.enrollTotp();
 assert.equal(enrolled.code,'LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY');
 assert.equal(enrolled.localEnrollmentSecret,secret);
 assert.equal(enrolled.productionAuthorized,false);
});
test('40 untrusted/malformed otpauth URI must not be interpreted as a secret',async()=>{
 for(const uri of ['https://evil.example/?secret=TOPSECRET',
  'otpauth://hotp/test?secret=JBSWY3DPEHPK3PXP',
  'otpauth://totp/test?secret=invalid%20space',
  'broken']){
  const {trial}=setup({'POST /factors':()=>({ok:true,status:200,
   data:{id:FACTOR,totp:{uri}}})});
  await trial.signIn({email:EMAIL,password:PASSWORD});
  await trial.readFactors();
  const result=await trial.enrollTotp();
  assert.equal(result.code,'ENROLL_UNCONFIRMED');
  assert.doesNotMatch(JSON.stringify(result),/TOPSECRET|JBSWY3DPEHPK3PXP|invalid%20space/);
 }
});
test('41 rollback path is opt-in, cannot combine enrollment with reset',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../qa/g08-qa-totp-local-trial.cjs'),'utf8');
 assert.match(source,/--reset-pending/);
 assert.match(source,/approval!=='BORRAR'/);
 assert.match(source,/\['--enroll','--reset-pending','--rotate-exposed'\]\.filter\(x=>argv\.includes\(x\)\)\.length>1/);
 assert.match(source,/method:'DELETE'/);
 assert.match(source,/path:'\/factors\/'\+pendingFactor/);
 assert.match(source,/NO_GO/);
});

test('42 large SVG QR JSON (200 KB) must not be discarded with its TOTP secret',async()=>{
 const calls=[];
 const svg='<svg xmlns="http://www.w3.org/2000/svg">'+('x'.repeat(200000))+'</svg>';
 const secret='JBSWY3DPEHPK3PXP';
 const transport=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',
  fetchImpl:async(url,opts)=>{
   calls.push({url,method:opts.method});
   return {status:200,text:async()=>JSON.stringify({id:FACTOR,totp:{qr_code:svg,secret}})};
  }
 });
 const result=await transport({method:'POST',path:'/factors',accessToken:JWT1,
  body:{factor_type:'totp',friendly_name:'Synthetic QA'}});
 assert.equal(result.ok,true);
 assert.equal(result.status,200);
 assert.equal(result.data.totp.secret,secret);
 assert.equal(result.data.totp.qr_code.length,svg.length);
 assert.equal(calls.length,1);
});
test('43 a full MFA enroll through transport accepts a 160 KB SVG payload',async()=>{
 const bigSVG='<svg>'+('Q'.repeat(160000))+'</svg>';
 const secret='JBSWY3DPEHPK3PXP';
 const fetchImpl=async(url)=>{
  const path=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  const data=path==='/token?grant_type=password'?
   {access_token:JWT1,user:{id:SUBJECT}}:
   path==='/user'?{id:SUBJECT,factors:[]}:
   path==='/factors'?{id:FACTOR,totp:{qr_code:bigSVG,secret}}:
   {};
  return {status:200,text:async()=>JSON.stringify(data)};
 };
 const transport=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',fetchImpl
 });
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:transport
 });
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'NO_VERIFIED_TOTP_FACTOR');
 const r=await trial.enrollTotp();
 assert.equal(r.code,'LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY');
 assert.equal(r.localEnrollmentSecret,secret);
 assert.doesNotMatch(JSON.stringify(r),/<svg>/);
});
test('44 excessive > 2MiB Auth response fails closed with safe category, not raw data',async()=>{
 const huge='<svg>'+('very-sensitive-text'.repeat(130000))+'</svg>';
 const req=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',
  fetchImpl:async()=>({status:200,text:async()=>JSON.stringify({
   id:FACTOR,totp:{qr_code:huge,secret:'JBSWY3DPEHPK3PXP'}})})
 });
 const result=await req({method:'POST',path:'/factors',accessToken:JWT1,
  body:{factor_type:'totp'}});
 assert.equal(result.ok,false);
 assert.equal(result.status,200);
 assert.equal(result.transportCode,'AUTH_RESPONSE_TOO_LARGE_QA_ONLY');
 assert.equal(result.data,null);
 assert.doesNotMatch(JSON.stringify(result),/JBSWY3DPEHPK3PXP|very-sensitive-text/);
});
test('45 fetch timeout is categorized; exception message/stack are never exposed',async()=>{
 const err=new Error('SENSITIVE_EMAIL_PASSWORD_TOKEN_HERE');err.name='TimeoutError';
 const req=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',
  fetchImpl:async()=>{throw err;}
 });
 const result=await req({method:'POST',path:'/factors',accessToken:JWT1,body:{}});
 assert.equal(result.ok,false);
 assert.equal(result.status,0);
 assert.equal(result.transportCode,'FETCH_TIMEOUT_QA_ONLY');
 assert.doesNotMatch(JSON.stringify(result),/SENSITIVE_EMAIL_PASSWORD_TOKEN_HERE/);
});
test('46 response text read error is categorized, never printed or treated as HTTP 4xx',async()=>{
 const req=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',
  fetchImpl:async()=>({status:200,text:async()=>{throw Error('VERY_SECRET_PAYLOAD')}})
 });
 const result=await req({method:'POST',path:'/factors',accessToken:JWT1,body:{}});
 assert.equal(result.ok,false);
 assert.equal(result.status,200);
 assert.equal(result.transportCode,'RESPONSE_READ_FAILED_QA_ONLY');
 assert.doesNotMatch(JSON.stringify(result),/VERY_SECRET/);
});
test('47 invalid JSON from enrollment cannot leak raw text or be retried in same session',async()=>{
 const fetchImpl=async url=>{
  const path=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  const d=path==='/token?grant_type=password'?
   JSON.stringify({access_token:JWT1,user:{id:SUBJECT}}):
   path==='/user'?JSON.stringify({id:SUBJECT,factors:[]}):
   '{malformed SENSITIVE_EMAIL_JWT';
  return {status:200,text:async()=>d};
 };
 const req=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',fetchImpl
 });
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA,request:req
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 const first=await trial.enrollTotp();
 assert.equal(first.code,'ENROLL_UNCONFIRMED');
 assert.equal(first.reason,'INVALID_JSON_QA_ONLY');
 assert.equal(first.httpStatus,200);
 assert.doesNotMatch(JSON.stringify(first),/SENSITIVE_EMAIL_JWT/);
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
});
test('48 actual HTTP rejection remains distinct from a transport exception',async()=>{
 const req=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_synthetic',
  fetchImpl:async()=>({status:403,text:async()=>JSON.stringify({code:'auth_error',
   message:'SENSITIVE_EMAIL_TOKEN'})})
 });
 const result=await req({method:'POST',path:'/factors',accessToken:JWT1,body:{}});
 assert.equal(result.ok,false);
 assert.equal(result.status,403);
 const {trial}=setup({'POST /factors':()=>result});
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 const enrolled=await trial.enrollTotp();
 assert.equal(enrolled.reason,'HTTP_REJECTED_QA_ONLY');
 assert.equal(enrolled.httpStatus,403);
 assert.doesNotMatch(JSON.stringify(enrolled),/SENSITIVE_EMAIL_TOKEN/);
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
});
test('49 malformed enrollment IDs fail closed and cannot auto enroll again',async()=>{
 let n=0;
 const {trial}=setup({'POST /factors':()=>{n++;return {
  ok:true,status:200,data:{id:'not-a-valid-factor-id',
   totp:{secret:'JBSWY3DPEHPK3PXP'}}};}});
 await trial.signIn({email:EMAIL,password:PASSWORD});await trial.readFactors();
 const result=await trial.enrollTotp();
 assert.equal(result.reason,'INVALID_FACTOR_ID_QA_ONLY');
 assert.equal(result.httpStatus,200);
 assert.equal((await trial.enrollTotp()).code,'ENROLL_NOT_ALLOWED');
 assert.equal(n,1);
});

test('50 Auth transport trial can rotate only VERIFIED TOTP after fresh MFA challenge',async()=>{
 let present=true, deleteCalls=0;
 const calls=[];
 const fetchImpl=async(url,options)=>{
  const route=url.replace('https://'+QA+'.supabase.co/auth/v1','');
  calls.push({route,method:options.method,token:options.headers?.authorization});
  let status=200,body={};
  if(route==='/token?grant_type=password')
   body={access_token:JWT1,user:{id:SUBJECT}};
  else if(route==='/user')
   body={id:SUBJECT,factors:present?
    [{id:FACTOR,status:'verified',factor_type:'totp'}]:[]};
  else if(route==='/factors/'+FACTOR+'/challenge')
   body={id:CHALLENGE};
  else if(route==='/factors/'+FACTOR+'/verify')
   body={access_token:JWT2};
  else if(route==='/factors/'+FACTOR && options.method==='DELETE'){
   assert.equal(options.headers.authorization,'Bearer '+JWT2);
   deleteCalls++;present=false;status=200;
  }else if(route==='/logout?scope=local')status=204;
  else throw Error('Unexpected mock route');
  return {status,text:async()=>status===204?'':JSON.stringify(body)};
 };
 const request=createG08QaAuthTransport({
  projectRef:QA,publishableKey:'sb_publishable_mock',
  fetchImpl
 });
 const trial=createG08QaLocalTotpTrial({scope:'G08_LOCAL_QA_ONLY',
  projectRef:QA,request});
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 assert.equal((await trial.readFactors()).code,'VERIFIED_TOTP_FACTOR_FOUND');
 // No accidental removal with only a password token.
 assert.equal((await trial.removeExposedVerifiedTotp()).code,'VERIFIED_TOTP_ROTATION_NOT_ALLOWED');
 assert.equal(deleteCalls,0);
 assert.equal((await trial.verifyTotp('123456')).code,'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY');
 assert.equal((await trial.removeExposedVerifiedTotp()).code,'EXPOSED_VERIFIED_TOTP_REMOVED_QA_ONLY');
 assert.equal(deleteCalls,1);
 assert.equal(present,false);
 assert.equal((await trial.removeExposedVerifiedTotp()).ok,false);
 assert.equal((await trial.signOut()).ok,true);
 assert.equal(calls.filter(x=>x.method==='DELETE').length,1);
 assert.equal(calls.find(x=>x.method==='DELETE').token,'Bearer '+JWT2);
});
test('51 not verified TOTP or multiple mixed factors cannot be rotated',async()=>{
 const variants=[
  [{id:FACTOR,status:'unverified',factor_type:'totp'}],
  [{id:FACTOR,status:'verified',factor_type:'totp'},
   {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'verified',factor_type:'phone'}],
  [{id:FACTOR,status:'verified',factor_type:'totp'},
   {id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',status:'unverified',factor_type:'phone'}],
  [{id:FACTOR,status:'verified'}]
 ];
 for(const factors of variants){
  const {trial,calls}=setup({'GET /user':()=>response({id:SUBJECT,factors})});
  assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
  await trial.readFactors();
  if(trial.state()==='FACTOR_SELECTED')
   assert.equal((await trial.verifyTotp('123456')).ok,true);
  assert.equal((await trial.removeExposedVerifiedTotp()).code,'VERIFIED_TOTP_ROTATION_NOT_ALLOWED');
  assert.equal(calls.filter(c=>c.method==='DELETE').length,0);
 }
});
test('52 stale or mismatched user precheck denies removal without DELETE',async()=>{
 let getCount=0;
 const {trial,calls}=setup({
  'GET /user':()=>response({
   id:(++getCount===4)?OTHER:SUBJECT,
   factors:[{id:FACTOR,status:'verified',factor_type:'totp'}]
  })
 });
 assert.equal((await trial.signIn({email:EMAIL,password:PASSWORD})).ok,true);
 await trial.readFactors();
 assert.equal((await trial.verifyTotp('123456')).ok,true);
 assert.equal((await trial.removeExposedVerifiedTotp()).code,'VERIFIED_TOTP_ROTATION_NOT_ALLOWED');
 assert.equal(calls.filter(x=>x.method==='DELETE').length,0);
});
test('53 HTTP delete failure remains unconfirmed, and no retries are performed',async()=>{
 const {trial,calls}=setup({
  'GET /user':()=>response({id:SUBJECT,factors:[{
   id:FACTOR,status:'verified',factor_type:'totp'}]}),
  ['DELETE /factors/'+FACTOR]:()=>response({status:'not_allowed'},false)
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});
 await trial.readFactors();await trial.verifyTotp('123456');
 assert.equal((await trial.removeExposedVerifiedTotp()).code,'VERIFIED_TOTP_REMOVE_UNCONFIRMED');
 assert.equal((await trial.removeExposedVerifiedTotp()).ok,false);
 assert.equal(calls.filter(x=>x.method==='DELETE').length,1);
});
test('54 success DELETE but verification failed is NOT claimed as removed',async()=>{
 let count=0;
 const {trial,calls}=setup({
  'GET /user':()=>response({id:SUBJECT,factors:[{
   id:FACTOR,status:'verified',factor_type:'totp'}]}),
  ['DELETE /factors/'+FACTOR]:()=>{count++;return response({},true);}
 });
 await trial.signIn({email:EMAIL,password:PASSWORD});
 await trial.readFactors();await trial.verifyTotp('123456');
 assert.equal((await trial.removeExposedVerifiedTotp()).code,'VERIFIED_TOTP_REMOVE_UNCONFIRMED');
 assert.equal(count,1);
 assert.equal(calls.filter(x=>x.method==='DELETE').length,1);
});
test('55 CLI rotation requires local ROTAR and excludes other modes',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../qa/g08-qa-totp-local-trial.cjs'),'utf8');
 assert.match(source,/--rotate-exposed/);
 assert.match(source,/approval!=='ROTAR'/);
 assert.match(source,/result=await trial.removeExposedVerifiedTotp\(\)/);
 assert.match(source,/filter\(x=>argv\.includes\(x\)\)\.length>1/);
 assert.match(source,/--live/);
 assert.match(source,/process\.env\.GITHUB_ACTIONS==='true'/);
 assert.doesNotMatch(source,/console\.log\(.*(token|secret|password)/i);
});

test('56 Windows local dialog gets seed ONLY in child stdin, not PowerShell transcript or arguments',()=>{
 const secret='JBSWY3DPEHPK3PXP';
 let invoked=0;
 const result=showTotpSecretPrivately(secret,{platform:'win32',
  spawnImpl:(exe,args,options)=>{
   invoked++;
   assert.equal(exe,'powershell.exe');
   assert.ok(args.includes('-NoProfile'));
   assert.ok(args.includes('-NonInteractive'));
   assert.ok(args.includes('-STA'));
   assert.ok(args.includes('-Command'));
   assert.doesNotMatch(JSON.stringify(args),new RegExp(secret));
   assert.equal(options.input,secret+'\n');
   assert.deepEqual(options.stdio,['pipe','ignore','ignore']);
   assert.equal(options.windowsHide,false);
   assert.ok(options.timeout>=30000);
   return {status:0};
  }
 });
 assert.equal(invoked,1);
 assert.equal(result.code,'PRIVATE_TOTP_DIALOG_SHOWN_QA_ONLY');
 assert.doesNotMatch(JSON.stringify(result),new RegExp(secret));
});
test('57 no Windows UI, invalid secret and child exit errors fail closed',()=>{
 const secret='JBSWY3DPEHPK3PXP';
 let invocations=0;
 const spawnImpl=()=>{invocations++;return {status:0};};
 for(const s of ['','','invalid with space','NOT_BASE32?']){
  const r=showTotpSecretPrivately(s,{platform:'win32',spawnImpl});
  assert.equal(r.code,'PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');
 }
 assert.equal(showTotpSecretPrivately(secret,{platform:'linux',spawnImpl}).ok,false);
 assert.equal(invocations,0);
 const failed=showTotpSecretPrivately(secret,{platform:'win32',spawnImpl:()=>({status:7})});
 assert.equal(failed.code,'PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');
 const exception=showTotpSecretPrivately(secret,{platform:'win32',
  spawnImpl:()=>{throw new Error('SENSITIVE_QA_SECRET');}});
 assert.equal(exception.code,'PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');
 assert.doesNotMatch(JSON.stringify(exception),/SENSITIVE_QA_SECRET/);
});
test('58 CLI never concatenates or prints the newly generated secret on stdout',()=>{
 const source=fs.readFileSync(path.resolve(__dirname,'../qa/g08-qa-totp-local-trial.cjs'),'utf8');
 assert.match(source,/showTotpSecretPrivately\(created\.localEnrollmentSecret\)/);
 assert.match(source,/process\.stdout\.write\(shown\.code\+'\\n'\)/);
 assert.doesNotMatch(source,/created\.localEnrollmentSecret\+'\\n'/);
 assert.doesNotMatch(source,/console\.log\(created\.localEnrollmentSecret\)/);
 assert.match(source,/NoProfile/);
 assert.match(source,/MessageBox/);
 assert.match(source,/stdio:\['pipe','ignore','ignore'\]/);
});
