'use strict';
// G03: OFFLINE DRILL, two disposable PostgreSQL 17 servers. NOT PRODUCTION.
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {readFileSync,writeFileSync}=require('node:fs');
const {Pool}=require('pg');
const {createV96PrivateObserver}=require('../server/v96-private-observability.cjs');
const {createG03Pg17OutboxLab}=require('../qa/g03-pg17-durable-outbox-lab.cjs');

const required={
 CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
 GITHUB_REF:'refs/heads/qa/mg-g03-dr-recovery-20261205',
 G03_DR_SCOPE:'ONLY_TWO_DISPOSABLE_PG17_SERVERS',
 G03_PG_DB:'qa_ledger',
 G03_PG_PASS:'g03-disposable-operator-not-secret'
};
for(const [k,v] of Object.entries(required)){
 if(process.env[k]!==v)throw Error('G03_DR_BLOCKED_BAD_ENV_'+k);
}
const unwanted=['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL','SUPABASE_SERVICE_ROLE_KEY',
 'SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL','PGHOST','PGSERVICE','PGUSER'];
for(const k of unwanted)if(process.env[k])throw Error('G03_DR_BLOCKED_EXTERNAL_CONFIG_'+k);
if(!/^\d{2,5}$/.test(process.env.G03_PG_PORT||'')||
 !/\/[a-zA-Z0-9_/-]*g03-dr-[a-zA-Z0-9_-]+\/expected\.sha$/.test(process.env.G03_DR_DIGEST_FILE||''))
 throw Error('G03_DR_BLOCKED_PORT_OR_TEMP_DIGEST');
const mode=process.argv[2];
if(!['seed','verify'].includes(mode))throw Error('G03_DR_BLOCKED_BAD_MODE');
const pool=new Pool({host:'127.0.0.1',port:Number(process.env.G03_PG_PORT),
 database:'qa_ledger',user:'mg_g03_qa_operator',password:process.env.G03_PG_PASS,
 max:3,connectionTimeoutMillis:4000,query_timeout:6000,statement_timeout:5000,
 application_name:'mg_g03_dr_qa_'+mode});
