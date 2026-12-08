'use strict';
// All G27 tests run on fictional G26 SQLite files and test-only local signer.
// SAME GitHub Actions administrator controls both directories: NOT real trust.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {generateKeyPairSync}=require('node:crypto');
const {createG26DisposableSQLiteCustody}=
 require('../server/g26-disposable-sqlite-custody.cjs');
const {createG27SeparateAnchorVerifier,receiptDigest,QA,ZERO}=
 require('../server/g27-separate-authority-anchor-verifier.cjs');
if(process.env.CI!=='true'||process.env.G26_DISPOSABLE_ONLY!=='1'||
 process.env.G27_DISPOSABLE_ONLY!=='1'||!process.env.RUNNER_TEMP)
 throw Error('G27_CI_DISPOSABLE_ONLY');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G27_HOSTED_VARIABLE_FORBIDDEN');
const ROOT=path.resolve(process.env.RUNNER_TEMP);
const WORKER=path.resolve(__dirname,'../qa/g27-disposable-anchor-authority.cjs');
const STREAM='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const AUTHORITY='g27-ci-local-simulated-authority';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DIG='a'.repeat(64),DIG2='b'.repeat(64),HASH='c'.repeat(64);
const suite=i=>'g27-test-'+String(i).padStart(2,'0')+'-'+process.pid;
const g26=i=>createG26DisposableSQLiteCustody({
 scope:'G26_DISPOSABLE_SQLITE_ONLY',projectRef:QA,suiteId:suite(i)});
const twoFiles=i=>{
 const base=path.join(ROOT,'mg-g26-custody-'+suite(i));
 return [path.join(base,'ledger.sqlite3'),path.join(base,'witness.sqlite3')];
};
const authorityPath=i=>path.join(ROOT,'mg-g27-separate-anchor-'+suite(i));
const storedAnchor=(i,n)=>path.join(authorityPath(i),
 'anchor-'+String(n).padStart(6,'0')+'.json');
const advance=s=>{
 const r=s.revision+1;
 const rec={deliverySeq:r,sourceCommitRef:USER,batchId:USER,
  checkpointDigest:r===1?DIG:DIG2,receiptHash:HASH,lastChangeId:r*4+1};
 return{revision:r,lastDeliverySeq:r,lastChangeId:rec.lastChangeId,
  checkpointDigest:rec.checkpointDigest,records:[...s.records,rec]};
};
function witness(i,op,state){
 const input=op==='publish'?{op,suite:suite(i),state}:{op,suite:suite(i)};
 const x=spawnSync('node',[WORKER],{
  input:JSON.stringify(input),encoding:'utf8',timeout:15000,
  env:{PATH:process.env.PATH??'',CI:'true',
   G27_DISPOSABLE_ONLY:'1',RUNNER_TEMP:ROOT}
 });
 assert.equal(x.status,0,'G27 simulated witness process failed');
 return JSON.parse(x.stdout.trim());
}
function verifier(i,metadata,source=async()=>witness(i,'latest')){
 return createG27SeparateAnchorVerifier({
  scope:'G27_SIMULATED_AUTHORITY_OFFLINE_ONLY',projectRef:QA,
  streamId:STREAM,authorityId:AUTHORITY,
  pinnedPublicKeyPem:metadata.publicKeyPem,
  pinnedPublicKeyFingerprint:metadata.publicKeyFingerprint,
  fetchLatestReceipt:async()=>{
   const x=await source();
   if(x.ok!==true)throw Error('G27_INTERNAL_UNTRUSTED_AUTHORITY_ERROR');
   return x.receipt;
  },nowSec:()=>Math.floor(Date.now()/1000)
 });
}
const denied=(r,code)=>{assert.equal(r.ok,false);if(code)assert.equal(r.code,code);
 assert.equal(r.productionAuthorized,false);
 assert.equal(r.genuineIndependentAuthority,false);
 assert.equal(r.externalAntiRollbackAnchorVerified,false);};
