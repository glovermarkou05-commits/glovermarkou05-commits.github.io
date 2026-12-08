'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {estimateG29CustodyVolume:run}=
 require('../server/g29-custody-capacity-estimator.cjs');
const valid=()=>({scope:'G29_HYPOTHETICAL_SIZE_ONLY',
 eventsPerDay:100,bytesPerEvent:1024,retentionDays:365,
 readRequestsPerMonth:1200,replicationCopies:1});
function checked(x){const r=run(x);assert.equal(r.approvedSpendUSD,0);
 assert.equal(r.pricesVerified,false);assert.equal(r.quoteAvailable,false);
 assert.equal(r.purchaseAuthorized,false);assert.equal(r.productionAuthorized,false);
 assert.equal(r.decision,'NO_GO');return r;}
test('01 capacity dimensions correct for fictional 100 daily events',()=>{
 const r=checked(valid());assert.equal(r.ok,true);
 assert.equal(r.code,'G29_CAPACITY_ONLY_NOT_A_PRICE_QUOTE');
 assert.equal(r.assumedMonthlyWriteRequests,3000);
 assert.equal(r.assumedMonthlyReadRequests,1200);
 assert.ok(Math.abs(r.steadyStateRetainedGiB-(100*1024*365/1073741824))<1e-12);
});
test('02 zero traffic still costs unknown overhead not zero quote',()=>{
 const x=valid();x.eventsPerDay=0;
 const r=checked(x);assert.equal(r.ok,true);
 assert.equal(r.steadyStateRetainedGiB,0);
 assert.equal(r.excludesMetadataRetriesBackupsKMSAndEgress,true);
});
test('03 longer retention grows volume linearly, no price estimate',()=>{
 const a=valid(),b=valid();b.retentionDays=730;
 assert.equal(checked(b).steadyStateRetainedGiB,2*checked(a).steadyStateRetainedGiB);
});
test('04 replication multiplies retained bytes, still no buy',()=>{
 const x=valid();x.replicationCopies=2;
 assert.equal(checked(x).steadyStateRetainedGiB,2*checked(valid()).steadyStateRetainedGiB);
});
test('05 unsafe money approval field is rejected',()=>{
 const x=valid();x.approvedSpendUSD=10;
 assert.equal(checked(x).ok,false);
});
test('06 negative or zero retention and oversized inputs fail closed',()=>{
 for(const [key,v] of [['eventsPerDay',-1],['eventsPerDay',10000001],
 ['bytesPerEvent',0],['bytesPerEvent',1048577],['retentionDays',0],
 ['retentionDays',3651],['replicationCopies',6],['readRequestsPerMonth',-1]]){
  const x=valid();x[key]=v;
  assert.equal(checked(x).ok,false);
 }
});
test('07 floating inputs and missing fields fail closed',()=>{
 const x=valid();x.eventsPerDay=12.5;
 assert.equal(checked(x).ok,false);
 const y=valid();delete y.bytesPerEvent;
 assert.equal(checked(y).ok,false);
});
test('08 production scope never accepted as sizing input',()=>{
 const x=valid();x.scope='PRODUCTION';
 assert.equal(checked(x).ok,false);
});
