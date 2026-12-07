'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {inspectG16SignedAal2Jwt,ISSUER}=require('../server/g16-qa-aal2-jwt-observation.cjs');
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const NOW=2000000000;
const ec=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const rsa=generateKeyPairSync('rsa',{modulusLength:2048});
function makeToken(alg='ES256',patch={},pair=ec){
 const header={alg,kid:'qa-test-01',typ:'JWT'};
 const body={iss:ISSUER,aud:'authenticated',sub:USER,role:'authenticated',
  aal:'aal2',session_id:SESSION,iat:NOW-90,exp:NOW+600,...patch};
 const data=Buffer.from(JSON.stringify(header)).toString('base64url')+'.'+
  Buffer.from(JSON.stringify(body)).toString('base64url');
 const raw=sign('sha256',Buffer.from(data),alg==='ES256'?
  {key:pair.privateKey,dsaEncoding:'ieee-p1363'}:pair.privateKey);
 return data+'.'+raw.toString('base64url');
}
function keys(pair=ec,alg='ES256'){
 return {keys:[{...pair.publicKey.export({format:'jwk'}),kid:'qa-test-01',alg,use:'sig'}]};
}
function check(token=makeToken(),jwks=keys(),nowSec=NOW){
 return inspectG16SignedAal2Jwt({jwt:token,expectedSubject:USER,jwks,nowSec});
}
test('01 ES256 signature and AAL2 matches QA subject, but is NOT V98',()=>{
 const o=check();
 assert.equal(o.code,'JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY');
 assert.equal(o.ok,true);
 assert.equal(o.productionAuthorized,false);
 assert.equal(o.v98TrustedAssuranceEstablished,false);
 assert.equal(o.sessionActiveChecked,false);
 assert.equal(o.organizationOwnerVerified,false);
 assert.equal(o.revocationAtomic,false);
});
test('02 RS256 signature works under its own public JWK',()=>{
 assert.equal(check(makeToken('RS256',{},rsa),keys(rsa,'RS256')).ok,true);
});
test('03 mutation after signing is denied',()=>{
 const pieces=makeToken().split('.');
 const body=JSON.parse(Buffer.from(pieces[1],'base64url').toString('utf8'));
 body.exp+=500;
 pieces[1]=Buffer.from(JSON.stringify(body)).toString('base64url');
 assert.equal(check(pieces.join('.')).code,'JWT_PUBLIC_SIGNATURE_REJECTED_QA_ONLY');
});
test('04 wrong issuer, user, session, audience, role, AAL, dates denied',()=>{
 for(const patch of [
  {iss:'https://different.example/auth/v1'},{sub:OTHER},
  {aud:'anon'},{role:'anon'},{aal:'aal1'},
  {session_id:'bad'},{iat:NOW+100},{exp:NOW-100}
 ]){
  assert.equal(check(makeToken('ES256',patch)).code,'JWT_CLAIMS_REJECTED_QA_ONLY');
 }
});
test('05 unsigned public-key evidence never yields a trusted V98 proof',()=>{
 for(const jwks of [null,{},keys(rsa),{keys:[]},
  {keys:[{...keys().keys[0],kid:'different'}]}]){
  const out=check(makeToken(),jwks);
  assert.equal(out.signatureVerified,false);
  assert.equal(out.productionAuthorized,false);
 }
});
test('06 malformed tokens always fail closed',()=>{
 for(const token of ['','one.two','a.b.c',null,'a'.repeat(9000)]){
  const out=check(token);
  assert.equal(out.ok,false);
  assert.equal(out.productionAuthorized,false);
 }
});
