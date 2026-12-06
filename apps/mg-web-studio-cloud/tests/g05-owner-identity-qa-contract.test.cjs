'use strict';
// All data in this suite is fabricated; no Supabase Auth, database or network.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {createG05OwnerIdentityQaContract,QA_PROJECT_REF} =
 require('../server/g05-owner-identity-qa-contract.cjs');
const SUBJECT='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ORG='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OTHER_ORG='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const SESSION='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const TOKEN='G05_FABRICATED_TOKEN_FOR_TEST_ONLY';
const NOW=2000000000;
const input=(changes={})=>({subject:SUBJECT,accessToken:TOKEN,...changes});
const fakeUser=(patch={})=>({data:{user:{id:SUBJECT}},error:null,...patch});
const binding=(patch={})=>({projectRef:QA_PROJECT_REF,subject:SUBJECT,
 organizationId:ORG,role:'OWNER',active:true,source:'PRIVATE_QA_OWNER_ROLE_STORE',
 checkedAtSec:NOW-1,...patch});
const proof=(patch={})=>({aal:'aal2',active:true,checkedAtSec:NOW,
 expiresAtSec:NOW+1,factorConfirmedAtSec:NOW-60,factorVerified:true,
 revocationChecked:true,sessionId:SESSION,subject:SUBJECT,
 tokenSessionIdVerified:true,...patch});