const lab=createG03Pg17OutboxLab(pool);
function snapshot(signal){
 const obs=createV96PrivateObserver({now:()=>65000});
 for(let i=0;i<(signal==='A1'?19:18);i++)
  obs.observe({event:'completed',status:200,durationBucketMs:10});
 for(let i=0;i<(signal==='A1'?1:2);i++)
  obs.observe(signal==='A1'?
   {event:'completed',status:503,durationBucketMs:10}:
   {event:'rate_limited',status:429,durationBucketMs:0});
 const snap=obs.snapshot();
 assert.equal(snap.candidateSignals[signal],true);
 return snap;
}
const incs=[3101,3102,3103];
async function fetchState(){
 const incidents=await pool.query(
  'SELECT window_index,signal,severity,created_at::text AS created_at FROM mg_g03_qa.incident ORDER BY window_index,signal');
 const outbox=await pool.query(
  'SELECT window_index,signal,channel,state,attempt_count,claim_token::text AS claim_token,lease_until::text AS lease_until,created_at::text AS created_at FROM mg_g03_qa.outbox ORDER BY window_index,signal,channel');
 assert.equal(incidents.rowCount,3,'exact incident count');
 assert.equal(outbox.rowCount,6,'exact outbox count');
 assert.deepEqual(incidents.rows.map(x=>x.window_index),incs);
 for(const row of outbox.rows){
  assert.ok(incs.includes(row.window_index));
  assert.equal(row.signal,row.window_index===3102?'A2':'A1');
  assert.ok(['WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL'].includes(row.channel));
 }
 return {incidents:incidents.rows,outbox:outbox.rows};
}
function one(rows,windowIndex,channel){
 const r=rows.find(x=>x.window_index===windowIndex&&x.channel===channel);
 assert.ok(r);return r;
}
async function checkExpectedState(state){
 const o=state.outbox;
 const x=one(o,3101,'TRANSACTIONAL_EMAIL');
 assert.equal(x.state,'ACCEPTED_SIMULATED');assert.equal(x.attempt_count,1);
 assert.equal(one(o,3101,'WHATSAPP_BUSINESS_PLATFORM').state,'QUEUED_SIMULATED');
 const y=one(o,3102,'TRANSACTIONAL_EMAIL');
 assert.equal(y.state,'TERMINAL_SIMULATED');assert.equal(y.attempt_count,1);
 const leased=one(o,3102,'WHATSAPP_BUSINESS_PLATFORM');
 assert.equal(leased.state,'LEASED_SIMULATED');assert.equal(leased.attempt_count,1);
 assert.ok(leased.claim_token);assert.ok(new Date(leased.lease_until).getTime()<Date.now());
 const z=one(o,3103,'TRANSACTIONAL_EMAIL');
 assert.equal(z.state,'QUEUED_SIMULATED');assert.equal(z.attempt_count,1);
 assert.equal(one(o,3103,'WHATSAPP_BUSINESS_PLATFORM').state,'QUEUED_SIMULATED');
}
async function verifyPrerequisites(){
 const q=await pool.query("SELECT current_database() AS db,current_user,current_setting('server_version') AS version");
 assert.equal(q.rows[0].db,'qa_ledger');
 assert.equal(q.rows[0].current_user,'mg_g03_qa_operator');
 assert.match(q.rows[0].version,/^17\./);
 await assert.rejects(pool.query('DELETE FROM mg_g03_qa.outbox'),e=>e.code==='42501');
}
async function runSeed(){
 await verifyPrerequisites();
 for(const [index,signal] of [[3101,'A1'],[3102,'A2'],[3103,'A1']]){
  const x=await lab.persist({windowIndex:index,snapshot:snapshot(signal)});
  assert.equal(x.status,'PG17_COMMITTED_SYNTHETIC');
  assert.equal(x.incidentsInserted,1);assert.equal(x.outboxRowsInserted,2);
  assert.equal(x.notificationsSent,0);
 }
 const a=await lab.claim(3101);assert.equal(a.status,'LEASED_SIMULATED');
 assert.equal(a.channel,'TRANSACTIONAL_EMAIL');
 const accepted=await lab.settle({...a,outcome:'SIMULATED_ACCEPTED'});
 // API contract requires only selected fields.
 assert.equal(accepted.status,'SETTLE_REJECTED'); // extra fields must fail closed
 const ac=await lab.settle({windowIndex:a.windowIndex,signal:a.signal,channel:a.channel,
  claimToken:a.claimToken,outcome:'SIMULATED_ACCEPTED'});
 assert.equal(ac.state,'ACCEPTED_SIMULATED');
 const b=await lab.claim(3102);assert.equal(b.channel,'TRANSACTIONAL_EMAIL');
 const bt=await lab.settle({windowIndex:b.windowIndex,signal:b.signal,channel:b.channel,
  claimToken:b.claimToken,outcome:'SIMULATED_PERMANENT_FAILURE'});
 assert.equal(bt.state,'TERMINAL_SIMULATED');
 const leased=await lab.claim(3102);assert.equal(leased.channel,'WHATSAPP_BUSINESS_PLATFORM');
 // A simulated worker crashes: lease becomes expired without a notification.
 const changed=await pool.query(
  "UPDATE mg_g03_qa.outbox SET lease_until=clock_timestamp()-interval '15 seconds' WHERE window_index=$1 AND signal=$2 AND channel=$3 AND claim_token=$4::uuid RETURNING state",
  [leased.windowIndex,leased.signal,leased.channel,leased.claimToken]);
 assert.equal(changed.rowCount,1);
 const c=await lab.claim(3103);assert.equal(c.channel,'TRANSACTIONAL_EMAIL');
 const transient=await lab.settle({windowIndex:c.windowIndex,signal:c.signal,channel:c.channel,
  claimToken:c.claimToken,outcome:'SIMULATED_TRANSIENT_FAILURE'});
 assert.equal(transient.state,'QUEUED_SIMULATED');
 const state=await fetchState();await checkExpectedState(state);
 const digest=createHash('sha256').update(JSON.stringify(state)).digest('hex');
 writeFileSync(process.env.G03_DR_DIGEST_FILE,digest+'\n',{flag:'wx',mode:0o600});
 console.log('G03_DR_PASS: SOURCE_SQL_STATE_SEEDED_3_INCIDENTS_6_OUTBOX');
 console.log('G03_DR_PASS: SIMULATED_ACCEPTED_TERMINAL_QUEUED_AND_EXPIRED_LEASE');
 console.log('G03_DR_PASS: RESTRICTED_OPERATOR_AND_NO_SEND');
}
async function runVerify(){
 await verifyPrerequisites();
 const state=await fetchState();await checkExpectedState(state);
 const digest=createHash('sha256').update(JSON.stringify(state)).digest('hex');
 const expected=readFileSync(process.env.G03_DR_DIGEST_FILE,'utf8').trim();
 assert.match(expected,/^[0-9a-f]{64}$/);
 assert.equal(digest,expected,'recovered logical snapshot differs');
 console.log('G03_DR_PASS: RESTORE_LOGICAL_SHA256_EQUAL');
 // Cross-process idempotency after restoration.
 for(const [index,signal] of [[3101,'A1'],[3102,'A2'],[3103,'A1']]){
  const r=await lab.persist({windowIndex:index,snapshot:snapshot(signal)});
  assert.deepEqual([r.incidentsInserted,r.outboxRowsInserted],[0,0]);
  assert.equal(r.notificationsSent,0);
 }
 console.log('G03_DR_PASS: REPLAY_SUPPRESSED_NO_NEW_OUTBOX');
 // Recover expired lease, explicitly rejecting token in the backed-up state.
 const old=one(state.outbox,3102,'WHATSAPP_BUSINESS_PLATFORM');
 const reclaimed=await lab.claim(3102);
 assert.equal(reclaimed.status,'LEASED_SIMULATED');
 assert.equal(reclaimed.channel,'WHATSAPP_BUSINESS_PLATFORM');
 assert.equal(reclaimed.attemptCount,2);
 assert.notEqual(reclaimed.claimToken,old.claim_token);
 const stale=await lab.settle({windowIndex:3102,signal:'A2',channel:reclaimed.channel,
  claimToken:old.claim_token,outcome:'SIMULATED_ACCEPTED'});
 assert.equal(stale.status,'STALE_OR_DUPLICATE_TOKEN_REJECTED');
 const terminal=await lab.settle({windowIndex:3102,signal:'A2',channel:reclaimed.channel,
  claimToken:reclaimed.claimToken,outcome:'SIMULATED_PERMANENT_FAILURE'});
 assert.equal(terminal.state,'TERMINAL_SIMULATED');
 const accepted=await pool.query(
  "SELECT count(*)::int AS n FROM mg_g03_qa.outbox WHERE state='ACCEPTED_SIMULATED'");
 assert.equal(accepted.rows[0].n,1);
 console.log('G03_DR_PASS: EXPIRED_LEASE_RECLAIMED_STALE_TOKEN_REJECTED');
 console.log('G03_DR_PASS: PREVIOUS_ACCEPTED_STAYS_ACCEPTED');
 console.log('G03_DR_RESULT: TWO_DISPOSABLE_PG17_RESTORE_PASS; SIMULATED_DELIVERIES_ZERO; BACKUP_ENCRYPTION=NOT_TESTED; REAL_PROVIDER_ACK=NOT_TESTED; PITR=NOT_TESTED; V67=0/32; PRODUCTION=NO_GO');
}
(async()=>{
 try{if(mode==='seed')await runSeed();else await runVerify();}
 catch(e){console.error('G03_DR_FAILED: '+(e?.code==='42501'?'UNEXPECTED_ROLE_DENIAL':
  e?.message?.slice(0,130)||'ASSERTION'));process.exitCode=1;}
 finally{await pool.end();}
})();
