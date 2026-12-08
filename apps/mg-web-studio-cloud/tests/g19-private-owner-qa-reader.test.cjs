'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {
 createG19PrivateOwnerQaReader,QA_REF,EXPECTED_ROLE,IDENTITY_SQL,OWNER_SQL
}=require('../server/g19-private-owner-qa-reader.cjs');
const {createG18PrivilegedPrecommitQaContract}=
 require('../server/g18-privileged-precommit-qa-contract.cjs');
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const SESSION='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const REF='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const NOW=2000000000;
const input=(patch={})=>({subject:USER,organizationId:ORG,siteId:SITE,
 action:'publish',...patch});
function fixture(patch={}){
 const calls=[],state={release:null,rollback:0,ownerRows:1};
 const identity={
  current_user:EXPECTED_ROLE,session_user:EXPECTED_ROLE,database_name:'postgres',
  is_replica:false,ssl_active:true,...(patch.identity||{})
 };
 const owner={
  subject:USER,organization_id:ORG,site_id:SITE,role:'OWNER',
  checked_at_sec:String(NOW-1),...(patch.owner||{})
 };
 const client={
  async query(sql,params){
   calls.push({sql,params});
   if(patch.throwOn&&sql.includes(patch.throwOn))throw Error('TEST_ONLY_NOT_EXPOSED');
   if(sql===IDENTITY_SQL)return{command:'SELECT',rowCount:1,rows:[identity]};
   if(sql==='BEGIN READ ONLY')return{command:patch.beginCommand||'BEGIN'};
   if(sql===OWNER_SQL){
    if(patch.ownerRows===0)return{command:'SELECT',rowCount:0,rows:[]};
    if(patch.ownerRows===2)return{command:'SELECT',rowCount:2,rows:[owner,owner]};
    if(patch.ownerExtra) return{command:'SELECT',rowCount:1,rows:[{
     ...owner,unexpected:'fake-unsafe-claim'
    }]};
    return{command:'SELECT',rowCount:1,rows:[owner]};
   }
   if(sql==='ROLLBACK'){state.rollback++;return {command:patch.rollbackCommand||'ROLLBACK'};}
   throw Error('UNEXPECTED_QUERY');
  },
  release(discard){state.release=discard;}
 };
 const pool={connect:async()=>client};
 const reader=createG19PrivateOwnerQaReader({
  scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',
  projectRef:QA_REF,pool,nowSec:()=>NOW
 });
 return{reader,calls,state,client,pool};
}
test('01 valid offline row returns bounded owner binding, no GO',async()=>{
 const f=fixture();const result=await f.reader.readOwnerBinding(input());
 assert.deepEqual(result,{active:true,checkedAtSec:NOW-1,
  organizationId:ORG,siteId:SITE,role:'OWNER',
  source:'PRIVATE_QA_OWNER_ROLE_STORE',subject:USER});
 assert.equal(f.state.rollback,1);assert.equal(f.state.release,true);
 assert.deepEqual(f.calls.map(x=>x.sql),[IDENTITY_SQL,'BEGIN READ ONLY',OWNER_SQL,'ROLLBACK']);
 assert.deepEqual(f.calls[2].params,[USER,ORG,SITE,'publish']);
 assert.ok(Object.isFrozen(result));
 assert.equal(f.reader.readiness.productionAuthorized,false);
 assert.equal(f.reader.readiness.privateOwnerStoreInstalled,false);
 assert.equal(f.reader.readiness.trustedQaReaderRoleInstalled,false);
});
test('02 invalid tenant/site/input/actions never opens a DB connection',async()=>{
 let calls=0;const reader=createG19PrivateOwnerQaReader({
  scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',
  projectRef:QA_REF,pool:{connect:async()=>{calls++;throw Error('never');}},
  nowSec:()=>NOW
 });
 for(const q of [null,{},[],input({role:'OWNER'}),input({subject:'bad'}),
  input({siteId:'bad'}),input({organizationId:'bad'}),
  input({action:'unlock'}),input({action:'delete'}),
  input({action:'PUBLISH'})]){
  assert.equal(await reader.readOwnerBinding(q),null);
 }
 assert.equal(calls,0);
});
test('03 spoofed current or session SQL identity, wrong db, replica or TLS rejected',async()=>{
 for(const identity of [{current_user:'postgres'},
  {session_user:'postgres'},{database_name:'other'},{is_replica:true},
  {ssl_active:false},{ssl_active:null},{role:'OWNER'}]){
  const f=fixture({identity});
  assert.equal(await f.reader.readOwnerBinding(input()),null);
  assert.equal(f.calls.length,1);
  assert.equal(f.state.release,true);
 }
});
test('04 SQL zero owner rows and duplicate rows both fail closed',async()=>{
 for(const ownerRows of [0,2]){
  const f=fixture({ownerRows});
  assert.equal(await f.reader.readOwnerBinding(input()),null);
  assert.ok(f.state.rollback>=1);
  assert.equal(f.state.release,true);
 }
});
test('05 OWNER identity/tenant/site mismatch denies, no client JWT role fallback',async()=>{
 for(const owner of [{subject:ORG},{organization_id:USER},
  {site_id:ORG},{role:'ADMIN'},{checked_at_sec:String(NOW-50)},
  {checked_at_sec:String(NOW+1)},{checked_at_sec:'invalid'}]){
  const f=fixture({owner});
  assert.equal(await f.reader.readOwnerBinding(input()),null);
  assert.equal(f.state.release,true);
 }
});
test('06 unexpected fields in owner response rejected',async()=>{
 const f=fixture({ownerExtra:true});
 assert.equal(await f.reader.readOwnerBinding(input()),null);
});
test('07 no auto-create and strict role/project contract required',()=>{
 for(const props of [{scope:'PRODUCTION',projectRef:QA_REF},
  {scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',projectRef:'another'},
  {scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',projectRef:QA_REF}]){
  assert.throws(()=>createG19PrivateOwnerQaReader(props),TypeError);
 }
});
test('08 error from user binding SQL fails closed, rollback and discard connection',async()=>{
 const f=fixture({throwOn:'FROM mg_qa_owner_permissions.site_owner_bindings'});
 assert.equal(await f.reader.readOwnerBinding(input()),null);
 assert.equal(f.state.rollback,1);
 assert.equal(f.state.release,true);
});
test('09 SQL must use only parameters and one private table with read-only transaction',()=>{
 assert.match(OWNER_SQL,/mg_qa_owner_permissions\.site_owner_bindings/);
 for(const i of [1,2,3,4])assert.match(OWNER_SQL,new RegExp('\\$'+i+'\\b'));
 assert.match(OWNER_SQL,/AND active IS TRUE/);
 assert.match(OWNER_SQL,/revoked_at IS NULL/);
 assert.match(OWNER_SQL,/allowed_actions/);
 assert.match(OWNER_SQL,/LIMIT 2/);
 assert.doesNotMatch(OWNER_SQL,/\b(INSERT|UPDATE|DELETE|DROP|ALTER|GRANT|REVOKE|EXECUTE)\b/i);
 assert.match(IDENTITY_SQL,/pg_stat_ssl/);
 assert.doesNotMatch(OWNER_SQL,/user_metadata|auth\.sessions|service_role/i);
});
test('10 failed begin is rejected and cannot query owner table',async()=>{
 const f=fixture({beginCommand:'WRONG'});
 assert.equal(await f.reader.readOwnerBinding(input()),null);
 assert.ok(!f.calls.some(x=>x.sql===OWNER_SQL));
 assert.equal(f.state.release,true);
});
test('11 uncertain rollback is not an OWNER authorization',async()=>{
 const f=fixture({rollbackCommand:'ERROR'});
 assert.equal(await f.reader.readOwnerBinding(input()),null);
 assert.equal(f.state.release,true);
});
test('12 failed DB connection never grants owner privilege',async()=>{
 const reader=createG19PrivateOwnerQaReader({
  scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',
  projectRef:QA_REF,pool:{connect:async()=>{throw Error('password hidden');}},
  nowSec:()=>NOW
 });
 assert.equal(await reader.readOwnerBinding(input()),null);
});
test('13 G18 may read synthetic OWNER but still cannot authorize production',async()=>{
 const f=fixture();const gate=createG18PrivilegedPrecommitQaContract({
  scope:'G18_OFFLINE_SYNTHETIC_ONLY',projectRef:QA_REF,
  nowSec:()=>NOW,
  verifySignedJwt:async()=>({verified:true,issuerVerified:true,
   audienceVerified:true,subject:USER,sessionId:SESSION,aal:'aal2',
   expiresAtSec:NOW+100}),
  readPrimarySession:async()=>({active:true,subject:USER,
   sessionId:SESSION,checkedAtSec:NOW,expiresAtSec:NOW+100,
   primaryRead:true,revocationChecked:true}),
  readAuthoritativeMfaEvent:async()=>({subject:USER,
   sessionId:SESSION,checkedAtSec:NOW,verifiedAtSec:NOW-10,
   eventId:REF,method:'totp',proofReference:REF,verified:true,
   source:'AUTH_SERVER_VERIFIED_MFA'}),
  readOwnerBinding:f.reader.readOwnerBinding,
  runDisposableAtomicTransaction:async({precommitCheck})=>({
   ok:await precommitCheck(),commitReported:true
  })
 });
 const res=await gate.dryRun({accessToken:'some-synthetic-jwt-placeholder-for-qa',
  action:'publish',organizationId:ORG,siteId:SITE,proofReference:REF});
 assert.equal(res.code,'G18_SYNTHETIC_PRECOMMIT_SEQUENCE_OBSERVED_NO_GO');
 assert.equal(res.productionAuthorized,false);
 assert.equal(res.realRevocationAtomic,false);
 assert.equal(gate.readiness.privateOwnerStoreConnected,false);
 assert.equal(f.state.release,true);
});
test('14 G18 rejects when private OWNER binding disappears before simulated commit',async()=>{
 let hasOwner=true;const f=fixture();
 const original=f.reader.readOwnerBinding;
 const gate=createG18PrivilegedPrecommitQaContract({
  scope:'G18_OFFLINE_SYNTHETIC_ONLY',projectRef:QA_REF,nowSec:()=>NOW,
  verifySignedJwt:async()=>({verified:true,issuerVerified:true,
   audienceVerified:true,subject:USER,sessionId:SESSION,aal:'aal2',
   expiresAtSec:NOW+100}),
  readPrimarySession:async()=>({active:true,subject:USER,
   sessionId:SESSION,checkedAtSec:NOW,expiresAtSec:NOW+100,
   primaryRead:true,revocationChecked:true}),
  readAuthoritativeMfaEvent:async()=>({subject:USER,
   sessionId:SESSION,checkedAtSec:NOW,verifiedAtSec:NOW-10,
   eventId:REF,method:'totp',proofReference:REF,verified:true,
   source:'AUTH_SERVER_VERIFIED_MFA'}),
  readOwnerBinding:async input=>hasOwner?original(input):null,
  runDisposableAtomicTransaction:async({precommitCheck})=>{
   hasOwner=false;return {ok:await precommitCheck(),commitReported:false};
  }
 });
 const res=await gate.dryRun({accessToken:'some-synthetic-jwt-placeholder-for-qa',
  action:'publish',organizationId:ORG,siteId:SITE,proofReference:REF});
 assert.equal(res.ok,false);
 assert.equal(res.productionAuthorized,false);
});
