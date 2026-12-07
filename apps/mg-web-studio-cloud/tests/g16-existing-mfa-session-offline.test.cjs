'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {createG16QaExistingFactorProbe,getPinnedJwks,QA_REF}=
 require('../qa/g16-qa-aal2-existing-factor-live.cjs');
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FACTOR='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CHALLENGE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SESSION='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const NOW=2000000000;
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const key={...pair.publicKey.export({format:'jwk'}),alg:'ES256',kid:'qa',use:'sig'};
const data=Buffer.from(JSON.stringify({alg:'ES256',kid:'qa'})).toString('base64url')+'.'+
 Buffer.from(JSON.stringify({iss:'https://'+QA_REF+'.supabase.co/auth/v1',
  sub:USER,aud:'authenticated',role:'authenticated',session_id:SESSION,
  aal:'aal2',iat:NOW-90,exp:NOW+600})).toString('base64url');
const JWT=data+'.'+sign('sha256',Buffer.from(data),
 {key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
function setup(overrides={}){
 const events=[],requests=[];
 let reads=0;
 const factorRows=overrides.factors===undefined?
  [{id:FACTOR,status:'verified',factor_type:'totp'}]:overrides.factors;
 const route={
  'POST /token?grant_type=password':()=>({ok:true,data:{user:{id:USER},access_token:'x'.repeat(85)}}),
  'GET /user':()=>({ok:true,data:{id:USER,factors:factorRows}}),
  ['POST /factors/'+FACTOR+'/challenge']:()=>({ok:true,data:{id:CHALLENGE}}),
  ['POST /factors/'+FACTOR+'/verify']:()=>({ok:true,data:{access_token:JWT}}),
  'POST /logout?scope=local':()=>({ok:true}),
  ...(overrides.routes||{})
 };
 const probe=createG16QaExistingFactorProbe({
  scope:'G16_QA_EXISTING_TOTP_OBSERVATION_ONLY',projectRef:QA_REF,
  request:async req=>{
   requests.push(req);
   const f=route[req.method+' '+req.path];
   const reply=f?f(req):null;
   if(req.path==='/token?grant_type=password'){
    assert.equal(reply?.ok,true);
    assert.equal(typeof reply?.data?.access_token,'string');
    assert.equal(reply?.data?.user?.id,USER);
    assert.match(reply.data.user.id,/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
   }
   return reply;
  },
  readTotp:async()=>{reads++;return '123456';},
  getJwks:async()=>({keys:[key]}),
  nowSec:()=>NOW,onCode:code=>events.push(code)
 });
 return {probe,events,requests,get otpReads(){return reads}};
}
const credentials={email:'qa@example.invalid',password:'local-only-test-password'};
test('07 existing TOTP live-style flow gives QA result and closes session',async()=>{
 const {probe,events,requests,otpReads}=setup();
 const out=await probe.run(credentials);
 assert.equal(out.code,'JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY', 'status='+String(typeof out==='string'?out:out.code)+' routes='+requests.map(r=>r.method+' '+r.path).join(','));
 assert.equal(out.jwtSignatureVerified,true);
 assert.equal(out.productionAuthorized,false);
 assert.equal(out.v98TrustedAssuranceEstablished,false);
 assert.deepEqual(events,[
  'USER_OBSERVED_QA_ONLY','VERIFIED_TOTP_FACTOR_FOUND_QA_ONLY',
  'AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY',
  'JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY',
  'LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY'
 ]);
 assert.equal(requests.filter(x=>x.path==='/logout?scope=local').length,1);
 assert.equal(requests.filter(x=>x.path==='/factors/'+FACTOR+'/verify').length,1);
 assert.doesNotMatch(JSON.stringify(events),/qa@example\.invalid|local-only-test-password/);
});
test('08 pending, absent and multiple factors refuse OTP challenge',async()=>{
 const rows=[
  [],
  [{id:FACTOR,status:'unverified',factor_type:'totp'}],
  [{id:FACTOR,status:'verified',factor_type:'totp'},
   {id:USER,status:'verified',factor_type:'totp'}]
 ];
 for(const factors of rows){
  const x=setup({factors});
  const out=await x.probe.run(credentials);
  assert.equal(out,'EXACTLY_ONE_VERIFIED_TOTP_REQUIRED_QA_ONLY', 'actual='+String(out)+' routes='+x.requests.map(r=>r.method+' '+r.path).join(','));
  assert.equal(x.otpReads,0);
  assert.equal(x.requests.filter(y=>y.path.endsWith('/challenge')).length,0);
  assert.equal(x.requests.filter(y=>y.path==='/logout?scope=local').length,1);
 }
});
test('09 rejected challenge or verify fails closed and logs no response payload',async()=>{
 for(const routePatch of [
  {['POST /factors/'+FACTOR+'/challenge']:()=>({ok:false,status:422,data:{}})},
  {['POST /factors/'+FACTOR+'/verify']:()=>({ok:false,status:422,data:{}})}
 ]){
  const x=setup({routes:routePatch});const out=await x.probe.run(credentials);
  assert.ok(['MFA_CHALLENGE_FAILED_QA_ONLY','MFA_VERIFY_FAILED_QA_ONLY'].includes(out));
  assert.equal(x.requests.filter(y=>y.path==='/logout?scope=local').length,1);
  assert.equal(x.events.filter(y=>y.startsWith('JWT_')).length,0);
 }
});
test('10 pinned JWKS read must not carry bearer token or other account data',async()=>{
 const requests=[];
 const jwk=await getPinnedJwks(async(url,opts)=>{
  requests.push({url,opts});
  return {status:200,text:async()=>JSON.stringify({keys:[key]})};
 });
 assert.deepEqual(jwk,{keys:[key]});
 assert.equal(requests.length,1);
 assert.equal(requests[0].url,
  'https://'+QA_REF+'.supabase.co/auth/v1/.well-known/jwks.json');
 assert.equal(requests[0].opts.method,'GET');
 assert.equal(requests[0].opts.headers.authorization,undefined);
 assert.equal(requests[0].opts.credentials,'omit');
});
test('11 malformed or unavailable JWKS never grants signature verified',async()=>{
 for(const fetchFn of [
  async()=>({status:404,text:async()=>''}),
  async()=>({status:200,text:async()=>'{invalid'}),
  async()=>{throw Error('test-failure');}
 ]){
  assert.equal(await getPinnedJwks(fetchFn),null);
 }
});
