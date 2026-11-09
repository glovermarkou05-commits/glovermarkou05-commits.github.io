'use strict';
// V137: OFFLINE synthetic fixture only. No providers, secrets, recipients,
// storage, networking, timers, retries, jobs, or actual notification delivery.
const {createV136DualChannelPreview}=require('./v136-dual-channel-preview.cjs');
const CHANNELS=Object.freeze(['WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL']);
const SIGNALS=Object.freeze(['A1','A2']);
const OUTCOMES=Object.freeze(['SIMULATED_ACCEPTED','SIMULATED_TRANSIENT_FAILURE','SIMULATED_PERMANENT_FAILURE']);
const MAX_ATTEMPTS=3;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  (Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
function validFixture(fixture){
  try{
    if(!record(fixture)||!Object.keys(fixture).every(k=>SIGNALS.includes(k)))return false;
    for(const signal of Object.keys(fixture)){
      const channels=fixture[signal];
      if(!record(channels)||!Object.keys(channels).every(k=>CHANNELS.includes(k)))return false;
      for(const channel of Object.keys(channels)){
        const attempts=channels[channel];
        if(!Array.isArray(attempts)||attempts.length<1||attempts.length>MAX_ATTEMPTS||
          Object.keys(attempts).length!==attempts.length)return false;
        for(let i=0;i<attempts.length;i++){
          if(!own(attempts,i)||!OUTCOMES.includes(attempts[i]))return false;
        }
      }
    }
    return true;
  }catch{return false;}
}
function replay(attempts){
  if(!attempts)return Object.freeze({status:'SIMULATED_NOT_ATTEMPTED',attempts:0});
  for(let i=0;i<attempts.length;i++){
    const outcome=attempts[i];
    if(outcome==='SIMULATED_ACCEPTED'||outcome==='SIMULATED_PERMANENT_FAILURE')
      return Object.freeze({status:outcome,attempts:i+1});
  }
  return Object.freeze({status:attempts.length===MAX_ATTEMPTS
    ?'SIMULATED_RETRY_EXHAUSTED':'SIMULATED_RETRY_PENDING',attempts:attempts.length});
}
function simulateV137DualChannel(snapshot,fixture={}){
  const preview=createV136DualChannelPreview(snapshot);
  const validScenario=validFixture(fixture)&&
    Object.keys(fixture).every(k=>preview.notifications.some(n=>n.signal===k));
  const deliveryRecords=[];
  if(preview.validInput&&validScenario){
    for(const notification of preview.notifications){
      for(const channel of CHANNELS){
        const attempts=own(fixture,notification.signal)&&own(fixture[notification.signal],channel)
          ?fixture[notification.signal][channel]:null;
        const result=replay(attempts);
        deliveryRecords.push(Object.freeze({signal:notification.signal,channel,
          status:result.status,attempts:result.attempts,synthetic:true,
          realDeliveryConfirmed:false}));
      }
    }
  }
  return Object.freeze({mode:'OFFLINE_SYNTHETIC_ONLY',validInput:preview.validInput,
    validScenario,sendsPerformed:0,providerConnected:false,liveDeliveryConfirmed:false,
    durableOutbox:false,deduplicationReady:false,retriesScheduled:false,
    deliveryRecords:Object.freeze(deliveryRecords)});
}
function evaluateV137A3Fixture(fixture){
  try{
    if(!record(fixture)||Object.keys(fixture).sort().join('|')!==
      'independentTrafficConfirmed|minutesWithoutTelemetry'||
      typeof fixture.independentTrafficConfirmed!=='boolean'||
      !Number.isSafeInteger(fixture.minutesWithoutTelemetry)||
      fixture.minutesWithoutTelemetry<0||fixture.minutesWithoutTelemetry>1440)
      throw Error('invalid fixture');
    return Object.freeze({validFixture:true,
      simulatedCandidate:fixture.independentTrafficConfirmed&&fixture.minutesWithoutTelemetry>=10,
      independentTrafficVerified:false,status:'OFFLINE_FIXTURE_ONLY_NO_LIVE_EVIDENCE'});
  }catch{
    return Object.freeze({validFixture:false,simulatedCandidate:false,
      independentTrafficVerified:false,status:'INVALID_OFFLINE_FIXTURE'});
  }
}
module.exports={simulateV137DualChannel,evaluateV137A3Fixture};
