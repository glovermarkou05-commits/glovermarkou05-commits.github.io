'use strict';
// Execute ONLY on GitHub hosted runner / QA branch / disposable PG17 service.
const test=require('node:test');
const assert=require('node:assert/strict');
const {before,after}=require('node:test');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {execFileSync}=require('node:child_process');
const {Pool}=require('pg');
const {createV96PrivateObserver}=require('../server/v96-private-observability.cjs');
const {createG03Pg17OutboxLab}=require('../qa/g03-pg17-durable-outbox-lab.cjs');

const required={
 CI:'true',GITHUB_ACTIONS:'true',
 RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
 GITHUB_REF:'refs/heads/qa/mg-g02-v115-timeouts-20261205',
 G03_PG_SCOPE:'MG_G03_OUTBOX_DISPOSABLE_ONLY',
 G03_PG_HOST:'127.0.0.1',G03_PG_DB:'qa_ledger',
 G03_PG_PASS:'g03-disposable-operator-not-secret'
};
if(Object.entries(required).some(([k,v])=>process.env[k]!==v)||
 !/^\d{2,5}$/.test(process.env.G03_PG_PORT||'')||
 ['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'].some(k=>process.env[k]))
 throw new Error('G03_PG17_BLOCKED: non-disposable environment');
const config=Object.freeze({
 host:'127.0.0.1',port:Number(process.env.G03_PG_PORT),
 database:'qa_ledger',user:'mg_g03_qa_operator',password:process.env.G03_PG_PASS,
 max:12,connectionTimeoutMillis:6000,query_timeout:7000,statement_timeout:6000,
 application_name:'mg_g03_outbox_disposable_only'
});
let pool,lab;
before(async()=>{
 pool=new Pool(config);
 const v=await pool.query("SELECT current_database() AS db,current_setting('server_version') AS version,current_user");
 assert.equal(v.rows[0].db,'qa_ledger');
 assert.match(v.rows[0].version,/^17\./);
 assert.equal(v.rows[0].current_user,'mg_g03_qa_operator');
 lab=createG03Pg17OutboxLab(pool);
});
after(async()=>{if(pool)await pool.end();});
function snapshot(signal){
 const o=createV96PrivateObserver({now:()=>65000});
 for(let i=0;i<(signal==='A1'?19:18);i++)
  o.observe({event:'completed',status:200,durationBucketMs:10});
 if(signal==='A1')o.observe({event:'completed',status:503,durationBucketMs:10});
 else for(let i=0;i<2;i++)o.observe({event:'rate_limited',status:429,durationBucketMs:0});
 return o.snapshot();
}
async function counts(windowIndex){
 const incidents=await pool.query('SELECT count(*)::int AS n FROM mg_g03_qa.incident WHERE window_index=$1',[windowIndex]);
 const outbox=await pool.query('SELECT count(*)::int AS n FROM mg_g03_qa.outbox WHERE window_index=$1',[windowIndex]);
 return {incidents:incidents.rows[0].n,outbox:outbox.rows[0].n};
}
const save=(windowIndex,signal='A1',extra={})=>
 lab.persist({snapshot:snapshot(signal),windowIndex},extra);

