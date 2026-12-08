'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,createHash,sign}=require('node:crypto');
const {
 createG25SyntheticCustody,initialG25SyntheticState,
 validState,ZERO,QA
}=require('../server/g25-synthetic-external-custody.cjs');
const {
 chainRoot,checkpointBytes
}=require('../server/g24-owner-full-delta-witness.cjs');
const NOW=2000000000,US=NOW*1000000;
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const STREAM='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const B1='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const B2='ffffffff-ffff-4fff-8fff-ffffffffffff';
const COMMIT1='11111111-1111-4111-8111-111111111111';
const COMMIT2='22222222-2222-4222-8222-222222222222';
const pair=generateKeyPairSync('ed25519');
const other=generateKeyPairSync('ed25519');
const pub=pair.publicKey.export({type:'spki',format:'pem'});
const fingerprint=createHash('sha256').update(
 pair.publicKey.export({type:'spki',format:'der'})).digest('hex');
function insertion(){
 return{ordinal:1,changeId:5,subject:USER,organizationId:ORG,siteId:SITE,
  actor:'mg_qa_owner_maintainer',operation:'INSERT',
  previousSubject:null,previousOrganizationId:null,previousSiteId:null,
  previousActive:null,currentActive:true,
  previousActions:null,currentActions:['publish'],
  previousNotBeforeUs:null,currentNotBeforeUs:US-100000000,
  previousNotAfterUs:null,currentNotAfterUs:US+100000000,
  previousRevokedUs:null,currentRevokedUs:null,observedAtUs:US-20000000};
}
function update(){
 return{...insertion(),operation:'UPDATE',changeId:8,
  previousSubject:USER,previousOrganizationId:ORG,previousSiteId:SITE,
  previousActive:true,currentActive:false,
  previousActions:['publish'],currentActions:['billing','publish'],
  previousNotBeforeUs:US-100000000,
  currentNotBeforeUs:US-100000000,
  previousNotAfterUs:US+100000000,
  currentNotAfterUs:US+50000000,
  previousRevokedUs:null,currentRevokedUs:US-10000000,
  observedAtUs:US-10000000};
}
function delivery({seq=1,batchId=B1,commitRef=COMMIT1,
 previousDigest=ZERO,events=[insertion()],sourceCommitAsserted=true,
 signatureKey=pair.privateKey,issuedAtSec=NOW-5}={}){
 const checkpoint={version:2,projectRef:QA,
  schema:'mg_qa_owner_permissions',streamId:STREAM,
  batchId,witnessId:'g25-ci-synthetic-witness',
  previousCheckpointDigest:previousDigest,eventCount:events.length,
  firstChangeId:events[0].changeId,lastChangeId:events.at(-1).changeId,
  rootHash:chainRoot(events),issuedAtSec};
 return{
  deliverySeq:seq,sourceCommitRef:commitRef,sourceCommitAsserted,batchId,
  receipt:{events,checkpoint,signatureBase64url:sign(
   null,checkpointBytes(checkpoint),signatureKey).toString('base64url')}
 };
}
function lab(config={}){
 let state=structuredClone(config.initialState??initialG25SyntheticState());
 let writes=0;let reads=0;let outage=false;let conflict=false;
 let throwBefore=false;let throwAfter=false;
 const store={
  async load(){reads++;if(outage)throw Error('hidden-database-credential');return structuredClone(state);},
  async compareAndSwap(revision,next){
   if(outage||throwBefore)throw Error('hidden-state-write-error');
   if(conflict||state.revision!==revision)return false;
   state=structuredClone(next);writes++;
   if(throwAfter)throw Error('result-unknown');
   return true;
  }
 };
 const make=(custom={})=>createG25SyntheticCustody({
  scope:'G25_SYNTHETIC_CUSTODY_QA_ONLY',projectRef:QA,
  streamId:STREAM,witnessId:'g25-ci-synthetic-witness',
  witnessPublicKeyPem:pub,witnessKeyFingerprint:fingerprint,
  store,nowSec:()=>NOW,...custom
 });
 const api=make();
 return{
  api,store,make,
  state:()=>structuredClone(state),writes:()=>writes,reads:()=>reads,
  setState:v=>{state=structuredClone(v)},
  setOutage:x=>outage=x,setConflict:x=>conflict=x,
  setThrowBefore:x=>throwBefore=x,setThrowAfter:x=>throwAfter=x
 };
}
const checkNoGo=x=>{
 assert.equal(x.productionAuthorized,false);
 assert.equal(x.sourceCompletenessVerified,false);
 assert.equal(x.realCDCConnected,false);
 assert.equal(x.realWitnessConnected,false);
 assert.equal(x.durableExternalStorageVerified,false);
 assert.equal(x.immutableWORMVerified,false);
 assert.equal(x.externalAntiRollbackAnchorVerified,false);
 assert.equal(x.realV98Pass,false);
 assert.equal(x.formalV67Pass,0);
 assert.equal(x.decision,'NO_GO');
 assert.ok(Object.isFrozen(x));
};
const first=()=>delivery();
async function second(l){
 const digest=l.state().checkpointDigest;
 return delivery({seq:2,batchId:B2,commitRef:COMMIT2,
  previousDigest:digest,events:[update()]});
}
test('01 valid G24 V2 receipt advances synthetic custody, NEVER production',async()=>{
 const x=lab();
 const res=await x.api.ingest(first());
 assert.equal(res.ok,true);assert.equal(res.code,'G25_SYNTHETIC_CUSTODY_ADVANCED_NO_GO');
 checkNoGo(res);
 assert.equal(x.writes(),1);
 assert.equal(x.state().lastDeliverySeq,1);
 assert.equal(x.state().lastChangeId,5);
 assert.equal(x.state().records.length,1);
 assert.equal(x.api.readiness.realWitnessSignerConnected,false);
 assert.equal(x.api.readiness.productionAuthorized,false);
});
test('02 duplicate exact delivery idempotently acknowledged without second write',async()=>{
 const x=lab(),m=first();
 await x.api.ingest(m);
 const response=await x.api.ingest(m);
 assert.equal(response.code,'G25_DUPLICATE_DELIVERY_IDEMPOTENT_NO_WRITE');
 assert.equal(response.ok,true);assert.equal(x.writes(),1);checkNoGo(response);
});
test('03 conflicting duplicate of same delivery index rejected',async()=>{
 const x=lab(),m=first();await x.api.ingest(m);
 const replacement=structuredClone(m);
 replacement.sourceCommitRef=COMMIT2;
 assert.equal((await x.api.ingest(replacement)).code,
  'G25_REPLAY_OR_CONFLICTING_DELIVERY_DENIED');
 assert.equal(x.writes(),1);
});
test('04 changed signed payload with identical sequence and commit ref rejected',async()=>{
 const x=lab(),m=first();await x.api.ingest(m);
 const r=structuredClone(m);r.receipt.events[0].currentActions=['billing'];
 assert.equal((await x.api.ingest(r)).ok,false);assert.equal(x.writes(),1);
});
test('05 delivery index gap rejected even if source supplies a valid signed receipt',async()=>{
 const x=lab();const r=await x.api.ingest(
  delivery({seq:2,batchId:B2,commitRef:COMMIT2}));
 assert.equal(r.code,'G25_GAP_IN_ASSERTED_DELIVERY_SEQUENCE');
 assert.equal(x.writes(),0);
});
test('06 two signed receipts form monotonic chain in CAS custody mock',async()=>{
 const x=lab();
 assert.equal((await x.api.ingest(first())).ok,true);
 assert.equal((await x.api.ingest(await second(x))).ok,true);
 assert.equal(x.state().lastDeliverySeq,2);
 assert.equal(x.state().lastChangeId,8);
 assert.equal(x.state().records.length,2);
 assert.equal(x.state().revision,2);
});
test('07 G24 previous checkpoint anchor mismatch causes denial',async()=>{
 const x=lab();await x.api.ingest(first());
 const r=await x.api.ingest(delivery({
  seq:2,batchId:B2,commitRef:COMMIT2,
  previousDigest:'b'.repeat(64),events:[update()]}));
 assert.equal(r.code,'G25_V2_SIGNATURE_OR_ANCHOR_INVALID');
 assert.equal(x.writes(),1);
});
test('08 incomplete or edited signed G24 actions must not advance custody',async()=>{
 const x=lab();
 const edited=first();edited.receipt.events[0].currentActions=['members'];
 assert.equal((await x.api.ingest(edited)).ok,false);
 const missing=first();delete missing.receipt.events[0].currentNotBeforeUs;
 assert.equal((await x.api.ingest(missing)).ok,false);
 assert.equal(x.writes(),0);
});
test('09 unrecognized witness Ed25519 key or fingerprint rejected',async()=>{
 const x=lab({});const wrong=lab({
  });const api=wrong.make({witnessPublicKeyPem:other.publicKey.export(
    {type:'spki',format:'pem'})});
 assert.equal((await api.ingest(first())).code,'G25_V2_SIGNATURE_OR_ANCHOR_INVALID');
 assert.equal((await x.make({witnessKeyFingerprint:'f'.repeat(64)})
  .ingest(first())).ok,false);
});
test('10 untrusted sourceCommitted flag is never treated as independent evidence',async()=>{
 const x=lab();const r=await x.api.ingest(
  delivery({sourceCommitAsserted:false}));
 assert.equal(r.code,'G25_INVALID_INJECTED_DELIVERY');
 assert.equal(x.writes(),0);
});
test('11 injection of client metadata, site role or other message keys denied',async()=>{
 const x=lab();
 for(const obj of [
  {...first(),user_metadata:{role:'OWNER'}},
  {...first(),productionAuthorized:true},
  {...first(),role:'postgres'},
  {...first(),deliverySeq:'1'},
  {...first(),sourceCommitRef:'invalid'}
 ]){
  assert.equal((await x.api.ingest(obj)).code,'G25_INVALID_INJECTED_DELIVERY');
 }
 assert.equal(x.writes(),0);
});
test('12 batch ID mismatched to signed checkpoint denied before CAS',async()=>{
 const x=lab(),d=first();
 d.batchId=B2;
 assert.equal((await x.api.ingest(d)).code,'G25_ENVELOPE_BATCH_MISMATCH');
 assert.equal(x.writes(),0);
});
test('13 failed witness store read rejects and does not print secrets',async()=>{
 const x=lab();x.setOutage(true);
 const r=await x.api.ingest(first());
 assert.equal(r.code,'G25_STORE_STATE_UNAVAILABLE_OR_UNTRUSTED');
 assert.doesNotMatch(JSON.stringify(r),/hidden-database-credential/);
 checkNoGo(r);
});
test('14 inconsistent snapshot or altered history rejected before trusting an anchor',async()=>{
 const x=lab();await x.api.ingest(first());
 for(const mutate of [
  s=>{s.revision=99},
  s=>{s.records[0].lastChangeId=9},
  s=>{s.checkpointDigest='c'.repeat(64)},
  s=>{s.records[0].ownerAuthorized=true}
 ]){
  const s=x.state();mutate(s);x.setState(s);
  assert.equal((await x.api.ingest(await second(x))).code,
   'G25_STORE_STATE_UNAVAILABLE_OR_UNTRUSTED');
  x.setState({...s,revision:1,lastDeliverySeq:1,lastChangeId:5,
   checkpointDigest:s.records[0].checkpointDigest,
   records:[{...s.records[0],lastChangeId:5,
    ownerAuthorized:undefined}]});
  const cleaned=x.state();delete cleaned.records[0].ownerAuthorized;
  x.setState(cleaned);
 }
});
test('15 CAS conflict does not silently overwrite concurrent witness record',async()=>{
 const x=lab();x.setConflict(true);
 const r=await x.api.ingest(first());
 assert.equal(r.code,'G25_CONCURRENT_CUSTODY_VERSION_CONFLICT');
 assert.equal(x.writes(),0);
});
test('16 network-like write failure before persist is an UNKNOWN outcome, retry succeeds',async()=>{
 const x=lab();x.setThrowBefore(true);
 assert.equal((await x.api.ingest(first())).code,
  'G25_CUSTODY_COMMIT_OUTCOME_UNKNOWN');
 assert.equal(x.writes(),0);
 x.setThrowBefore(false);
 assert.equal((await x.api.ingest(first())).code,
  'G25_SYNTHETIC_CUSTODY_ADVANCED_NO_GO');
});
test('17 acknowledgement lost after simulated commit: retry is idempotent',async()=>{
 const x=lab();x.setThrowAfter(true);
 const m=first();
 assert.equal((await x.api.ingest(m)).code,
  'G25_CUSTODY_COMMIT_OUTCOME_UNKNOWN');
 assert.equal(x.writes(),1);
 x.setThrowAfter(false);
 assert.equal((await x.api.ingest(m)).code,
  'G25_DUPLICATE_DELIVERY_IDEMPOTENT_NO_WRITE');
 assert.equal(x.writes(),1);
});
test('18 reconstructing simulator with same injected state preserves monotonic anchor',async()=>{
 const x=lab(),d=first();
 await x.api.ingest(d);
 const newProcess=x.make();
 assert.equal((await newProcess.ingest(d)).code,
  'G25_DUPLICATE_DELIVERY_IDEMPOTENT_NO_WRITE');
 assert.equal((await newProcess.ingest(await second(x))).ok,true);
 assert.equal(x.writes(),2);
});
test('19 watermark above custody indicates UNDELIVERED SOURCE gap (only simulated)',async()=>{
 const x=lab();await x.api.ingest(first());
 const r=await x.api.reconcileSyntheticWatermark({
  lastDeliverySeq:2,lastChangeId:8
 });
 assert.equal(r.code,'G25_SYNTHETIC_FEED_BEHIND_SOURCE_WATERMARK');
 checkNoGo(r);
});
test('20 stale source watermark signals rollback or source inconsistency',async()=>{
 const x=lab();await x.api.ingest(first());
 const r=await x.api.reconcileSyntheticWatermark({
  lastDeliverySeq:0,lastChangeId:0
 });
 assert.equal(r.code,'G25_SYNTHETIC_SOURCE_WATERMARK_REGRESSED');
});
test('21 matching synthetic watermark NEVER proves origin completeness',async()=>{
 const x=lab();await x.api.ingest(first());
 const r=await x.api.reconcileSyntheticWatermark({
  lastDeliverySeq:1,lastChangeId:5
 });
 assert.equal(r.code,'G25_SYNTHETIC_WATERMARK_MATCH_NOT_COMPLETENESS');
 assert.equal(r.ok,true);checkNoGo(r);
});
test('22 fake source can sign a truncated stream: even accepted custody cannot prove completeness',async()=>{
 const x=lab();const m=first();
 assert.equal((await x.api.ingest(m)).ok,true);
 assert.equal(x.state().records.length,1);
 const r=await x.api.reconcileSyntheticWatermark({
  lastDeliverySeq:1,lastChangeId:5
 });
 assert.equal(r.ok,true);
 assert.equal(r.sourceCompletenessVerified,false);
});
test('23 the in-memory lab has a strict capacity and no dangerous pruning',async()=>{
 const record=i=>({deliverySeq:i,sourceCommitRef:COMMIT1,batchId:B1,
  checkpointDigest:'a'.repeat(64),receiptHash:'b'.repeat(64),
  lastChangeId:i});
 const state={revision:500,lastDeliverySeq:500,lastChangeId:500,
  checkpointDigest:'a'.repeat(64),records:Array.from({length:500},(_,i)=>record(i+1))};
 assert.equal(validState(state),true);
 const x=lab({initialState:state});
 const m=delivery({seq:501,events:[{...insertion(),changeId:501}]});
 assert.equal((await x.api.ingest(m)).code,
  'G25_SYNTHETIC_LEDGER_CAPACITY_REACHED');
});
test('24 strict scope and missing persistence dependencies fail closed',()=>{
 for(const opts of [
  {scope:'PRODUCTION'},
  {store:{}},
  {witnessId:'x'},
  {projectRef:'another-project'},
  {streamId:'not-uuid'}
 ]){
  const x=lab();
  assert.throws(()=>x.make(opts),TypeError);
 }
 assert.equal(validState(initialG25SyntheticState()),true);
});
