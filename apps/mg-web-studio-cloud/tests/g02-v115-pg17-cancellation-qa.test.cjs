'use strict';
// G02: real V115 + V118 adapter under disposable PostgreSQL 17.
// NO Supabase, production credentials, real users, migrations or release approval.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {Pool,Client}=require('pg');
const {createInsertOnlyPgAdapterV115}=require('../server/v115-insert-only-pg-adapter.cjs');
const {createV118ScopedLabWriterPool}=require('../qa/v118-scoped-writer-pool.cjs');

const REF='refs/heads/qa/mg-g02-v115-timeouts-20261205';
const unwanted=['DATABASE_URL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','SUPABASE_DB_URL','MG_AUTH_QA_URL'];
if(process.env.CI!=='true'||process.env.GITHUB_ACTIONS!=='true'||
 process.env.RUNNER_ENVIRONMENT!=='github-hosted'||
 process.env.GITHUB_REPOSITORY!=='glovermarkou05-commits/glovermarkou05-commits.github.io'||
 process.env.GITHUB_REF!==REF||
 process.env.G02_V115_SCOPE!=='MG_G02_V115_PG17_DISPOSABLE_ONLY'||
 process.env.G02_PG_HOST!=='127.0.0.1'||
 !/^\d{2,5}$/.test(process.env.G02_PG_PORT||'')||
 process.env.G02_PG_DB!=='qa_ledger'||
 process.env.G02_PG_ADMIN_PASSWORD!=='g02-disposable-admin-public-fixture'||
 process.env.G02_PG_BACKEND_PASSWORD!=='g02-disposable-backend-public-fixture'||
 unwanted.some(k=>process.env[k])) throw Error('G02_V115_BLOCKED: non-ephemeral context');

const base={host:'127.0.0.1',port:Number(process.env.G02_PG_PORT),
 database:'qa_ledger',connectionTimeoutMillis:6000,query_timeout:10000};
