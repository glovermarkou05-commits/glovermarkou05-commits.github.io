'use strict';
// G03 disposable PG17 + V98 injected trusted MFA providers (MOCKED Auth).
// Do not imply actual Supabase session or human MFA test.
const test=require('node:test');
const assert=require('node:assert/strict');
const {before,after}=require('node:test');
const {Pool}=require('pg');
const {createTrustedAssuranceAdapterV98}=require('../server/v98-trusted-assurance-adapter.cjs');
const {createG03OwnerPanelQa}=require('../qa/g03-owner-panel-private-mfa-adapter.cjs');

const required={
 CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
 GITHUB_REF:'refs/heads/qa/mg-g03-owner-mfa-20261206',
 G03_OWNER_SCOPE:'ONLY_DISPOSABLE_PG17_MOCKED_MFA',
 G03_PG_HOST:'127.0.0.1',G03_PG_DB:'qa_ledger',
 G03_PG_OWNER_PASSWORD:'g03-panel-fake-only-password'
};
if(Object.entries(required).some(([k,v])=>process.env[k]!==v)||
 !/^\d{2,5}$/.test(process.env.G03_PG_PORT||'')||
 ['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL','SUPABASE_SERVICE_ROLE_KEY',
 'SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL','PGHOST','PGUSER'].some(k=>process.env[k]))
 throw Error('G03_OWNER_BLOCKED_NON_DISPOSABLE');
const OWNER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER='ffffffff-ffff-4fff-8fff-ffffffffffff';
const SESSION='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SECOND='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TOKEN='SYNTHETIC_UNTRUSTED_QA_TOKEN_NOT_SIGNED';
const NOW=2000000000;
let pool,mode='ok',verificationCalls=0,overrideAssurance=null;
function trusted(){
 const assurance=createTrustedAssuranceAdapterV98({
  nowSec:()=>NOW,
  verifyBoundJwt:async({accessToken})=>{
   verificationCalls++;
   if(mode==='bad-token'||accessToken!==TOKEN)return null;
   return {
    aal:mode==='aal1'?'aal1':'aal2',
    audienceVerified:true,exp:mode==='expired'?NOW-1:NOW+200,
    iat:NOW-20,issuerVerified:true,sessionId:SESSION,
    subject:mode==='wrong-owner'?OTHER:OWNER,verified:true
   };
  },
  readPrimarySession:async()=>mode==='revoked'?null:{
   active:true,checkedAtSec:mode==='stale-session'?NOW-20:NOW,
   expiresAtSec:NOW+200,primaryRead:true,revocationChecked:true,
   sessionId:SESSION,subject:OWNER
  },
  readAuthoritativeFactor:async()=>mode==='no-mfa'?null:{
   aal:'aal2',checkedAtSec:mode==='stale-factor'?NOW-8:NOW,
   factorConfirmedAtSec:NOW-45,factorType:'totp',factorVerified:true,
   sessionId:SESSION,source:'AUTH_SERVER_VERIFIED_MFA',subject:OWNER
  }
 });
 return overrideAssurance||assurance;
}
function adapter({testPool=pool,assurance=trusted(),getToken=()=>TOKEN}={}){
 return createG03OwnerPanelQa({pool:testPool,assurance,getServerAccessToken:getToken,
  ownerSubject:OWNER,nowSec:()=>NOW});
}
const overview=()=>adapter().list({signal:'TODOS',status:'TODOS'});
const change=(windowIndex,action,version,resolutionCode=null,other={})=>
 adapter(other).change({windowIndex,signal:(windowIndex===5203||windowIndex===5204)?'A2':'A1',version,action,resolutionCode});
