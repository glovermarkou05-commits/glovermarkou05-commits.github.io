'use strict';
// G25 integration reads only G23 fictional data in throwaway CI PostgreSQL 17.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {generateKeyPairSync,sign,createHash}=require('node:crypto');
const {mapG23DisposableAuditRows}=
 require('../qa/g24-disposable-audit-row-mapper.cjs');
const {chainRoot,checkpointBytes,QA}=require(
 '../server/g24-owner-full-delta-witness.cjs');
const {createG25SyntheticCustody,initialG25SyntheticState,ZERO}=
 require('../server/g25-synthetic-external-custody.cjs');
if(process.env.CI!=='true'||process.env.G20_DISPOSABLE_ONLY!=='1'||
 process.env.G21_DISPOSABLE_ONLY!=='1'||process.env.G23_DISPOSABLE_ONLY!=='1'||
 process.env.G24_DISPOSABLE_ONLY!=='1'||process.env.G25_DISPOSABLE_ONLY!=='1'||
 process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||
 process.env.PGUSER!=='postgres'||process.env.PGDATABASE!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G25_PG17_DISPOSABLE_ONLY');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G25_HOSTED_CONNECTION_BLOCKED');
const now=Math.floor(Date.now()/1000);
const keypair=generateKeyPairSync('ed25519');
const STREAM='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const BATCH='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const COMMIT='11111111-1111-4111-8111-111111111111';
function retrieve(id){
 const sql=readFileSync(resolve(__dirname,
  '../qa/g24-disposable-audit-export-readonly.sql'),'utf8')
 .replace('77777777-7777-4777-8777-777777777777',id);
 const r=spawnSync('psql',['-X','-w','-q','-A','-t',
  '-v','ON_ERROR_STOP=1','-c',sql],{
  encoding:'utf8',env:{...process.env,PGSSLMODE:'disable'},timeout:15000
 });
 assert.equal(r.status,0,String(r.stderr).slice(0,350));
 return mapG23DisposableAuditRows(JSON.parse(String(r.stdout).trim()));
}
function lab(){
 let state=initialG25SyntheticState(),writes=0;
 const store={
  async load(){return structuredClone(state);},
  async compareAndSwap(version,next){
   if(state.revision!==version)return false;
   state=structuredClone(next);writes++;
   return true;
  }
 };
 return {
  api:createG25SyntheticCustody({
   scope:'G25_SYNTHETIC_CUSTODY_QA_ONLY',projectRef:QA,
   streamId:STREAM,witnessId:'g25-ci-disposable-witness',
   witnessPublicKeyPem:keypair.publicKey.export({type:'spki',format:'pem'}),
   witnessKeyFingerprint:createHash('sha256').update(
    keypair.publicKey.export({type:'spki',format:'der'})).digest('hex'),
   store,nowSec:()=>now
  }),
  writes:()=>writes,state:()=>structuredClone(state)
 };
}
function envelope(events){
 const checkpoint={version:2,projectRef:QA,
  schema:'mg_qa_owner_permissions',streamId:STREAM,
  batchId:BATCH,witnessId:'g25-ci-disposable-witness',
  previousCheckpointDigest:ZERO,eventCount:events.length,
  firstChangeId:events[0].changeId,lastChangeId:events.at(-1).changeId,
  rootHash:chainRoot(events),issuedAtSec:now+1};
 const signatureBase64url=sign(null,checkpointBytes(checkpoint),
  keypair.privateKey).toString('base64url');
 return{
  deliverySeq:1,sourceCommitRef:COMMIT,
  sourceCommitAsserted:true,batchId:BATCH,
  receipt:{events,checkpoint,signatureBase64url}
 };
}
test('01 five real PG17 G23 synthetic audit rows accepted by G25 custody mock',async()=>{
 const events=retrieve('77777777-7777-4777-8777-777777777777');
 assert.equal(events.length,5);
 const x=lab(),r=await x.api.ingest(envelope(events));
 assert.equal(r.code,'G25_SYNTHETIC_CUSTODY_ADVANCED_NO_GO');
 assert.equal(r.ok,true);
 assert.equal(r.durableExternalStorageVerified,false);
 assert.equal(r.productionAuthorized,false);
 assert.equal(x.state().lastChangeId,events.at(-1).changeId);
});
test('02 exact redelivery of PG17 owner audit batch is idempotent',async()=>{
 const x=lab(),d=envelope(retrieve('77777777-7777-4777-8777-777777777777'));
 await x.api.ingest(d);
 assert.equal((await x.api.ingest(d)).code,
  'G25_DUPLICATE_DELIVERY_IDEMPOTENT_NO_WRITE');
 assert.equal(x.writes(),1);
});
test('03 modified actual PG17 previousActions loses signed chain integrity',async()=>{
 const x=lab(),d=envelope(retrieve('77777777-7777-4777-8777-777777777777'));
 // The G24 mapper deliberately freezes source records; mutate a hostile copy.
 d.receipt.events=structuredClone(d.receipt.events);
 d.receipt.events[1].previousActions=['billing'];
 assert.equal((await x.api.ingest(d)).code,
  'G25_V2_SIGNATURE_OR_ANCHOR_INVALID');
 assert.equal(x.writes(),0);
});
test('04 G21 historical events lacking privilege deltas denied by custody',async()=>{
 const x=lab(),d=envelope(retrieve('99999999-9999-4999-8999-999999999999'));
 assert.equal((await x.api.ingest(d)).code,
  'G25_V2_SIGNATURE_OR_ANCHOR_INVALID');
});
test('05 synthetic source watermark comparison detects declared lost delivery only',async()=>{
 const x=lab(),d=envelope(retrieve('77777777-7777-4777-8777-777777777777'));
 await x.api.ingest(d);
 const r=await x.api.reconcileSyntheticWatermark({
  lastDeliverySeq:2,lastChangeId:x.state().lastChangeId+5
 });
 assert.equal(r.code,'G25_SYNTHETIC_FEED_BEHIND_SOURCE_WATERMARK');
 assert.equal(r.sourceCompletenessVerified,false);
});