async function initialize(i){
 const s=g26(i),old=await s.load();
 const meta=witness(i,'latest');
 assert.equal(meta.ok,true);
 assert.equal(typeof meta.publicKeyPem,'string','G27_META_PUBLIC_KEY_NOT_STRING');
 assert.ok(meta.publicKeyPem.length<4097,'G27_META_PUBLIC_KEY_OVERSIZE');
 assert.match(meta.publicKeyFingerprint,/^[0-9a-f]{64}$/,'G27_META_FINGERPRINT_INVALID');
 assert.equal(meta.receipt.anchor.projectRef,QA,'G27_META_QA_MISMATCH');
 assert.equal(meta.receipt.anchor.streamId,STREAM,'G27_META_STREAM_MISMATCH');
 return{s,old,meta,v:verifier(i,meta)};
}
async function commit(i){
 const a=await initialize(i);
 const next=advance(a.old);
 assert.equal(await a.s.compareAndSwap(0,next),true);
 const latest=witness(i,'publish',next);
 assert.equal(latest.ok,true,latest.code);
 return{...a,next,latest};
}
test('01 synthetic genesis signed receipt matches local genesis without authority claim',async()=>{
 const a=await initialize(1);
 const r=await a.v.assess(a.old);
 assert.equal(r.ok,true);assert.equal(r.code,'G27_SIMULATED_ANCHOR_MATCH_NO_GO');
 assert.equal(r.cryptographicAnchorValid,true);
 assert.equal(r.genuineIndependentAuthority,false);
 assert.equal(r.externallyGuaranteedHighestRevision,false);
 assert.equal(r.formalV67Pass,0);assert.equal(r.realV98Pass,false);
 assert.equal(a.v.readiness.realAuthoritySeparated,false);
});
test('02 local G26 commit plus signer checkpoint matches after process restart',async()=>{
 const a=await commit(2);
 const r=await a.v.assess(await g26(2).load());
 assert.equal(r.ok,true);assert.equal(r.productionAuthorized,false);
 assert.equal(a.latest.receipt.anchor.revision,1);
 assert.equal(a.latest.receipt.anchor.checkpointDigest,DIG);
});
test('03 rollback BOTH G26 SQLite files detected if simulated external anchor preserved',async()=>{
 const a=await initialize(3),files=twoFiles(3);
 const copies=files.map((p,n)=>{const dest=path.join(ROOT,'g27-backup-03-'+process.pid+'-'+n+'.sqlite3');fs.copyFileSync(p,dest);return dest;});
 const state=advance(a.old);
 assert.equal(await a.s.compareAndSwap(0,state),true);
 assert.equal(witness(3,'publish',state).ok,true);
 copies.forEach((p,n)=>fs.copyFileSync(p,files[n]));
 assert.deepEqual(await a.s.load(),a.old); // G26 alone misses complete rollback
 denied(await a.v.assess(await a.s.load()),'G27_LOCAL_HISTORY_ROLLED_BACK_DENIED');
});
test('04 local G26 commit not yet anchored must fail closed, not be accepted as authorized',async()=>{
 const a=await initialize(4);
 const state=advance(a.old);
 await a.s.compareAndSwap(0,state);
 denied(await a.v.assess(state),'G27_LOCAL_COMMITTED_BUT_UNANCHORED_DENIED');
 assert.equal(witness(4,'publish',state).ok,true);
 assert.equal((await a.v.assess(state)).ok,true);
});
test('05 ACK lost after G26 COMMIT leaves unanchored until independently retried',async()=>{
 const a=await initialize(5),s=createG26DisposableSQLiteCustody({
  scope:'G26_DISPOSABLE_SQLITE_ONLY',projectRef:QA,suiteId:suite(5),
  faultMode:'after_commit'});
 const next=advance(a.old);
 await assert.rejects(s.compareAndSwap(0,next),/G26_COMMIT_OUTCOME_UNKNOWN/);
 denied(await a.v.assess(await a.s.load()),'G27_LOCAL_COMMITTED_BUT_UNANCHORED_DENIED');
 assert.equal(witness(5,'publish',await a.s.load()).ok,true);
 assert.equal((await a.v.assess(await a.s.load())).ok,true);
});
test('06 termination before G26 COMMIT leaves genesis and genesis anchor matched',async()=>{
 const a=await initialize(6),crash=createG26DisposableSQLiteCustody({
  scope:'G26_DISPOSABLE_SQLITE_ONLY',projectRef:QA,suiteId:suite(6),
  faultMode:'before_commit'});
 await assert.rejects(crash.compareAndSwap(0,advance(a.old)),/G26_COMMIT_OUTCOME_UNKNOWN/);
 assert.deepEqual(await a.s.load(),a.old);
 assert.equal((await a.v.assess(a.old)).ok,true);
});
test('07 signed receipt tampering after publication is rejected',async()=>{
 const a=await commit(7);
 const forged=structuredClone(a.latest);
 forged.receipt.anchor.checkpointDigest='f'.repeat(64);
 denied(await verifier(7,a.meta,async()=>forged).assess(a.next),
  'G27_ANCHOR_SIGNATURE_OR_KEY_REJECTED');
});
test('08 wrong Ed25519 public key or fingerprint cannot validate witness',async()=>{
 const a=await commit(8);
 const other=generateKeyPairSync('ed25519');
 denied(await verifier(8,{...a.meta,
  publicKeyPem:other.publicKey.export({type:'spki',format:'pem'})})
  .assess(a.next),'G27_ANCHOR_SIGNATURE_OR_KEY_REJECTED');
 denied(await verifier(8,{...a.meta,publicKeyFingerprint:'f'.repeat(64)})
  .assess(a.next),'G27_ANCHOR_SIGNATURE_OR_KEY_REJECTED');
});
test('09 missing or inaccessible simulated witness fails closed',async()=>{
 const a=await initialize(9);
 denied(await verifier(9,a.meta,async()=>{throw Error('secret-nonpublic');})
  .assess(a.old),'G27_AUTHORITY_UNAVAILABLE_NO_GO');
});
test('10 extra fields and invalid schema are rejected before signature',async()=>{
 const a=await initialize(10);
 const altered=structuredClone(a.meta);
 altered.receipt.anchor.authorized=true;
 denied(await verifier(10,a.meta,async()=>altered).assess(a.old),
  'G27_MISSING_OR_MALFORMED_ANCHOR');
});
test('11 tampering same revision local digest yields divergence',async()=>{
 const a=await commit(11);
 const forged=structuredClone(a.next);
 forged.records[0].checkpointDigest='f'.repeat(64);
 forged.checkpointDigest='f'.repeat(64);
 denied(await a.v.assess(forged),'G27_LOCAL_ANCHOR_DIVERGENCE_DENIED');
});
test('12 invalid local G25 snapshot fails before fetching authority',async()=>{
 const a=await initialize(12);
 denied(await a.v.assess({...a.old,productionAuthorized:true}),
  'G27_UNTRUSTED_LOCAL_STATE');
});
test('13 authority archive links previous signed receipt digest across two changes',async()=>{
 const a=await commit(13);
 const b=advance(a.next);
 assert.equal(await a.s.compareAndSwap(1,b),true);
 const nextReceipt=witness(13,'publish',b);
 assert.equal(nextReceipt.ok,true);
 assert.equal(nextReceipt.receipt.anchor.previousAnchorDigest,
  receiptDigest(a.latest.receipt));
 assert.equal((await a.v.assess(b)).ok,true);
 assert.equal(nextReceipt.receipt.anchor.lastChangeId,9);
});
test('14 authority rejects re-signing the same revision or skipping ahead',async()=>{
 const a=await commit(14);
 const replay=witness(14,'publish',a.next);
 assert.equal(replay.ok,false);
 const skipped=advance(advance(a.next));
 assert.equal(witness(14,'publish',skipped).ok,false);
});
test('15 restoring only latest pointer within authority is detected by archive length',async()=>{
 const a=await commit(15);
 fs.copyFileSync(storedAnchor(15,0),path.join(authorityPath(15),'latest.json'));
 const broken=witness(15,'latest');
 assert.equal(broken.ok,false);
 denied(await a.v.assess(a.next),'G27_AUTHORITY_UNAVAILABLE_NO_GO');
});
test('16 old but correctly signed receipt can be replayed if source of latest is untrusted',async()=>{
 const a=await commit(16);
 const old=JSON.parse(fs.readFileSync(storedAnchor(16,0),'utf8'));
 const r=await verifier(16,a.meta,async()=>({ok:true,receipt:old})).assess(a.old);
 assert.equal(r.ok,true);
 assert.equal(r.externallyGuaranteedHighestRevision,false);
 assert.equal(r.genuineIndependentAuthority,false);
});
test('17 if attacker controls BOTH authority and G26 files, the lab cannot prove anti-rollback',async()=>{
 const a=await initialize(17),files=twoFiles(17);
 const localCopies=files.map((p,n)=>{
  const dest=path.join(ROOT,'g27-test17-'+process.pid+'-db'+n+'.sqlite3');
  fs.copyFileSync(p,dest);return dest;
 });
 const pub=fs.readFileSync(storedAnchor(17,0),'utf8');
 const after=advance(a.old);
 await a.s.compareAndSwap(0,after);
 assert.equal(witness(17,'publish',after).ok,true);
 localCopies.forEach((p,n)=>fs.copyFileSync(p,files[n]));
 fs.rmSync(storedAnchor(17,1));
 fs.writeFileSync(path.join(authorityPath(17),'latest.json'),pub);
 const r=await a.v.assess(await a.s.load());
 assert.equal(r.ok,true); // expected limitation of same admin
 assert.equal(r.genuineIndependentAuthority,false);
 assert.equal(r.productionAuthorized,false);
});
test('18 malicious suite traversal or unauthorized scope refused',async()=>{
 const a=await initialize(18);
 assert.throws(()=>createG27SeparateAnchorVerifier({
  scope:'PRODUCTION',projectRef:QA,streamId:STREAM,
  authorityId:AUTHORITY,pinnedPublicKeyPem:a.meta.publicKeyPem,
  pinnedPublicKeyFingerprint:a.meta.publicKeyFingerprint,
  fetchLatestReceipt:async()=>a.meta.receipt,nowSec:()=>1}),TypeError);
 const proc=spawnSync('node',[WORKER],{input:JSON.stringify({
  op:'latest',suite:'../../production'}),encoding:'utf8',env:{
  PATH:process.env.PATH??'',CI:'true',G27_DISPOSABLE_ONLY:'1',RUNNER_TEMP:ROOT}});
 assert.equal(proc.status,0);
 assert.equal(JSON.parse(proc.stdout).ok,false);
});
test('19 signed anchor alone does not certify authentic COMMIT or full source events',async()=>{
 const a=await commit(19);
 const r=await a.v.assess(a.next);
 assert.equal(r.ok,true);
 assert.equal(r.sourceTransactionCompleteness,false);
 assert.equal(r.crossSystemAtomicityVerified,false);
 assert.equal(r.offsiteImmutableWORM,false);
 assert.equal(r.realExternalKms,false);
 assert.equal(r.productionAuthorized,false);
});
test('20 a completely invented state can be signed by local test authority: not true independent source',async()=>{
 const a=await initialize(20);
 const fake=advance(a.old); // not actually committed to local G26
 assert.equal(witness(20,'publish',fake).ok,true);
 denied(await a.v.assess(a.old),'G27_LOCAL_HISTORY_ROLLED_BACK_DENIED');
 assert.equal((await a.v.assess(fake)).ok,true); // fabricated input matches signed data
 assert.equal((await a.v.assess(fake)).sourceTransactionCompleteness,false);
});