async function audit(index){
 const r=await pool.query('SELECT action,version_after,result_state,resolution_code FROM mg_g03_qa.owner_audit WHERE window_index=$1 ORDER BY seq',[index]);
 return r.rows;
}
async function status(index){
 const r=await pool.query('SELECT status,version,resolution_code FROM mg_g03_qa.owner_workflow WHERE window_index=$1',[index]);
 return r.rows[0];
}
before(async()=>{
 pool=new Pool({host:'127.0.0.1',port:Number(process.env.G03_PG_PORT),
  database:'qa_ledger',user:'mg_g03_qa_panel_owner',
  password:process.env.G03_PG_OWNER_PASSWORD,
  connectionTimeoutMillis:5000,statement_timeout:4500,query_timeout:6000,max:12,
  application_name:'g03_owner_panel_mocked_qa'});
 const check=await pool.query("SELECT current_database() AS db,current_user,current_setting('server_version') AS version");
 assert.equal(check.rows[0].db,'qa_ledger');
 assert.equal(check.rows[0].current_user,'mg_g03_qa_panel_owner');
 assert.match(check.rows[0].version,/^17\./);
});
after(async()=>{if(pool)await pool.end();});
test('01 demo PG17 role can read but cannot add/delete incidents or forge audit changes',async()=>{
 const r=await pool.query("SELECT rolsuper,rolbypassrls,rolcreaterole FROM pg_roles WHERE rolname=current_user");
 assert.deepEqual(r.rows[0],{rolsuper:false,rolbypassrls:false,rolcreaterole:false});
 await assert.rejects(pool.query('DELETE FROM mg_g03_qa.owner_workflow'),e=>e.code==='42501');
 await assert.rejects(pool.query('INSERT INTO mg_g03_qa.owner_workflow(window_index,signal) VALUES(1,\'A1\')'),e=>e.code==='42501');
 await assert.rejects(pool.query('DELETE FROM mg_g03_qa.owner_audit'),e=>e.code==='42501');
});
test('02 only trusted mock AAL2 + MFA + active session can view synthetic incidents',async()=>{
 const r=await overview();
 assert.equal(r.ok,true);
 assert.equal(r.incidents.length,4);
 assert.ok(Object.isFrozen(r.incidents));
 assert.ok(Object.isFrozen(r.incidents[0]));
 assert.ok(r.incidents.every(x=>x.channels.length===2));
 assert.ok(r.incidents.every(x=>x.channels.every(y=>y.realDeliveryConfirmed===false)));
 assert.equal(r.productionAuthorized,false);
 assert.equal(JSON.stringify(r).includes(TOKEN),false);
 assert.equal(JSON.stringify(r).includes(OWNER),false);
});
test('03 server-side signal/status filters work without raw user query',async()=>{
 const a=await adapter().list({signal:'A1',status:'PENDIENTE_QA'});
 assert.equal(a.ok,true);assert.equal(a.incidents.length,2);
 assert.ok(a.incidents.every(x=>x.signal==='A1'));
 assert.equal((await adapter().list({signal:'A3',status:'TODOS'})).code,'INVALID_FILTER');
 assert.equal((await adapter().list({signal:'A1',status:'TODOS',owner:OWNER})).code,'INVALID_FILTER');
});
test('04 empty session token rejected before any DB read',async()=>{
 const r=await adapter({getToken:()=>null}).list({signal:'TODOS',status:'TODOS'});
 assert.deepEqual([r.ok,r.code],[false,'OWNER_MFA_REQUIRED']);
});
test('05 JWT claim alone without aal2 cannot authorize access',async()=>{
 mode='aal1';try{assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');}
 finally{mode='ok';}
});
test('06 mismatched subject from signed-claims mock is rejected',async()=>{
 mode='wrong-owner';try{assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');}
 finally{mode='ok';}
});
test('07 revoked primary session prevents read and change',async()=>{
 mode='revoked';
 try{
  assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');
  assert.equal((await change(5201,'REVISAR',1)).code,'OWNER_MFA_REQUIRED');
 }finally{mode='ok';}
});
test('08 no authoritative factor does not authorize even with aal2',async()=>{
 mode='no-mfa';try{assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');}
 finally{mode='ok';}
});
test('09 stale MFA event rejected by V98',async()=>{
 mode='stale-factor';try{assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');}
 finally{mode='ok';}
});
test('10 expired and stale signed-claim/session mocks are denied',async()=>{
 for(const m of ['expired','stale-session']){
  mode=m;try{assert.equal((await overview()).code,'OWNER_MFA_REQUIRED');}
  finally{mode='ok';}
 }
});
test('11 owner can mark incident in review with audit record after two attestations',async()=>{
 verificationCalls=0;
 const r=await change(5201,'REVISAR',1);
 assert.equal(r.code,'OWNER_QA_CHANGE_COMMITTED');
 assert.equal(verificationCalls,2);
 assert.deepEqual(await status(5201),{status:'EN_REVISION_QA',version:2,resolution_code:null});
 assert.deepEqual(await audit(5201),[{action:'REVISAR',version_after:2,result_state:'EN_REVISION_QA',resolution_code:null}]);
 assert.equal(r.authenticatedHumanReceipt,false);
});
test('12 cannot skip review or write arbitrary resolution text',async()=>{
 assert.equal((await change(5202,'RESOLVER',1,'MITIGATED')).code,'VERSION_OR_TRANSITION_CONFLICT');
 assert.equal((await change(5202,'RESOLVER',1,'user text')).code,'INVALID_CHANGE');
 assert.equal((await change(5201,'RESOLVER',2,'MITIGATED',{getToken:()=>null})).code,'OWNER_MFA_REQUIRED');
});
test('13 owner can resolve using finite approved QA reasons',async()=>{
 const r=await change(5201,'RESOLVER',2,'MITIGATED');
 assert.equal(r.code,'OWNER_QA_CHANGE_COMMITTED');
 assert.deepEqual(await status(5201),{status:'RESUELTO_QA',version:3,resolution_code:'MITIGATED'});
 assert.equal((await audit(5201)).length,2);
});
test('14 owner can reopen while old version cannot undo newer resolution',async()=>{
 assert.equal((await change(5201,'REABRIR',2)).code,'VERSION_OR_TRANSITION_CONFLICT');
 const result=await change(5201,'REABRIR',3);
 assert.equal(result.code,'OWNER_QA_CHANGE_COMMITTED');
 assert.deepEqual(await status(5201),{status:'PENDIENTE_QA',version:4,resolution_code:null});
 assert.equal((await audit(5201)).length,3);
});
test('15 replay of same action/version does not increment incident version twice',async()=>{
 const first=await change(5202,'REVISAR',1);
 assert.equal(first.ok,true);
 const replay=await change(5202,'REVISAR',1);
 assert.equal(replay.code,'VERSION_OR_TRANSITION_CONFLICT');
 assert.equal((await audit(5202)).length,1);
});
test('16 concurrent actions on same version give one commit, seven conflicts',async()=>{
 const results=await Promise.all(Array.from({length:8},()=>change(5203,'REVISAR',1)));
 assert.equal(results.filter(x=>x.ok===true).length,1);
 assert.equal(results.filter(x=>x.code==='VERSION_OR_TRANSITION_CONFLICT').length,7);
 assert.equal((await status(5203)).version,2);
 assert.equal((await audit(5203)).length,1);
});
test('17 revocation on second MFA recheck rolls back mutation and audit',async()=>{
 let times=0;
 const real=trusted();
 const switched={readTrustedAssurance:async input=>{
  times++;return times===2?null:real.readTrustedAssurance(input);
 }};
 const r=await change(5204,'REVISAR',1,null,{assurance:switched});
 assert.equal(r.code,'OWNER_RECHECK_FAILED');
 assert.deepEqual(await status(5204),{status:'PENDIENTE_QA',version:1,resolution_code:null});
 assert.equal((await audit(5204)).length,0);
});
test('18 session swap on second MFA recheck rejects transaction',async()=>{
 let times=0;const real=trusted();
 const switched={readTrustedAssurance:async input=>{
  times++;const p=await real.readTrustedAssurance(input);
  return times===2?{...p,sessionId:SECOND}:p;
 }};
 const r=await change(5204,'REVISAR',1,null,{assurance:switched});
 assert.equal(r.code,'OWNER_RECHECK_FAILED');
 assert.equal((await status(5204)).version,1);
});
test('19 uncertain COMMIT response denies caller without automatic retry',async()=>{
 const wrapped={
  query:(...args)=>pool.query(...args),
  connect:async()=>{
   const c=await pool.connect();
   return {query:async(sql,params)=>{
    if(sql==='COMMIT'){await c.query(sql,params);throw Error('QA_ACK_LOST_AFTER_COMMIT');}
    return c.query(sql,params);
   },release:(err)=>c.release(err)};
  }
 };
 const response=await change(5204,'REVISAR',1,null,{testPool:wrapped});
 assert.equal(response.code,'TRANSACTION_FAILED_CLOSED');
 assert.deepEqual(await status(5204),{status:'EN_REVISION_QA',version:2,resolution_code:null});
 assert.equal((await audit(5204)).length,1);
 const retried=await change(5204,'REVISAR',1);
 assert.equal(retried.code,'VERSION_OR_TRANSITION_CONFLICT');
});
test('20 invalid actions, unknown windows and client-supplied identity rejected',async()=>{
 const owner=adapter();
 const base={windowIndex:5203,signal:'A1',version:2,action:'RESOLVER',resolutionCode:'MITIGATED'};
 assert.equal((await owner.change({...base,accessToken:TOKEN})).code,'INVALID_CHANGE');
 assert.equal((await owner.change({...base,role:'owner'})).code,'INVALID_CHANGE');
 assert.equal((await owner.change({...base,windowIndex:-10})).code,'INVALID_CHANGE');
 assert.equal((await owner.change({...base,signal:'A3'})).code,'INVALID_CHANGE');
 assert.equal((await owner.change({...base,action:'DELETE'})).code,'INVALID_CHANGE');
 assert.equal((await change(9999,'REVISAR',1)).code,'VERSION_OR_TRANSITION_CONFLICT');
});
test('21 read readiness never claims real Auth connection, delivery or production GO',async()=>{
 const r=adapter().readiness;
 assert.deepEqual(r,{
  privateQaOnly:true,serverSuppliedOwnerSubject:true,
  freshAal2MfaRequired:true,reauthorizeBeforeCommit:true,
  realOwnerSupabaseConnected:false,publicEndpointWired:false,
  productionAuthorized:false,formalV67Pass:0,decision:'NO_GO'
 });
 const v=await overview();
 assert.equal(v.realAlertSent,false);
});
