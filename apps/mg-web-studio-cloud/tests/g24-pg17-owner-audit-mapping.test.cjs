'use strict';
// G24 real *disposable PG17*, synthetic rows only; never hosted Supabase.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {generateKeyPairSync,createHash,sign}=require('node:crypto');
const {mapG23DisposableAuditRows,KEYS}=
 require('../qa/g24-disposable-audit-row-mapper.cjs');
const {verifyG24FullDeltaWitness,chainRoot,checkpointBytes,QA,SCHEMA}=
 require('../server/g24-owner-full-delta-witness.cjs');
if(process.env.CI!=='true'||process.env.G20_DISPOSABLE_ONLY!=='1'||
 process.env.G21_DISPOSABLE_ONLY!=='1'||process.env.G23_DISPOSABLE_ONLY!=='1'||
 process.env.G24_DISPOSABLE_ONLY!=='1'||process.env.PGHOST!=='127.0.0.1'||
 process.env.PGPORT!=='5432'||process.env.PGUSER!=='postgres'||
 process.env.PGDATABASE!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G24_DISPOSABLE_ONLY_NO_HOSTED_DATABASE');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G24_HOSTED_PROJECT_VARIABLE_FORBIDDEN');
const sqlPath=path.resolve(__dirname,'../qa/g24-disposable-audit-export-readonly.sql');
function select(sql){
 const result=spawnSync('psql',['-X','-w','-q','-A','-t',
  '-v','ON_ERROR_STOP=1','-c',sql],{
  encoding:'utf8',env:{...process.env,PGSSLMODE:'disable'},timeout:12000});
 assert.equal(result.status,0,String(result.stderr).slice(0,700));
 return String(result.stdout).trim();
}
function exportedSql(sql){
 const res=spawnSync('psql',['-X','-w','-q','-A','-t',
  '-v','ON_ERROR_STOP=1','-c',sql],{
  encoding:'utf8',env:{...process.env,PGSSLMODE:'disable'},timeout:12000});
 assert.equal(res.status,0,String(res.stderr).slice(0,700));
 return JSON.parse(String(res.stdout).trim());
}
function rows(){
 const sql=fs.readFileSync(sqlPath,'utf8');
 return exportedSql(sql);
}
const STREAM='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BATCH='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const pair=generateKeyPairSync('ed25519');
function signed(es){
 const now=Math.floor(Date.now()/1000);
 const cp={version:2,projectRef:QA,schema:SCHEMA,streamId:STREAM,
  batchId:BATCH,witnessId:'ci-disposable-witness',
  previousCheckpointDigest:'0'.repeat(64),eventCount:es.length,
  firstChangeId:es[0].changeId,lastChangeId:es.at(-1).changeId,
  rootHash:chainRoot(es),issuedAtSec:now+1};
 const signatureBase64url=sign(null,checkpointBytes(cp),
  pair.privateKey).toString('base64url');
 return{events:es,checkpoint:cp,signatureBase64url,
  publicKeyPem:pair.publicKey.export({type:'spki',format:'pem'}),
  expectedKeyFingerprint:createHash('sha256').update(
   pair.publicKey.export({type:'spki',format:'der'})).digest('hex'),
  expectedWitnessId:'ci-disposable-witness',expectedStreamId:STREAM,
  expectedBatchId:BATCH,expectedPreviousCheckpointDigest:'0'.repeat(64),
  expectedPreviousLastChangeId:0,nowSec:now};
}
test('01 read-only G24 SQL only runs against disposable PG17 and contains full G23 fields',()=>{
 assert.match(select('SHOW server_version'),/^17\./);
 const sql=fs.readFileSync(sqlPath,'utf8');
 const active=sql.replace(/--[^\n]*/g,'').trim();
 assert.match(active,/^SELECT\b/i);
 assert.equal((active.match(/;/g)||[]).length,1);
 assert.doesNotMatch(active,/\b(INSERT|UPDATE|DELETE|ALTER|DROP|GRANT|REVOKE|TRUNCATE)\b/i);
 assert.match(active,/old_allowed_actions/);
 assert.match(active,/new_not_after/);
 assert.match(active,/recorded_at/);
 assert.equal(KEYS.length,20);
});
test('02 five real G23 synthetic audit rows map to 21 canonical full-delta fields',()=>{
 const data=rows(),es=mapG23DisposableAuditRows(data);
 assert.equal(data.length,5);assert.equal(es.length,5);
 assert.deepEqual(es.map(x=>x.ordinal),[1,2,3,4,5]);
 assert.equal(es[0].operation,'INSERT');
 assert.equal(es[0].previousActions,null);
 assert.deepEqual(es[0].currentActions,['publish']);
 assert.deepEqual(es[1].previousActions,['publish']);
 assert.deepEqual(es[1].currentActions,['billing','members']);
 assert.equal(es.at(-1).currentActive,false);
 assert.ok(Number.isSafeInteger(es[0].observedAtUs));
 assert.ok(Object.isFrozen(es[0]));
});
test('03 real synthetic PostgreSQL G23 deltas create V2 verifiable witness, still NO_GO',()=>{
 const es=mapG23DisposableAuditRows(rows());
 const result=verifyG24FullDeltaWitness(signed(es));
 assert.equal(result.ok,true,result.code);
 assert.equal(result.code,'G24_OFFLINE_FULL_DELTA_RECEIPT_VERIFIED_NOT_AUTHORIZED');
 assert.equal(result.sourceIngestionVerified,false);
 assert.equal(result.productionAuthorized,false);
});
test('04 changes to exported real PG17 action or date fields break signed V2 proof',()=>{
 const es=mapG23DisposableAuditRows(rows());
 const x=signed(es);
 const changed=JSON.parse(JSON.stringify(es));
 changed[1].currentActions=['billing','publish'];
 assert.equal(verifyG24FullDeltaWitness({...x,events:changed}).ok,false);
 changed[1].currentActions=['billing','members'];
 changed[1].currentNotAfterUs+=1000;
 assert.equal(verifyG24FullDeltaWitness({...x,events:changed}).ok,false);
});
test('05 legacy G21 rows with no action/validity deltas cannot be falsely attested',()=>{
 const sql=fs.readFileSync(sqlPath,'utf8').replace(
  '77777777-7777-4777-8777-777777777777',
  '99999999-9999-4999-8999-999999999999');
 const data=exportedSql(sql);
 assert.equal(data.length,4);
 const es=mapG23DisposableAuditRows(data);
 assert.equal(es[0].currentActions,null);
 const result=verifyG24FullDeltaWitness(signed(es));
 assert.equal(result.ok,false);
 assert.equal(result.code,'G24_FULL_DELTA_EVENT_REJECTED');
});
