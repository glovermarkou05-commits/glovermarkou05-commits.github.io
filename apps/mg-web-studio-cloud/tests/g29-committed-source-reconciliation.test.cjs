'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {evaluateG29SyntheticReconciliation:run,validateEvents,QA}=
 require('../server/g29-committed-source-reconciliation.cjs');
const S='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const T1='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const T2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const D1='a'.repeat(64),D2='b'.repeat(64);
const events=()=>[
 {index:1,transactionId:T1,commitPosition:'101',eventDigest:D1,claimedCommitted:true},
 {index:2,transactionId:T2,commitPosition:'102',eventDigest:D2,claimedCommitted:true}
];
function fixture(list=events()){
 return{
  scope:'G29_OFFLINE_RECONCILIATION_ONLY',projectRef:QA,streamId:S,
  source:{role:'ASSERTED_COMMITTED_SOURCE',projectRef:QA,streamId:S,
   adminDomain:'source-domain',events:structuredClone(list)},
  custody:{role:'ASSERTED_CUSTODY_RECEIPTS',projectRef:QA,streamId:S,
   adminDomain:'custody-domain',events:structuredClone(list)},
  watermark:{role:'ASSERTED_INDEPENDENT_WATERMARK',projectRef:QA,
   streamId:S,adminDomain:'security-domain',
   lastCommittedIndex:list.length,
   lastCommitPosition:list.at(-1)?.commitPosition??null,
   lastEventDigest:list.at(-1)?.eventDigest??null}
 };
}
function check(a,code){
 const r=run(a);if(code)assert.equal(r.code,code);
 for(const key of ['independentOriginVerified','originCommitVerified',
  'authenticatedWatermarkVerified','genuineExternalCustody',
  'globalEventCompletenessVerified','immutableWORMVerified',
  'v98RealPass','obs04Closed','qaMigrationAuthorized','productionAuthorized'])
  assert.equal(r[key],false,key);
 assert.equal(r.v67FormalPass,0);assert.equal(r.decision,'NO_GO');
 assert.ok(Object.isFrozen(r));
 return r;
}
test('01 identical synthetic source/custody/watermark match NO_GO',()=>{
 const r=check(fixture(),'G29_SIMULATED_MANIFESTS_MATCH_NOT_AUTHORIZED');
 assert.equal(r.ok,true);assert.equal(r.missingCount,0);
});
test('02 explicit empty genesis matches but grants nothing',()=>{
 const r=check(fixture([]),'G29_SIMULATED_MANIFESTS_MATCH_NOT_AUTHORIZED');
 assert.equal(r.ok,true);assert.equal(r.originCommitVerified,false);
});
test('03 single event matches asserted watermark',()=>{
 const r=check(fixture([events()[0]]));
 assert.equal(r.ok,true);
});
test('04 multiple same-transaction changes at same position are valid',()=>{
 const list=events();list[1].transactionId=T1;list[1].commitPosition='101';
 assert.equal(check(fixture(list)).ok,true);
});
test('05 source behind separate claimed watermark fails',()=>{
 const x=fixture();x.source.events.pop();
 const r=check(x,'G29_SOURCE_BEHIND_ASSERTED_WATERMARK');
 assert.equal(r.missingCount,1);
});
test('06 source ahead of claimed watermark fails',()=>{
 const x=fixture();x.watermark.lastCommittedIndex=1;
 x.watermark.lastCommitPosition='101';x.watermark.lastEventDigest=D1;
 assert.equal(check(x).code,'G29_SOURCE_AHEAD_OF_ASSERTED_WATERMARK');
});
test('07 custody missing committed asserted tail is detected',()=>{
 const x=fixture();x.custody.events.pop();
 const r=check(x,'G29_CUSTODY_BEHIND_ASSERTED_SOURCE');
 assert.equal(r.missingCount,1);
});
test('08 custody ahead of source rejected, not counted as real confirmation',()=>{
 const x=fixture([events()[0]]);x.custody.events.push(events()[1]);
 assert.equal(check(x).code,'G29_CUSTODY_AHEAD_OF_SOURCE');
});
test('09 same index but conflicting transaction ID is a fork',()=>{
 const x=fixture();x.custody.events[1].transactionId=T1;
 x.custody.events[1].commitPosition='101';
 assert.equal(check(x).code,'G29_EVENT_OR_TRANSACTION_FORK');
});
test('10 changed digest detected even with same transaction/position',()=>{
 const x=fixture();x.custody.events[1].eventDigest='c'.repeat(64);
 assert.equal(check(x).code,'G29_EVENT_OR_TRANSACTION_FORK');
});
test('11 changed source position is not silently accepted',()=>{
 const x=fixture();x.custody.events[1].commitPosition='103';
 assert.equal(check(x).code,'G29_EVENT_OR_TRANSACTION_FORK');
});
test('12 reordered source events are rejected before comparison',()=>{
 const x=fixture();x.source.events.reverse();
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('13 duplicate contiguous sequence index rejected',()=>{
 const x=fixture();x.custody.events[1].index=1;
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('14 unconfirmed messages never count as COMMIT facts',()=>{
 const x=fixture();x.source.events[1].claimedCommitted=false;
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('15 malformed LSN surrogate and float positions rejected',()=>{
 for(const v of ['0','1.5','0000102','1e4','-5','1'.repeat(17)]){
  const x=fixture();x.source.events[1].commitPosition=v;
  assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
 }
});
test('16 descending commit position is rejected',()=>{
 const x=fixture();x.source.events[1].commitPosition='100';
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('17 same position with different transaction ID fails',()=>{
 const x=fixture();x.source.events[1].commitPosition='101';
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('18 same transaction at new position fails',()=>{
 const x=fixture();x.source.events[1].transactionId=T1;
 assert.equal(check(x).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('19 last watermark hash or position conflict caught',()=>{
 const x=fixture();x.watermark.lastEventDigest='f'.repeat(64);
 assert.equal(check(x).code,'G29_WATERMARK_LAST_EVENT_CONFLICT');
 const y=fixture();y.watermark.lastCommitPosition='110';
 assert.equal(check(y).code,'G29_WATERMARK_LAST_EVENT_CONFLICT');
});
test('20 identical security and source admin domain fail even in simulation',()=>{
 const x=fixture();x.watermark.adminDomain=x.source.adminDomain;
 assert.equal(check(x).code,'G29_SIMULATED_TRUST_DOMAIN_CONFLICT');
});
test('21 injecting privileged or secret claims is denied',()=>{
 for(const key of ['ownerGranted','serviceRoleKey','accessToken']){
  const x=fixture();x[key]='unsafe';
  assert.equal(check(x).code,'G29_INVALID_ENVELOPE');
 }
 const y=fixture();y.custody.events[0].authorized=true;
 assert.equal(check(y).code,'G29_EVENT_SEQUENCE_INVALID');
});
test('22 wrong project, stream or claimed role is denied',()=>{
 const a=fixture();a.projectRef='production';
 assert.equal(check(a).code,'G29_INVALID_ENVELOPE');
 const b=fixture();b.source.streamId=T1;
 assert.equal(check(b).code,'G29_SIMULATED_TRUST_DOMAIN_CONFLICT');
 const c=fixture();c.custody.role='OWNER';
 assert.equal(check(c).code,'G29_SIMULATED_TRUST_DOMAIN_CONFLICT');
});
test('23 all three parties can omit event and renumber: match NOT actual completeness',()=>{
 const omitted=[events()[0]];
 const r=check(fixture(omitted),'G29_SIMULATED_MANIFESTS_MATCH_NOT_AUTHORIZED');
 assert.equal(r.ok,true);
 assert.equal(r.globalEventCompletenessVerified,false);
 assert.equal(r.authenticatedWatermarkVerified,false);
});
test('24 correct event count does not imply authentic PostgreSQL source',()=>{
 assert.equal(validateEvents(events()),true);
 const src=readFileSync(resolve(__dirname,
  '../server/g29-committed-source-reconciliation.cjs'),'utf8');
 assert.doesNotMatch(src,/require\(['"](?:node:https|node:net|pg|@supabase\/supabase-js)['"]\)/);
 assert.match(src,/originCommitVerified:false/);
 assert.match(src,/globalEventCompletenessVerified:false/);
 assert.match(src,/productionAuthorized:false/);
});