test('G03 PG17 limited login cannot DELETE or alter schema',async()=>{
 const perms=await pool.query("SELECT rolsuper,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user");
 assert.deepEqual(perms.rows[0],{rolsuper:false,rolcreaterole:false,rolbypassrls:false});
 await assert.rejects(pool.query('DELETE FROM mg_g03_qa.incident'),e=>e.code==='42501');
 await assert.rejects(pool.query('DELETE FROM mg_g03_qa.outbox'),e=>e.code==='42501');
});
test('A1 creates exactly one incident and two unsent channel records',async()=>{
 const p=await save(101,'A1');
 assert.equal(p.status,'PG17_COMMITTED_SYNTHETIC');
 assert.equal(p.notificationsSent,0);assert.equal(p.realDeliveryConfirmed,false);
 assert.deepEqual(await counts(101),{incidents:1,outbox:2});
 const rows=await pool.query('SELECT channel,state,attempt_count FROM mg_g03_qa.outbox WHERE window_index=101 ORDER BY channel');
 assert.deepEqual(rows.rows.map(r=>r.state),['QUEUED_SIMULATED','QUEUED_SIMULATED']);
 assert.deepEqual(rows.rows.map(r=>r.attempt_count),[0,0]);
});
test('duplicate same signal/window does not duplicate incident or outbox',async()=>{
 const x=await save(101,'A1');
 assert.deepEqual([x.incidentsInserted,x.outboxRowsInserted],[0,0]);
 assert.deepEqual(await counts(101),{incidents:1,outbox:2});
});
test('16 concurrent writers on same incident are atomic and idempotent',async()=>{
 const attempts=await Promise.all(Array.from({length:16},()=>save(102,'A1')));
 assert.ok(attempts.every(r=>r.status==='PG17_COMMITTED_SYNTHETIC'));
 assert.equal(attempts.reduce((t,r)=>t+r.incidentsInserted,0),1);
 assert.equal(attempts.reduce((t,r)=>t+r.outboxRowsInserted,0),2);
 assert.deepEqual(await counts(102),{incidents:1,outbox:2});
});
test('injected failure after incident INSERT rolls entire transaction back',async()=>{
 const p=await save(103,'A1',{injectRollbackAfterIncident:true});
 assert.equal(p.status,'PG17_DENIED_OR_ROLLED_BACK');
 assert.deepEqual(await counts(103),{incidents:0,outbox:0});
});
test('A2 independent window persists precisely two unsent channel records',async()=>{
 const p=await save(104,'A2');
 assert.deepEqual([p.incidentsInserted,p.outboxRowsInserted],[1,2]);
 assert.deepEqual(await counts(104),{incidents:1,outbox:2});
});
test('separate Node process sees confirmed records without process-local state',async()=>{
 const snippet="const{Pool}=require('pg');const p=new Pool({host:'127.0.0.1',port:Number(process.env.G03_PG_PORT),user:'mg_g03_qa_operator',password:process.env.G03_PG_PASS,database:'qa_ledger'});p.query('SELECT count(*)::int n FROM mg_g03_qa.outbox WHERE window_index=102').then(r=>{console.log(r.rows[0].n);return p.end()}).catch(()=>process.exit(2));";
 const read=execFileSync(process.execPath,['-e',snippet],{encoding:'utf8',timeout:12000,
  env:{...process.env,NODE_PATH:process.env.NODE_PATH}}).trim();
 assert.equal(read,'2');
});
test('two concurrent workers lease different channel rows, third finds none',async()=>{
 await save(105,'A1');
 const [a,b]=await Promise.all([lab.claim(105),lab.claim(105)]);
 assert.equal(a.status,'LEASED_SIMULATED');
 assert.equal(b.status,'LEASED_SIMULATED');
 assert.notEqual(a.channel,b.channel);
 assert.notEqual(a.claimToken,b.claimToken);
 assert.equal((await lab.claim(105)).status,'NO_ELIGIBLE_SIMULATED_WORK');
 assert.equal(a.notificationsSent,0);
 assert.equal(b.notificationsSent,0);
});
test('replaying stale claim token cannot acknowledge another lease',async()=>{
 await save(106,'A2');
 const a=await lab.claim(106);
 assert.equal(a.status,'LEASED_SIMULATED');
 const forged=await lab.settle({windowIndex:106,signal:a.signal,
  channel:a.channel,claimToken:'00000000-0000-4000-8000-000000000000',
  outcome:'SIMULATED_ACCEPTED'});
 assert.equal(forged.status,'STALE_OR_DUPLICATE_TOKEN_REJECTED');
 const ok=await lab.settle({windowIndex:106,signal:a.signal,
  channel:a.channel,claimToken:a.claimToken,outcome:'SIMULATED_ACCEPTED'});
 assert.equal(ok.status,'SETTLED_SIMULATED');
 assert.equal(ok.state,'ACCEPTED_SIMULATED');
 assert.equal(ok.realDeliveryConfirmed,false);
 assert.equal((await lab.settle({windowIndex:106,signal:a.signal,
  channel:a.channel,claimToken:a.claimToken,outcome:'SIMULATED_ACCEPTED'})).status,
  'STALE_OR_DUPLICATE_TOKEN_REJECTED');
});
test('expired simulated lease is reclaimed; old token rejected',async()=>{
 await save(107,'A1');
 const first=await lab.claim(107);
 assert.equal(first.status,'LEASED_SIMULATED');
 await pool.query("UPDATE mg_g03_qa.outbox SET lease_until=clock_timestamp()-interval '2 seconds' WHERE window_index=$1 AND signal=$2 AND channel=$3",[107,first.signal,first.channel]);
 const second=await lab.claim(107);
 assert.equal(second.status,'LEASED_SIMULATED');
 assert.equal(second.channel,first.channel);
 assert.equal(second.attemptCount,2);
 assert.notEqual(second.claimToken,first.claimToken);
 assert.equal((await lab.settle({windowIndex:107,signal:first.signal,
   channel:first.channel,claimToken:first.claimToken,outcome:'SIMULATED_ACCEPTED'})).status,
   'STALE_OR_DUPLICATE_TOKEN_REJECTED');
 const s=await lab.settle({windowIndex:107,signal:second.signal,channel:second.channel,
   claimToken:second.claimToken,outcome:'SIMULATED_PERMANENT_FAILURE'});
 assert.equal(s.state,'TERMINAL_SIMULATED');
});
test('transient simulated failure retries max 3 then terminal, no actual send',async()=>{
 await save(108,'A1');
 let channel='';
 for(let i=1;i<=3;i++){
  const attempt=await lab.claim(108);
  assert.equal(attempt.status,'LEASED_SIMULATED');
  if(!channel)channel=attempt.channel;
  assert.equal(attempt.channel,channel);
  assert.equal(attempt.attemptCount,i);
  const settled=await lab.settle({windowIndex:108,signal:attempt.signal,
   channel:attempt.channel,claimToken:attempt.claimToken,outcome:'SIMULATED_TRANSIENT_FAILURE'});
  assert.equal(settled.state,i===3?'TERMINAL_SIMULATED':'QUEUED_SIMULATED');
  assert.equal(settled.notificationsSent,0);
 }
 const q=await pool.query('SELECT attempt_count,state FROM mg_g03_qa.outbox WHERE window_index=108 AND channel=$1',[channel]);
 assert.deepEqual(q.rows[0],{attempt_count:3,state:'TERMINAL_SIMULATED'});
});
test('malformed snapshots, personal fields and unsupported signals rejected before insert',async()=>{
 const base=snapshot('A1');
 assert.equal((await lab.persist({windowIndex:109,snapshot:{...base,token:'secret'}})).status,'REJECTED_UNSAFE_SNAPSHOT');
 assert.equal((await lab.persist({windowIndex:109,snapshot:{...base,email:'n@example.invalid'}})).status,'REJECTED_UNSAFE_SNAPSHOT');
 assert.equal((await lab.persist({windowIndex:-1,snapshot:base})).status,'REJECTED_INPUT');
 assert.deepEqual(await counts(109),{incidents:0,outbox:0});
});
test('A3 is not inserted based on synthetic missing-telemetry assertion',async()=>{
 const p=await lab.persist({windowIndex:110,snapshot:snapshot('A1')});
 assert.equal(p.status,'PG17_COMMITTED_SYNTHETIC');
 const r=await pool.query("SELECT count(*)::int n FROM mg_g03_qa.incident WHERE window_index=110 AND signal='A3'");
 assert.equal(r.rows[0].n,0);
});
test('no actual providers, HTTP, email, WhatsApp or background sending in QA adapter',()=>{
 const source=readFileSync(resolve(__dirname,'../qa/g03-pg17-durable-outbox-lab.cjs'),'utf8');
 for(const s of ["require('http')","require('https')","require('node:net')",
 "require('nodemailer')","require('resend')","process.env","fetch(","setInterval(","setTimeout("])
  assert.equal(source.includes(s),false,s);
 assert.equal(createG03Pg17OutboxLab(pool).settle instanceof Function,true);
});
