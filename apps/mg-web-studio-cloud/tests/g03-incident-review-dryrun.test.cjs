'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {createV96PrivateObserver}=require('../server/v96-private-observability.cjs');
const {createG03IncidentReviewLab}=require('../qa/g03-incident-review-dryrun.cjs');
const fixture={
 A1:{WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_TRANSIENT_FAILURE','SIMULATED_ACCEPTED'],
     TRANSACTIONAL_EMAIL:['SIMULATED_PERMANENT_FAILURE']}
};
function snap({ok=19,errors=1,limits=0}={}){
 const v=createV96PrivateObserver({now:()=>65000});
 for(let i=0;i<ok;i++)assert.equal(v.observe({event:'completed',status:200,durationBucketMs:0}),true);
 for(let i=0;i<errors;i++)assert.equal(v.observe({event:'completed',status:503,durationBucketMs:10}),true);
 for(let i=0;i<limits;i++)assert.equal(v.observe({event:'rate_limited',status:429,durationBucketMs:0}),true);
 return v.snapshot();
}
test('G03 alerts A1 from exactly 19 HTTP 200 + 1 HTTP 503, never real delivery',()=>{
 const observer=snap();
 assert.deepEqual(observer.candidateSignals,{A1:true,A2:false,A3:null});
 const lab=createG03IncidentReviewLab();
 const r=lab.evaluate({snapshot:observer,windowIndex:12,fixture});
 assert.equal(r.status,'SIMULATED_INCIDENTS_REGISTERED');
 assert.equal(r.records.length,1);
 assert.deepEqual([r.records[0].signal,r.records[0].severity],['A1','HIGH']);
 assert.equal(r.records[0].channels.length,2);
 assert.equal(r.records[0].channels[0].status,'SIMULATED_ACCEPTED');
 assert.equal(r.records[0].channels[0].attempts,2);
 assert.equal(r.records[0].channels[1].status,'SIMULATED_PERMANENT_FAILURE');
 assert.equal(r.realNotificationsSent,0);
 assert.equal(r.liveDeliveryConfirmed,false);
 assert.equal(r.persisted,false);
 assert.equal(r.backupAssigned,false);
 assert.equal(r.approval,'V67_PENDING_PRODUCTION_NO_GO');
});
test('G03 A2 requires >=20 events and >=10% 429; prep both channels only',()=>{
 const lab=createG03IncidentReviewLab();
 const r=lab.evaluate({snapshot:snap({ok:18,errors:0,limits:2}),windowIndex:17,fixture:{
  A2:{WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_ACCEPTED'],
      TRANSACTIONAL_EMAIL:['SIMULATED_TRANSIENT_FAILURE','SIMULATED_TRANSIENT_FAILURE','SIMULATED_TRANSIENT_FAILURE']}
 }});
 assert.equal(r.records.length,1);
 assert.equal(r.records[0].signal,'A2');
 assert.equal(r.records[0].severity,'MEDIUM');
 assert.equal(r.records[0].channels[1].status,'SIMULATED_RETRY_EXHAUSTED');
 assert.equal(r.realNotificationsSent,0);
 assert.equal(r.realEscalations,0);
});
test('G03 19 event sample cannot open alert below 20 request minimum',()=>{
 const r=createG03IncidentReviewLab().evaluate({snapshot:snap({ok:18,errors:1}),windowIndex:20,fixture:{}});
 assert.equal(r.records.length,0);
 assert.equal(r.realNotificationsSent,0);
});
test('G03 no repeat of same signal in same window, even if fixture changed',()=>{
 const lab=createG03IncidentReviewLab(),snapshot=snap();
 const x=lab.evaluate({snapshot,windowIndex:33,fixture});
 const y=lab.evaluate({snapshot,windowIndex:33,fixture:{}});
 assert.equal(x.status,'SIMULATED_INCIDENTS_REGISTERED');
 assert.equal(y.status,'DUPLICATE_WINDOW_SUPPRESSED');
 assert.equal(lab.summary().records.length,1);
 assert.equal(y.records[0].channels[0].status,'SIMULATED_ACCEPTED');
});
test('G03 independent window creates new candidate, not an actual delivery',()=>{
 const lab=createG03IncidentReviewLab(),snapshot=snap();
 lab.evaluate({snapshot,windowIndex:35,fixture:{}});
 lab.evaluate({snapshot,windowIndex:36,fixture:{}});
 assert.equal(lab.summary().records.length,2);
 assert.equal(lab.summary().realNotificationsSent,0);
});
test('G03 manual ACK is simulated only, never an authenticated receipt',()=>{
 const lab=createG03IncidentReviewLab();
 lab.evaluate({snapshot:snap(),windowIndex:37,fixture:{}});
 const x=lab.acknowledge({signal:'A1',windowIndex:37,mode:'SIMULATED_OWNER_ACK_ONLY'});
 assert.equal(x.status,'ACK_SIMULATED_ONLY_NOT_REAL');
 assert.equal(x.records[0].state,'ACK_SIMULATED');
 assert.equal(x.liveAcknowledgementConfirmed,false);
 assert.equal(lab.acknowledge({signal:'A1',windowIndex:37,mode:'SIMULATED_OWNER_ACK_ONLY'}).status,'ACK_ALREADY_SIMULATED');
});
test('G03 does not accept an ACK without exact authorized QA contract',()=>{
 const lab=createG03IncidentReviewLab();
 lab.evaluate({snapshot:snap(),windowIndex:38,fixture:{}});
 assert.equal(lab.acknowledge({signal:'A1',windowIndex:38,mode:'REAL_ACK'}).status,'ACK_REJECTED');
 assert.equal(lab.acknowledge({signal:'A1',windowIndex:38,mode:'SIMULATED_OWNER_ACK_ONLY',userId:'x'}).status,'ACK_REJECTED');
 assert.equal(lab.acknowledge({signal:'A2',windowIndex:38,mode:'SIMULATED_OWNER_ACK_ONLY'}).status,'ACK_REJECTED_UNKNOWN_INCIDENT');
 assert.equal(lab.summary().records[0].state,'OPEN_SIMULATED');
});
test('G03 primary unavailable, backup unassigned -> manual action, not fictitious escalation',()=>{
 const lab=createG03IncidentReviewLab();
 lab.evaluate({snapshot:snap(),windowIndex:39,fixture:{}});
 const r=lab.escalate({signal:'A1',windowIndex:39,primaryAvailable:false});
 assert.equal(r.status,'NO_BACKUP_ASSIGNED_MANUAL_INTERVENTION_REQUIRED');
 assert.equal(r.realEscalations,0);
 assert.equal(r.backupAssigned,false);
 assert.equal(r.records[0].state,'OPEN_SIMULATED');
});
test('G03 primary available -> manual response required, never auto-assign',()=>{
 const lab=createG03IncidentReviewLab();
 lab.evaluate({snapshot:snap(),windowIndex:40,fixture:{}});
 assert.equal(lab.escalate({signal:'A1',windowIndex:40,primaryAvailable:true}).status,'PRIMARY_MANUAL_RESPONSE_REQUIRED');
 assert.equal(lab.escalate({signal:'A1',windowIndex:40,primaryAvailable:'yes'}).status,'ESCALATION_REJECTED');
});
test('G03 rejects injected private data in V96 snapshot before creating incident',()=>{
 const lab=createG03IncidentReviewLab();
 const unsafe={...snap(),email:'private@example.invalid'};
 assert.equal(lab.evaluate({snapshot:unsafe,windowIndex:41,fixture:{}}).status,'REJECTED_UNSAFE_PREVIEW');
 assert.equal(lab.summary().records.length,0);
});
test('G03 forbids extra payload fields in top-level and unauthorized provider fixture',()=>{
 const lab=createG03IncidentReviewLab();
 assert.equal(lab.evaluate({snapshot:snap(),windowIndex:42,fixture:{},token:'not-allowed'}).status,'REJECTED_INVALID_INPUT');
 assert.equal(lab.evaluate({snapshot:snap(),windowIndex:42,fixture:{A1:{SMS:['SIMULATED_ACCEPTED']}}}).status,'REJECTED_UNSAFE_DELIVERY_FIXTURE');
 assert.equal(lab.summary().records.length,0);
});
test('G03 keeps A3 unknown; never treats silence as proof of missing telemetry',()=>{
 const result=createG03IncidentReviewLab().evaluate({snapshot:snap(),windowIndex:43,fixture:{}});
 assert.equal(result.records.some(r=>r.signal==='A3'),false);
 assert.equal(result.records[0].signal,'A1');
});
test('G03 in-memory limit fails closed without silently evicting older incidents',()=>{
 const lab=createG03IncidentReviewLab(),s=snap();
 for(let i=0;i<32;i++){
  assert.equal(lab.evaluate({snapshot:s,windowIndex:i,fixture:{}}).status,'SIMULATED_INCIDENTS_REGISTERED');
 }
 const r=lab.evaluate({snapshot:s,windowIndex:32,fixture:{}});
 assert.equal(r.status,'CAPACITY_MANUAL_REVIEW_REQUIRED');
 assert.equal(lab.summary().records.length,32);
});
test('G03 incident records are frozen and contain only non-personal statuses',()=>{
 const lab=createG03IncidentReviewLab();
 const r=lab.evaluate({snapshot:snap(),windowIndex:50,fixture:{}});
 assert.ok(Object.isFrozen(r));assert.ok(Object.isFrozen(r.records));
 assert.ok(Object.isFrozen(r.records[0]));
 assert.ok(Object.isFrozen(r.records[0].channels));
 assert.deepEqual(Object.keys(r.records[0]).sort(),
  ['acknowledgement','action','actualDelivery','backup','channels','key','ownerRole','severity','signal','state'].sort());
 const dump=JSON.stringify(r);
 for(const forbidden of ['@','Bearer','198.51.','token','password','userid','sessionId'])
  assert.equal(dump.toLowerCase().includes(forbidden.toLowerCase()),false);
});
test('G03 no network, persistent queue, storage, provider or scheduled real retries',()=>{
 const code=readFileSync(resolve(__dirname,'../qa/g03-incident-review-dryrun.cjs'),'utf8');
 for(const forbidden of ["require('pg')","require('http')","require('fs')",
  'fetch(','.listen(','setInterval(','.writeFile(','.send(','.enqueue(',
  'process.env','SUPABASE_SERVICE_ROLE_KEY','WHATSAPP_TOKEN']){
  assert.equal(code.includes(forbidden),false,forbidden);
 }
 const x=createG03IncidentReviewLab();
 assert.equal(x.summary().persisted,false);
 assert.equal(x.summary().liveAcknowledgementConfirmed,false);
});
