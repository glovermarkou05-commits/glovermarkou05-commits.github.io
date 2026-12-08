'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,createHash,sign}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {verifyG22IndependentAudit,chainRoot,checkpointBytes,QA,SCHEMA}=
 require('../server/g22-independent-audit-checkpoint.cjs');
const NOW=2000000000;
const BID='11111111-1111-4111-8111-111111111111';
const USER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const pair=generateKeyPairSync('ed25519');
const other=generateKeyPairSync('ed25519');
const pem=pair.publicKey.export({type:'spki',format:'pem'});
const keyDigest=createHash('sha256').update(pair.publicKey.export({type:'spki',format:'der'})).digest('hex');
const baseEvent={subject:USER,organizationId:ORG,siteId:SITE,
 actor:'mg_qa_owner_maintainer',observedAtSec:NOW-15};
const sample=()=>[
 {ordinal:1,changeId:5,...baseEvent,operation:'INSERT',
  previousActive:null,currentActive:true,previousRevoked:null,currentRevoked:null},
 {ordinal:2,changeId:7,...baseEvent,operation:'UPDATE',
  previousActive:true,currentActive:false,previousRevoked:null,currentRevoked:NOW-20}
];
function fixture(events=sample(),patch={}){
 const checkpoint={version:1,projectRef:QA,schema:SCHEMA,batchId:BID,
  witnessId:'independent-qa-witness',eventCount:events.length,
  firstChangeId:events[0]?.changeId||5,lastChangeId:events.at(-1)?.changeId||7,
  rootHash:chainRoot(events),issuedAtSec:NOW-5,...patch};
 const signatureBase64url=sign(null,checkpointBytes(checkpoint),pair.privateKey).toString('base64url');
 return{events,checkpoint,signatureBase64url,publicKeyPem:pem,
  expectedWitnessId:'independent-qa-witness',expectedBatchId:BID,
  expectedKeyFingerprint:keyDigest,nowSec:NOW};
}
const deny=x=>{
 const r=verifyG22IndependentAudit(x);
 assert.equal(r.ok,false);
 assert.equal(r.productionAuthorized,false);
 assert.equal(r.independentIngestionVerified,false);
 assert.equal(r.continuityOrCompletenessVerified,false);
 assert.equal(r.v98RealPass,false);
 assert.equal(r.formalV67Pass,0);
 assert.equal(r.decision,'NO_GO');
 return r;
};
test('01 Ed25519 pinned independent QA witness checkpoint is cryptographically verifiable but NO_GO',()=>{
 const r=verifyG22IndependentAudit(fixture());
 assert.equal(r.ok,true);
 assert.equal(r.code,'G22_OFFLINE_CHECKPOINT_SIGNATURE_VERIFIED_NOT_AUTHORIZED');
 assert.equal(r.cryptographicWitnessSignatureVerified,true);
 assert.equal(r.independentSourceConnected,false);
 assert.equal(r.continuityOrCompletenessVerified,false);
 assert.equal(r.productionAuthorized,false);
 assert.equal(r.decision,'NO_GO');
 assert.ok(Object.isFrozen(r));
});
test('02 any changed subject, organization, site or state breaks signed chain',()=>{
 for(const field of ['subject','organizationId','siteId','currentActive','currentRevoked']){
  const x=fixture();
  x.events[0][field]=field==='currentActive'?false:
   field==='currentRevoked'?NOW-5:'ffffffff-ffff-4fff-8fff-ffffffffffff';
  deny(x);
 }
});
test('03 dropping tail event is caught by signed event count',()=>{
 const x=fixture();x.events.pop();
 assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
});
test('04 replay, reordering and duplicated audit ordinal are rejected',()=>{
 const x=fixture();x.events.reverse();
 assert.equal(deny(x).code,'G22_EVENT_SEQUENCE_REJECTED');
 const y=fixture();y.events[1].ordinal=1;
 assert.equal(deny(y).code,'G22_EVENT_SEQUENCE_REJECTED');
 const z=fixture();z.events[1].changeId=5;
 assert.equal(deny(z).code,'G22_EVENT_SEQUENCE_REJECTED');
});
test('05 wrong witness public key is rejected even if both are valid Ed25519',()=>{
 const x=fixture();x.publicKeyPem=other.publicKey.export({type:'spki',format:'pem'});
 assert.equal(deny(x).code,'G22_WITNESS_KEY_OR_SIGNATURE_REJECTED');
});
test('06 wrong independent fingerprint is rejected before signature acceptance',()=>{
 const x=fixture();x.expectedKeyFingerprint='a'.repeat(64);
 assert.equal(deny(x).code,'G22_WITNESS_KEY_OR_SIGNATURE_REJECTED');
});
test('07 cryptographically invalid signature is never accepted',()=>{
 const x=fixture();x.signatureBase64url=sign(null,Buffer.from('malicious'),pair.privateKey).toString('base64url');
 assert.equal(deny(x).code,'G22_WITNESS_SIGNATURE_INVALID');
});
test('08 altered signed checkpoint project or schema rejected',()=>{
 for(const patch of [{projectRef:'other-project'},{schema:'public'},{version:2}]){
  const x=fixture();Object.assign(x.checkpoint,patch);
  assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
 }
});
test('09 witness identity must come from separate approved expectation',()=>{
 const x=fixture();x.expectedWitnessId='attacker-witness';
 assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
});
test('10 batch ID must be externally matched to reduce substitution',()=>{
 const x=fixture();x.expectedBatchId='22222222-2222-4222-8222-222222222222';
 assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
});
test('11 expired checkpoints fail closed (not evidence of current owner)',()=>{
 const x=fixture();x.nowSec=NOW+1000;
 assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
});
test('12 future-dated checkpoints fail closed',()=>{
 const x=fixture();x.checkpoint.issuedAtSec=NOW+100;
 assert.equal(deny(x).code,'G22_CHECKPOINT_ENVELOPE_REJECTED');
});
test('13 untrusted extra claims and missing fields fail strict schema validation',()=>{
 for(const patch of [{token:'secret'},{ownerAuthorized:true},{eventCount:'2'}]){
  const x=fixture();Object.assign(x.checkpoint,patch);
  deny(x);
 }
 const y=fixture();y.events[0].untrustedRole='OWNER';
 assert.equal(deny(y).code,'G22_EVENT_SEQUENCE_REJECTED');
});
test('14 invalid actor, non-OWNER source or inconsistent revocation rejected',()=>{
 for(const eventPatch of [
  {actor:'postgres'},{actor:'attacker'},{operation:'DELETE'},
  {previousActive:false},{currentActive:true,currentRevoked:NOW-12},
  {observedAtSec:NOW+10}
 ]){
  const x=fixture();Object.assign(x.events[0],eventPatch);
  assert.equal(deny(x).code,'G22_EVENT_SEQUENCE_REJECTED');
 }
});
test('15 canonical payload and hash chain are deterministic with no JWT or TOTP',()=>{
 const a=fixture(),b=fixture();
 assert.equal(chainRoot(a.events),chainRoot(b.events));
 assert.equal(checkpointBytes(a.checkpoint).toString('hex'),checkpointBytes(b.checkpoint).toString('hex'));
 const r=verifyG22IndependentAudit(a);
 assert.doesNotMatch(JSON.stringify(r),/aaaaaaaa|bbbbbbbb|Bearer|TOTP|BEGIN PRIVATE KEY/);
});
test('16 test suite explicitly cannot prove secure ingestion, append completeness, V98 or release',()=>{
 const r=verifyG22IndependentAudit(fixture());
 for(const k of ['independentSourceConnected','independentIngestionVerified',
  'continuityOrCompletenessVerified','revocationAtomic',
  'ownerPrivilegesAuthorized','v98RealPass','productionAuthorized'])
  assert.equal(r[k],false);
 const src=readFileSync(resolve(__dirname,'../server/g22-independent-audit-checkpoint.cjs'),'utf8');
 assert.doesNotMatch(src,/require\(['"](?:pg|@supabase\/supabase-js|node:net|node:https)['"]\)/);
 assert.match(src,/MG-G22-OWNER-WITNESS-CHECKPOINT-V1/);
});
