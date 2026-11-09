'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {createV96PrivateObserver}=require('../server/v96-private-observability.cjs');
const {simulateV137DualChannel,evaluateV137A3Fixture}=require('../server/v137-dual-channel-offline-fixtures.cjs');
const event=(e,s)=>({event:e,status:s,durationBucketMs:0});
function snap({server=1,rate=2}={}){
  const o=createV96PrivateObserver({now:()=>500});
  for(let i=0;i<20-server-rate;i++)o.observe(event('completed',200));
  for(let i=0;i<server;i++)o.observe(event('completed',503));
  for(let i=0;i<rate;i++)o.observe(event('rate_limited',429));
  return o.snapshot();
}
test('V96 to V136 to V137: two signals and two channels without delivery',()=>{
  const r=simulateV137DualChannel(snap());
  assert.equal(r.validInput,true);assert.equal(r.validScenario,true);
  assert.deepEqual(r.deliveryRecords.map(x=>x.signal),['A1','A1','A2','A2']);
  assert.deepEqual(r.deliveryRecords.slice(0,2).map(x=>x.channel),
    ['WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL']);
  assert.ok(r.deliveryRecords.every(x=>x.status==='SIMULATED_NOT_ATTEMPTED'));
  assert.equal(r.sendsPerformed,0);assert.equal(r.providerConnected,false);
});
test('WhatsApp synthetic retries do not affect email',()=>{
  const r=simulateV137DualChannel(snap(),{A1:{
    WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_TRANSIENT_FAILURE','SIMULATED_ACCEPTED'],
    TRANSACTIONAL_EMAIL:['SIMULATED_PERMANENT_FAILURE']}});
  assert.equal(r.deliveryRecords[0].status,'SIMULATED_ACCEPTED');
  assert.equal(r.deliveryRecords[0].attempts,2);
  assert.equal(r.deliveryRecords[1].status,'SIMULATED_PERMANENT_FAILURE');
  assert.equal(r.deliveryRecords[1].attempts,1);
  assert.equal(r.deliveryRecords[2].status,'SIMULATED_NOT_ATTEMPTED');
  assert.equal(r.liveDeliveryConfirmed,false);
});
test('retry limit: pending after one, exhausted after three',()=>{
  const r=simulateV137DualChannel(snap(),{A2:{
    WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_TRANSIENT_FAILURE'],
    TRANSACTIONAL_EMAIL:Array(3).fill('SIMULATED_TRANSIENT_FAILURE')}});
  assert.equal(r.deliveryRecords[2].status,'SIMULATED_RETRY_PENDING');
  assert.equal(r.deliveryRecords[3].status,'SIMULATED_RETRY_EXHAUSTED');
  assert.equal(r.deliveryRecords[3].attempts,3);
  assert.equal(r.retriesScheduled,false);
});
test('stop simulated attempts on success or permanent failure',()=>{
  const r=simulateV137DualChannel(snap(),{A1:{
    WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_ACCEPTED','SIMULATED_TRANSIENT_FAILURE'],
    TRANSACTIONAL_EMAIL:['SIMULATED_PERMANENT_FAILURE','SIMULATED_ACCEPTED']}});
  assert.equal(r.deliveryRecords[0].attempts,1);
  assert.equal(r.deliveryRecords[1].attempts,1);
});
test('reject PII, extra channels, invalid outcomes, sparse arrays, excess attempts',()=>{
  const invalid=[null,[],{A3:{}},{A1:{PHONE:['SIMULATED_ACCEPTED']}},
    {A1:{TRANSACTIONAL_EMAIL:['sent']}},
    {A1:{TRANSACTIONAL_EMAIL:['SIMULATED_ACCEPTED'],to:'private@example.com'}},
    {A1:{WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_ACCEPTED'],token:'abc'}},
    {A1:{TRANSACTIONAL_EMAIL:Array(4).fill('SIMULATED_TRANSIENT_FAILURE')}},
    {A1:{TRANSACTIONAL_EMAIL:Array(1)}}];
  for(const f of invalid){
    const r=simulateV137DualChannel(snap(),f);
    assert.equal(r.validScenario,false);assert.deepEqual(r.deliveryRecords,[]);
    assert.doesNotMatch(JSON.stringify(r),/private@example|token|abc|PHONE/);
  }
});
test('reject fixture for absent alert',()=>{
  const r=simulateV137DualChannel(snap({server:0,rate:0}),{A1:{
    TRANSACTIONAL_EMAIL:['SIMULATED_ACCEPTED']}});
  assert.equal(r.validScenario,false);assert.deepEqual(r.deliveryRecords,[]);
});
test('forged V96 snapshot cannot generate deliveries',()=>{
  const x={...snap(),secret:'PRIVATE_PHONE'};
  const r=simulateV137DualChannel(x);
  assert.equal(r.validInput,false);assert.deepEqual(r.deliveryRecords,[]);
  assert.doesNotMatch(JSON.stringify(r),/PRIVATE_PHONE/);
});
test('A3 synthetic requires independent traffic assertion and ten-minute gap',()=>{
  for(const [minutes,traffic,expected] of [[9,true,false],[10,false,false],[10,true,true],[11,true,true]]){
    const r=evaluateV137A3Fixture({minutesWithoutTelemetry:minutes,independentTrafficConfirmed:traffic});
    assert.equal(r.validFixture,true);assert.equal(r.simulatedCandidate,expected);
    assert.equal(r.independentTrafficVerified,false);
  }
});
test('A3 rejects malformed or enriched fixtures',()=>{
  for(const x of [null,{}, {minutesWithoutTelemetry:10},
    {minutesWithoutTelemetry:'10',independentTrafficConfirmed:true},
    {minutesWithoutTelemetry:10,independentTrafficConfirmed:'true'},
    {minutesWithoutTelemetry:10,independentTrafficConfirmed:true,ip:'127.0.0.1'},
    {minutesWithoutTelemetry:-1,independentTrafficConfirmed:true}]){
    const r=evaluateV137A3Fixture(x);
    assert.equal(r.validFixture,false);assert.equal(r.simulatedCandidate,false);
  }
});
test('outputs immutable and no delivery claims or contact details',()=>{
  const r=simulateV137DualChannel(snap(),{A1:{
    WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_ACCEPTED']}});
  assert.ok(Object.isFrozen(r));assert.ok(Object.isFrozen(r.deliveryRecords));
  assert.ok(r.deliveryRecords.every(Object.isFrozen));
  assert.throws(()=>{r.deliveryRecords[0].status='REAL_SENT';},TypeError);
  assert.doesNotMatch(JSON.stringify(r),/phone|recipient|emailAddress|apiKey|apiToken|webhook|accessToken/i);
  assert.equal(r.durableOutbox,false);assert.equal(r.deduplicationReady,false);
});
test('no transport, persistence, env, timers or provider SDK in source',()=>{
  const src=fs.readFileSync(path.resolve(__dirname,'../server/v137-dual-channel-offline-fixtures.cjs'),'utf8');
  for(const token of ['fetch(', 'process.env','setTimeout(', 'setInterval(',
    'http.request(', 'https.request(', 'fs.writeFile', 'console.log(',
    "require('resend')", "require('axios')", "require('node:https')"]){
    assert.equal(src.includes(token),false,token);
  }
});