const adminCfg={...base,user:'postgres',password:process.env.G02_PG_ADMIN_PASSWORD,application_name:'g02_admin_fixture'};
const mkReq=(label)=>{
 const now=Math.floor(Date.now()/1000);
 return {eventKey:createHash('sha256').update('g02-v115-disposable-'+label).digest('hex'),
  consumeUntilSec:now+300,action:'publish',
  organizationId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  siteId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',signal:undefined};
};
const DENIED={committed:false,inserted:false,shared:false,storedUntilSec:0};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function admin(sql,params=[]){
 const c=new Client(adminCfg);await c.connect();
 try{return await c.query(sql,params);}finally{await c.end();}
}
async function count(key){
 const r=await admin('SELECT count(*)::int AS count FROM mg_auth_ledger.mfa_redemptions WHERE event_key=$1',[key]);
 return r.rows[0].count;
}
function harness(label,timeoutMs){
 const app='g02_v115_'+label;
 const observed=[];
 const physical=new Pool({...base,user:'mg_v118_ci_backend',
  password:process.env.G02_PG_BACKEND_PASSWORD,statement_timeout:timeoutMs,
  application_name:app,max:2,idleTimeoutMillis:1500,allowExitOnIdle:false});
 const wrapped={async connect(){
  const c=await physical.connect();
  return {query:async(sql,params)=>{
   try{return await c.query(sql,params)}
   catch(error){if(error&&error.code)observed.push(error.code);throw error;}
  },release:error=>c.release(error)};
 }};
 const scoped=createV118ScopedLabWriterPool(wrapped);
 const adapter=createInsertOnlyPgAdapterV115({pool:scoped,nowSec:()=>Math.floor(Date.now()/1000)});
 return {app,observed,physical,scoped,adapter,async close(){await physical.end();}};
}
async function pgSleepingPid(app){
 const sql="SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND state='active' AND wait_event_type='Timeout' AND wait_event='PgSleep' AND query LIKE 'INSERT INTO mg_auth_ledger.mfa_redemptions%' ";
 const r=await admin(sql,[app]);
 return r.rows.length===1?r.rows[0].pid:null;
}
async function awaitSleeping(app){
 for(let attempt=0;attempt<50;attempt++){
  const pid=await pgSleepingPid(app);
  if(pid)return pid;
  await wait(80);
 }
 throw Error('G02_V115_FAIL: worker not observed in PG sleep');
}
async function noActive(app){
 const r=await admin("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name=$1 AND state='active'",[app]);
 assert.equal(r.rows[0].n,0);
}
async function main(){
 const check=await admin("SELECT current_setting('server_version') AS version,current_database() AS db");
 assert.match(check.rows[0].version,/^17\./);
 assert.equal(check.rows[0].db,'qa_ledger');
 console.log('G02_V115_PASS: REAL_PG17_DISPOSABLE');
 const before=process.memoryUsage().rss;
 // Trigger is installed ONLY in disposable PostgreSQL, not in source code.
 await admin("CREATE FUNCTION mg_auth_ledger.g02_lab_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(5); RETURN NEW; END $$");
 await admin("CREATE TRIGGER g02_lab_slow_insert BEFORE INSERT ON mg_auth_ledger.mfa_redemptions FOR EACH ROW EXECUTE FUNCTION mg_auth_ledger.g02_lab_pause()");
 console.log('G02_V115_PASS: PRIVATE_FICTIONAL_TRIGGER');
 const timeout=harness('timeout',350);
 try{
  const req=mkReq('statement-timeout');
  const r=await timeout.adapter.consumeEventAtomically(req);
  assert.deepEqual(r,DENIED);
  assert.ok(timeout.observed.includes('57014'),'real SQLSTATE 57014 required');
  assert.equal(await count(req.eventKey),0);
  await noActive(timeout.app);
  assert.deepEqual(timeout.scoped.snapshot(),{checkedOut:1,disposed:1,rejected:0});
  assert.equal(timeout.physical.idleCount,0);
  console.log('G02_V115_PASS: SERVER_STATEMENT_TIMEOUT_FAIL_CLOSED_ROLLBACK');
 }finally{await timeout.close();}
 const canceled=harness('cancel',7500);
 try{
  const req=mkReq('manual-cancel');
  const underway=canceled.adapter.consumeEventAtomically(req);
  const pid=await awaitSleeping(canceled.app);
  const act=await admin("SELECT pg_cancel_backend(pid) AS accepted FROM pg_stat_activity WHERE pid=$1 AND application_name=$2 AND state='active' AND wait_event='PgSleep'",[pid,canceled.app]);
  assert.equal(act.rows.length,1);
  assert.equal(act.rows[0].accepted,true);
  const r=await underway;
  assert.deepEqual(r,DENIED);
  assert.ok(canceled.observed.includes('57014'),'cancel SQLSTATE 57014 required');
  assert.equal(await count(req.eventKey),0);
  await noActive(canceled.app);
  assert.deepEqual(canceled.scoped.snapshot(),{checkedOut:1,disposed:1,rejected:0});
  assert.equal(canceled.physical.idleCount,0);
  console.log('G02_V115_PASS: EXPLICIT_PG_CANCEL_FAIL_CLOSED_ROLLBACK');
 }finally{await canceled.close();}
 // Removal and recovery also happen ONLY inside the disposable service.
 await admin('DROP TRIGGER g02_lab_slow_insert ON mg_auth_ledger.mfa_redemptions');
 await admin('DROP FUNCTION mg_auth_ledger.g02_lab_pause()');
 const recovered=harness('recovery',2500);
 try{
  const req=mkReq('after-cancel');
  const r=await recovered.adapter.consumeEventAtomically(req);
  assert.deepEqual(r,{committed:true,inserted:true,shared:true,storedUntilSec:req.consumeUntilSec});
  assert.equal(await count(req.eventKey),1);
  await noActive(recovered.app);
  assert.equal(recovered.scoped.snapshot().disposed,1);
  assert.equal(recovered.physical.idleCount,0);
  console.log('G02_V115_PASS: PRODUCT_ADAPTER_RECOVERED_WITHOUT_SESSION_REUSE');
 }finally{await recovered.close();}
 const delta=Math.max(0,(process.memoryUsage().rss-before)/1048576);
 assert.ok(delta<64,'bounded SMALL LAB memory delta only');
 console.log('G02_V115_PASS: NODE_MEMORY_SAMPLE_ONLY');
 console.log('G02_V115_RESULT: ADAPTER_PG17_LAB_PASS; BUSINESS_TRANSACTION=NOT_TESTED; AUTH_SESSION=NOT_TESTED; INGRESS=NOT_TESTED; CAPACITY_CERTIFICATION=NOT_TESTED; V67=0/32; PRODUCTION=NO_GO');
}
const watchdog=setTimeout(()=>{console.error('G02_V115_FAILED: runtime budget');process.exit(2)},100000);
main().catch(error=>{
 console.error('G02_V115_FAILED: '+(error?.code==='57014'?'SQL_CANCEL_UNEXPECTED':error?.message?.startsWith('G02_V115')?error.message:'LAB_ASSERTION_OR_DB_ERROR'));
 process.exitCode=1;
}).finally(()=>clearTimeout(watchdog));