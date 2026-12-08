'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,createHash,sign}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {verifyG24FullDeltaWitness,chainRoot,checkpointBytes,
 signedCheckpointDigest,E,QA,SCHEMA}=
 require('../server/g24-owner-full-delta-witness.cjs');
const NOW=2000000000,US=NOW*1000000;
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const STREAM='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const BATCH='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const OTHER='ffffffff-ffff-4fff-8fff-ffffffffffff';
const pair=generateKeyPairSync('ed25519');
const wrong=generateKeyPairSync('ed25519');
const pem=pair.publicKey.export({type:'spki',format:'pem'});
const fingerprint=createHash('sha256').update(
 pair.publicKey.export({type:'spki',format:'der'})).digest('hex');
const ZERO='0'.repeat(64);
function events(){
 return [
  {ordinal:1,changeId:5,subject:USER,organizationId:ORG,siteId:SITE,
   actor:'mg_qa_owner_maintainer',operation:'INSERT',
   previousSubject:null,previousOrganizationId:null,previousSiteId:null,
   previousActive:null,currentActive:true,
   previousActions:null,currentActions:['publish'],
   previousNotBeforeUs:null,currentNotBeforeUs:US-86400000000,
   previousNotAfterUs:null,currentNotAfterUs:US+86400000000,
   previousRevokedUs:null,currentRevokedUs:null,observedAtUs:US-20000000},
  {ordinal:2,changeId:7,subject:USER,organizationId:ORG,siteId:SITE,
   actor:'mg_qa_owner_maintainer',operation:'UPDATE',
   previousSubject:USER,previousOrganizationId:ORG,previousSiteId:SITE,
   previousActive:true,currentActive:false,
   previousActions:['publish'],currentActions:['billing','members'],
   previousNotBeforeUs:US-86400000000,
   currentNotBeforeUs:US-86000000000,
   previousNotAfterUs:US+86400000000,
   currentNotAfterUs:US+43200000000,
   previousRevokedUs:null,currentRevokedUs:US-15000000,
   observedAtUs:US-10000000}
 ];
}
function fixture(opts={}){
 const es=opts.events??events();
 const prev=opts.previousCheckpointDigest??ZERO;
 const cp={
  version:2,projectRef:QA,schema:SCHEMA,streamId:STREAM,batchId:BATCH,
  witnessId:'independent-witness-only-in-tests',
  previousCheckpointDigest:prev,eventCount:es.length,
  firstChangeId:es[0]?.changeId??1,
  lastChangeId:es.at(-1)?.changeId??1,
  rootHash:chainRoot(es),issuedAtSec:NOW-5,
  ...opts.checkpoint
 };
 const sig=sign(null,checkpointBytes(cp),opts.signingKey??pair.privateKey).toString('base64url');
 return{events:es,checkpoint:cp,signatureBase64url:sig,
  publicKeyPem:pem,expectedKeyFingerprint:fingerprint,
  expectedWitnessId:'independent-witness-only-in-tests',
  expectedStreamId:STREAM,expectedBatchId:cp.batchId,
  expectedPreviousCheckpointDigest:prev,
  expectedPreviousLastChangeId:opts.previousLastChangeId??0,
  nowSec:NOW};
}
const check=x=>verifyG24FullDeltaWitness(x);
function denied(x,code){
 const v=check(x);
 assert.equal(v.ok,false);
 if(code)assert.equal(v.code,code);
 assert.equal(v.productionAuthorized,false);
 assert.equal(v.sourceEventCompletenessVerified,false);
 assert.equal(v.realV98Pass,false);
 return v;
}
test('01 V2 signed full delta checkpoint verifies cryptographically, NEVER production',()=>{
 const v=check(fixture());
 assert.equal(v.code,'G24_OFFLINE_FULL_DELTA_RECEIPT_VERIFIED_NOT_AUTHORIZED');
 assert.equal(v.ok,true);assert.equal(v.cryptographicReceiptVerified,true);
 assert.equal(v.expectedCheckpointLinked,true);
 assert.match(v.checkpointDigest,/^[a-f0-9]{64}$/);
 for(const k of ['independentWitnessConnected','sourceIngestionVerified',
  'sourceEventCompletenessVerified','externallyPersistedReplayProtectionVerified',
  'privilegeAuthorizationVerified','realV98Pass',
  'atomicRevocationVerified','productionAuthorized'])assert.equal(v[k],false);
 assert.equal(v.formalV67Pass,0);assert.equal(v.decision,'NO_GO');
 assert.ok(Object.isFrozen(v));
});
test('02 changing CURRENT allowed actions breaks signed full-delta chain',()=>{
 const x=fixture();x.events[1].currentActions=['billing','publish'];
 denied(x,'G24_HASH_CHAIN_MISMATCH');
});
test('03 changing PREVIOUS allowed actions breaks signed full-delta chain',()=>{
 const x=fixture();x.events[1].previousActions=['members'];
 denied(x,'G24_HASH_CHAIN_MISMATCH');
});
test('04 altering previous or current authorization validity breaks signature chain',()=>{
 for(const k of ['previousNotBeforeUs','currentNotBeforeUs',
  'previousNotAfterUs','currentNotAfterUs']){
  const x=fixture();x.events[1][k]+=1000;
  denied(x,'G24_HASH_CHAIN_MISMATCH');
 }
});
test('05 silent removal of required deltas and injection of extra claims are denied',()=>{
 for(const field of ['previousActions','currentActions','previousNotBeforeUs',
  'currentNotBeforeUs','previousNotAfterUs','currentNotAfterUs',
  'previousSubject','previousOrganizationId','previousSiteId']){
  const x=fixture();delete x.events[1][field];
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
 const extra=fixture();extra.events[1].ownerAuthorized=true;
 denied(extra,'G24_FULL_DELTA_EVENT_REJECTED');
});
test('06 G21 incomplete UPDATE history is rejected (no synthetic backfill)',()=>{
 for(const patch of [{previousActions:null},{previousNotBeforeUs:null},
  {previousSubject:null}]){
  const x=fixture();Object.assign(x.events[1],patch);
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
});
test('07 altered original tenant or user identity is rejected',()=>{
 for(const field of ['previousSubject','previousOrganizationId','previousSiteId']){
  const x=fixture();x.events[1][field]=OTHER;
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
});
test('08 reordered, duplicate ordinal or repeated change ID is rejected',()=>{
 const rev=fixture();rev.events.reverse();
 denied(rev,'G24_FULL_DELTA_EVENT_REJECTED');
 const ord=fixture();ord.events[1].ordinal=1;
 denied(ord,'G24_FULL_DELTA_EVENT_REJECTED');
 const dup=fixture();dup.events[1].changeId=5;
 denied(dup,'G24_FULL_DELTA_EVENT_REJECTED');
});
test('09 removal of a signed event is caught by eventCount',()=>{
 const x=fixture();x.events.pop();
 denied(x,'G24_CHECKPOINT_ENVELOPE_REJECTED');
});
test('10 mismatched root hash or first/last change ID is rejected',()=>{
 for(const delta of [{rootHash:'a'.repeat(64)},{firstChangeId:6},{lastChangeId:9}]){
  const x=fixture();Object.assign(x.checkpoint,delta);
  denied(x);
 }
});
test('11 wrong pinned Ed25519 key or fingerprint never accepted',()=>{
 const a=fixture();a.publicKeyPem=wrong.publicKey.export({type:'spki',format:'pem'});
 denied(a,'G24_WITNESS_KEY_REJECTED');
 const b=fixture();b.expectedKeyFingerprint='f'.repeat(64);
 denied(b,'G24_WITNESS_KEY_REJECTED');
});
test('12 wrong signature and random signature cannot verify',()=>{
 const x=fixture();x.signatureBase64url=sign(
  null,Buffer.from('not checkpoint'),pair.privateKey).toString('base64url');
 denied(x,'G24_WITNESS_SIGNATURE_REJECTED');
 const y=fixture();y.signatureBase64url='x'.repeat(86);
 denied(y);
});
test('13 witness, stream and batch identities require external expectations',()=>{
 const a=fixture();a.expectedWitnessId='attacker-signer';
 denied(a,'G24_CHECKPOINT_ENVELOPE_REJECTED');
 const b=fixture();b.expectedStreamId=OTHER;
 denied(b,'G24_CHECKPOINT_ENVELOPE_REJECTED');
 const c=fixture();c.expectedBatchId=OTHER;
 denied(c,'G24_CHECKPOINT_ENVELOPE_REJECTED');
});
test('14 previous checkpoint digest must match externally supplied anchor',()=>{
 const a=fixture();a.expectedPreviousCheckpointDigest='b'.repeat(64);
 denied(a,'G24_CHECKPOINT_ENVELOPE_REJECTED');
 const b=fixture();b.checkpoint.previousCheckpointDigest='b'.repeat(64);
 denied(b,'G24_CHECKPOINT_ENVELOPE_REJECTED');
});
test('15 previous externally known last change ID prevents old replay and overlapping batches',()=>{
 denied({...fixture(),expectedPreviousLastChangeId:7},
  'G24_CHECKPOINT_ENVELOPE_REJECTED');
 denied({...fixture(),expectedPreviousLastChangeId:6},
  'G24_CHECKPOINT_ENVELOPE_REJECTED');
});
test('16 wrong project/schema/version, stale or future checkpoint refused',()=>{
 for(const patch of [{projectRef:'production'},{schema:'public'},
  {version:1},{issuedAtSec:NOW-301},{issuedAtSec:NOW+40},
  {token:'sensitive'}]){
  const x=fixture({checkpoint:patch});
  denied(x,'G24_CHECKPOINT_ENVELOPE_REJECTED');
 }
});
test('17 canonical sorted actions required: unsorted, duplicate or unknown actions denied',()=>{
 for(const acts of [['members','billing'],['publish','publish'],
  ['delete'],[],['billing',null]]){
  const x=fixture();x.events[1].currentActions=acts;
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
});
test('18 contradictory revocation and active, invalid time interval are rejected',()=>{
 const patches=[
  {currentRevokedUs:US-12e6,currentActive:true},
  {currentNotBeforeUs:US+100000000000},
  {previousNotAfterUs:US-100000000000},
  {currentRevokedUs:0}
 ];
 for(const patch of patches){
  const x=fixture();Object.assign(x.events[1],patch);
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
});
test('19 revoked past binding cannot mutate privileges, validity or revocation',()=>{
 const x=fixture();
 x.events[1].previousRevokedUs=US-30000000;
 denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
});
test('20 forged actor, operation, user and observed timestamp rejected',()=>{
 const patches=[{actor:'postgres'},{operation:'DELETE'},{subject:OTHER},
  {observedAtUs:US+10000000},{currentActive:'true'}];
 for(const patch of patches){
  const x=fixture();Object.assign(x.events[1],patch);
  denied(x,'G24_FULL_DELTA_EVENT_REJECTED');
 }
});
test('21 two batch checkpoints can bind to expected previous digest (simulated only)',()=>{
 const first=fixture();const a=check(first);
 assert.equal(a.ok,true);
 const follow=events().map((e,i)=>({...e,changeId:12+i}));
 const next=fixture({events:follow,previousCheckpointDigest:a.checkpointDigest,
  previousLastChangeId:7,checkpoint:{batchId:OTHER,firstChangeId:12,
  lastChangeId:13}});
 assert.equal(check(next).ok,true);
 assert.notEqual(check(next).checkpointDigest,a.checkpointDigest);
 assert.equal(check(next).externallyPersistedReplayProtectionVerified,false);
 denied({...next,expectedPreviousCheckpointDigest:ZERO},
  'G24_CHECKPOINT_ENVELOPE_REJECTED');
});
test('22 signer can deliberately omit a source event and sign smaller batch: proof still NOT complete',()=>{
 const chosen=[events()[0]];
 const x=fixture({events:chosen,checkpoint:{lastChangeId:5}});
 const v=check(x);
 assert.equal(v.ok,true);
 assert.equal(v.sourceEventCompletenessVerified,false);
 assert.equal(v.independentWitnessConnected,false);
 assert.equal(v.productionAuthorized,false);
});
test('23 deterministic canonical bytes include all 21 delta fields in fixed order',()=>{
 const a=fixture(),b=fixture();
 assert.equal(chainRoot(a.events),chainRoot(b.events));
 assert.equal(checkpointBytes(a.checkpoint).toString('hex'),
  checkpointBytes(b.checkpoint).toString('hex'));
 assert.equal(signedCheckpointDigest(a.checkpoint,a.signatureBase64url),
  check(a).checkpointDigest);
 assert.equal(E.length,21);
 assert.ok(E.includes('previousActions'));
 assert.ok(E.includes('currentNotAfterUs'));
 assert.ok(E.includes('previousSubject'));
 assert.doesNotMatch(JSON.stringify(check(a)),/aaaaaaaa|bbbbbbbb|TOTP|JWT/);
});
test('24 no private key, network, database integration or privileged authorization in v2 verifier',()=>{
 const src=fs.readFileSync(path.resolve(__dirname,
  '../server/g24-owner-full-delta-witness.cjs'),'utf8');
 assert.match(src,/MG-G24-OWNER-WITNESS-CHECKPOINT-V2/);
 assert.doesNotMatch(src,/require\(['"](?:node:net|node:https|pg|@supabase\/supabase-js)['"]\)/);
 assert.doesNotMatch(src,/\b(createPrivateKey|generateKeyPairSync|sign)\s*\(/);
 for(const key of ['productionAuthorized:false','sourceIngestionVerified:false',
  'sourceEventCompletenessVerified:false',
  'externallyPersistedReplayProtectionVerified:false'])
  assert.ok(src.includes(key),key);
});
