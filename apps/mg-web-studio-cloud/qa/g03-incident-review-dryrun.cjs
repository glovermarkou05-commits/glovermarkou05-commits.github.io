'use strict';
// G03-only disposable review harness; NOT an operational alerting service.
// No IO, no recipients, no timers, no storage, no delivery, no real acknowledgement.
const {createV136DualChannelPreview}=require('../server/v136-dual-channel-preview.cjs');
const {simulateV137DualChannel}=require('../server/v137-dual-channel-offline-fixtures.cjs');

const SIGNALS=new Set(['A1','A2']);
const MAX=32;
const isObject=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(o));
const hasOnly=(o,keys)=>isObject(o)&&Object.keys(o).sort().join('|')===keys.slice().sort().join('|');
const validWindow=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e8;
function frozenReport(status,entries=[],detail=''){
 const safeEntries=entries.map(x=>Object.freeze({...x}));
 return Object.freeze({
   mode:'OFFLINE_QA_SIMULATION_ONLY',status,detail,
   realNotificationsSent:0,persisted:false,liveDeliveryConfirmed:false,
   liveAcknowledgementConfirmed:false,realEscalations:0,
   backupAssigned:false,approval:'V67_PENDING_PRODUCTION_NO_GO',
   records:Object.freeze(safeEntries)
 });
}
function createG03IncidentReviewLab(){
 const state=new Map();
 function evaluate(input){
  if(!hasOnly(input,['snapshot','windowIndex','fixture'])||!validWindow(input.windowIndex))
   return frozenReport('REJECTED_INVALID_INPUT');
  const preview=createV136DualChannelPreview(input.snapshot);
  if(!preview.validInput||preview.deliveryAuthorized||preview.notificationSent||
     preview.persistentQueue||preview.destinationsConfigured)
   return frozenReport('REJECTED_UNSAFE_PREVIEW');
  const delivery=simulateV137DualChannel(input.snapshot,input.fixture);
  if(!delivery.validInput||!delivery.validScenario||delivery.sendsPerformed!==0||
     delivery.providerConnected||delivery.liveDeliveryConfirmed||delivery.durableOutbox)
   return frozenReport('REJECTED_UNSAFE_DELIVERY_FIXTURE');
  const newKeys=preview.notifications.map(n=>input.windowIndex+':'+n.signal)
    .filter(key=>!state.has(key));
  if(state.size+newKeys.length>MAX)
   return frozenReport('CAPACITY_MANUAL_REVIEW_REQUIRED',[],'No silent eviction or skipped alert');
  const registered=[];
  for(const notification of preview.notifications){
   if(!SIGNALS.has(notification.signal))return frozenReport('REJECTED_UNKNOWN_SIGNAL');
   const key=input.windowIndex+':'+notification.signal;
   if(!state.has(key)){
    const channelStatuses=delivery.deliveryRecords.filter(r=>r.signal===notification.signal)
      .map(r=>Object.freeze({channel:r.channel,status:r.status,attempts:r.attempts}));
    if(channelStatuses.length!==2)return frozenReport('REJECTED_INCOMPLETE_CHANNELS');
    state.set(key,Object.freeze({
     key,signal:notification.signal,severity:notification.severity,
     state:'OPEN_SIMULATED',ownerRole:'OWNER_DESIGNATED_INTERNAL',
     backup:'UNASSIGNED',acknowledgement:'NONE',channels:Object.freeze(channelStatuses),
     action:'MANUAL_OWNER_TRIAGE_REQUIRED',actualDelivery:false
    }));
    registered.push(key);
   }
  }
  const records=preview.notifications.map(n=>state.get(input.windowIndex+':'+n.signal))
   .filter(Boolean);
  return frozenReport(registered.length?'SIMULATED_INCIDENTS_REGISTERED':
    'DUPLICATE_WINDOW_SUPPRESSED',records);
 }
 function acknowledge(input){
  if(!hasOnly(input,['signal','windowIndex','mode'])||
    !validWindow(input.windowIndex)||!SIGNALS.has(input.signal)||
    input.mode!=='SIMULATED_OWNER_ACK_ONLY')
   return frozenReport('ACK_REJECTED');
  const key=input.windowIndex+':'+input.signal;
  if(!state.has(key))return frozenReport('ACK_REJECTED_UNKNOWN_INCIDENT');
  const current=state.get(key);
  if(current.acknowledgement==='SIMULATED_ACK')
   return frozenReport('ACK_ALREADY_SIMULATED',[current]);
  const updated=Object.freeze({...current,state:'ACK_SIMULATED',
    acknowledgement:'SIMULATED_ACK',
    action:'REVIEW_FINDINGS_AND_RECOVERY_REQUIRED'});
  state.set(key,updated);
  return frozenReport('ACK_SIMULATED_ONLY_NOT_REAL',[updated]);
 }
 function escalate(input){
  if(!hasOnly(input,['signal','windowIndex','primaryAvailable'])||
    !validWindow(input.windowIndex)||!SIGNALS.has(input.signal)||
    typeof input.primaryAvailable!=='boolean')
   return frozenReport('ESCALATION_REJECTED');
  const current=state.get(input.windowIndex+':'+input.signal);
  if(!current)return frozenReport('ESCALATION_REJECTED_UNKNOWN_INCIDENT');
  return frozenReport(input.primaryAvailable?'PRIMARY_MANUAL_RESPONSE_REQUIRED':
    'NO_BACKUP_ASSIGNED_MANUAL_INTERVENTION_REQUIRED',[current],
    'No escalation performed; owner and backup must approve real policy');
 }
 function summary(){
  return frozenReport('IN_MEMORY_STATE_ONLY',Array.from(state.values()));
 }
 return Object.freeze({evaluate,acknowledge,escalate,summary});
}
module.exports={createG03IncidentReviewLab};