const create=(override={})=>{
 const calls={auth:0,binding:0,mfa:0};
 const config={scope:'G05_CONTRACT_OFFLINE_ONLY',projectRef:QA_PROJECT_REF,
  ownerSubject:SUBJECT,organizationId:ORG,nowSec:()=>NOW,
  getUserWithJwt:async()=>{calls.auth++;return fakeUser();},
  readOwnerBinding:async()=>{calls.binding++;return binding();},
  assurance:{readTrustedAssurance:async()=>{calls.mfa++;return proof();}},
  ...override};
 return {gate:createG05OwnerIdentityQaContract(config),calls};
};
test('01 fake happy path demands user, owner role and independent V98 proof',async()=>{
 const {gate,calls}=create();
 const x=await gate.readTrustedAssurance(input());
 assert.deepEqual(x,proof());
 assert.ok(Object.isFrozen(x));
 assert.deepEqual(calls,{auth:1,binding:1,mfa:1});
});
test('02 project is pinned to exact MG WEB STUDIO AUTH QA',()=>{
 assert.equal(QA_PROJECT_REF,'tbfhiqkivsoeuudlpkgi');
 assert.equal(create().gate.readiness.qaProjectRef,QA_PROJECT_REF);
});
test('03 no default provider, no project substitution, no real adapter auto-created',()=>{
 const options=[{scope:'PROD'},{projectRef:'nnjodlywrlwysbingbax'},
  {ownerSubject:OTHER.toUpperCase()},{organizationId:'x'},
  {getUserWithJwt:null},{readOwnerBinding:null},{assurance:null},
  {assurance:{readTrustedAssurance:null}},{nowSec:null}];
 for(const change of options)assert.throws(()=>create(change),TypeError);
});
test('04 malformed subject, JWT and injected role rejected before providers',async()=>{
 const {gate,calls}=create();
 for(const v of [null,{},[],{subject:SUBJECT},input({subject:OTHER}),
  input({accessToken:'x'}),input({accessToken:'a'.repeat(9000)}),
  input({role:'OWNER'}),input({user_metadata:{role:'OWNER'}}),
  input({organizationId:ORG}),input({signal:'bad'})])
  assert.equal(await gate.readTrustedAssurance(v),null);
 assert.deepEqual(calls,{auth:0,binding:0,mfa:0});
});
test('05 server getUser must return exact expected user ID',async()=>{
 const choices=[null,undefined,{},fakeUser({error:{message:'bad'}}),
  fakeUser({data:{user:null}}),fakeUser({data:{user:{id:OTHER}}}),
  {data:{user:{id:OTHER,user_metadata:{role:'OWNER'}}},error:null},
  {data:{user:{id:SUBJECT}},error:'BAD'}];
 for(const answer of choices){
  const {gate,calls}=create({getUserWithJwt:async()=>{calls.auth++;return answer;}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
  assert.equal(calls.binding,0);assert.equal(calls.mfa,0);
 }
});
test('06 user metadata owner claim does NOT grant access',async()=>{
 const {gate,calls}=create({
  getUserWithJwt:async()=>{calls.auth++;return fakeUser({
   data:{user:{id:OTHER,user_metadata:{role:'OWNER',organizationId:ORG}}}
  });}});
 assert.equal(await gate.readTrustedAssurance(input()),null);
 assert.equal(calls.binding,0);
});
test('07 private role store is required even after successful getUser',async()=>{
 for(const bad of [null,{},binding({active:false}),binding({role:'ADMIN'}),
  binding({role:'authenticated'}),binding({source:'JWT_APP_METADATA'})]){
  const {gate,calls}=create({readOwnerBinding:async()=>{calls.binding++;return bad;}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
  assert.equal(calls.mfa,0);
 }
});
test('08 cross-project, owner or organization binding denied',async()=>{
 for(const change of [{projectRef:'nnjodlywrlwysbingbax'},
  {subject:OTHER},{organizationId:OTHER_ORG},{role:'SUPERADMIN'}]){
  const {gate,calls}=create({readOwnerBinding:async()=>{calls.binding++;return binding(change);}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
  assert.equal(calls.mfa,0);
 }
});
test('09 stale, future, missing and polluted private role evidence denied',async()=>{
 for(const value of [binding({checkedAtSec:NOW-3}),
  binding({checkedAtSec:NOW+1}),binding({checkedAtSec:'now'}),
  {...binding(),customRole:'OWNER'}]){
  const {gate,calls}=create({readOwnerBinding:async()=>{calls.binding++;return value;}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
  assert.equal(calls.mfa,0);
 }
});
test('10 AAL1, invalid factor, no revocation check and wrong user refused',async()=>{
 for(const change of [{aal:'aal1'},{factorVerified:false},
  {revocationChecked:false},{tokenSessionIdVerified:false},
  {active:false},{subject:OTHER},{sessionId:'not-a-uuid'}]){
  const {gate}=create({assurance:{readTrustedAssurance:async()=>proof(change)}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
 }
});
test('11 expired or stale MFA proof and token proof rejected',async()=>{
 for(const change of [{expiresAtSec:NOW},{checkedAtSec:NOW-3},
  {checkedAtSec:NOW+1},{factorConfirmedAtSec:NOW-301},
  {factorConfirmedAtSec:NOW+1},{factorConfirmedAtSec:0}]){
  const {gate}=create({assurance:{readTrustedAssurance:async()=>proof(change)}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
 }
});
test('12 V98 proof must carry exactly expected fields, no client role',async()=>{
 for(const bad of [null,[],{},new Date(),{...proof(),role:'OWNER'},
  {...proof(),user_metadata:{role:'OWNER'}}]){
  const {gate}=create({assurance:{readTrustedAssurance:async()=>bad}});
  assert.equal(await gate.readTrustedAssurance(input()),null);
 }
});
test('13 error from every provider fails closed without secret in reply',async()=>{
 for(const key of ['getUserWithJwt','readOwnerBinding','assurance']){
  const error=async()=>{throw Error('SECRET_SHOULD_NOT_LEAK');};
  const {gate}=create(key==='assurance'?{assurance:{readTrustedAssurance:error}}:{[key]:error});
  assert.equal(await gate.readTrustedAssurance(input()),null);
 }
});
test('14 aborted request does not grant owner rights',async()=>{
 const controller=new AbortController();controller.abort();
 const {gate,calls}=create();
 assert.equal(await gate.readTrustedAssurance(input({signal:controller.signal})),null);
 assert.deepEqual(calls,{auth:0,binding:0,mfa:0});
});
test('15 abort between getUser and role check stops authorization',async()=>{
 const controller=new AbortController();
 const {gate,calls}=create({getUserWithJwt:async()=>{calls.auth++;
  controller.abort();return fakeUser();}});
 assert.equal(await gate.readTrustedAssurance(input({signal:controller.signal})),null);
 assert.equal(calls.binding,0);
});
test('16 no exceptions or data are returned when clock fails',async()=>{
 for(const nowSec of [()=>NaN,()=>0,()=>{throw Error('PRIVATE')}]) {
  const {gate}=create({nowSec});
  assert.equal(await gate.readTrustedAssurance(input()),null);
 }
});
test('17 readiness is strictly no go, despite mock happy path',()=>{
 const x=create().gate.readiness;
 assert.deepEqual(x,{
  scope:'OFFLINE_MOCK_PROVIDER_CONTRACT_ONLY',qaProjectRef:QA_PROJECT_REF,
  realGetUserConnected:false,realRevocationConnected:false,
  realAuthoritativeFactorConnected:false,supabaseProjectActive:false,
  organizationAuthorizationVerified:false,productionAuthorized:false,
  decision:'NO_GO'});
 assert.ok(Object.isFrozen(x));
});
test('18 module does not open sockets, use databases, or load service keys',()=>{
 const source=readFileSync(resolve(__dirname,'../server/g05-owner-identity-qa-contract.cjs'),'utf8');
 for(const bad of ["require('pg')","require('http')","require('https')",
  'fetch(','.listen(','.query(', 'console.log(', 'service_role','sb_secret_'])
  assert.equal(source.includes(bad),false,bad);
});
