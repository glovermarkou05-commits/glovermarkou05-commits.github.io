'use strict';
// G03: disposable PG17 outbox laboratory ONLY. Never imports providers or sends.
// Uses V136 for strict private snapshots. No personal data, tokens or payload bodies.
const {randomUUID}=require('node:crypto');
const {createV136DualChannelPreview}=require('../server/v136-dual-channel-preview.cjs');
const CHANNELS=Object.freeze(['WHATSAPP_BUSINESS_PLATFORM','TRANSACTIONAL_EMAIL']);
const OUTCOMES=new Set(['SIMULATED_ACCEPTED','SIMULATED_TRANSIENT_FAILURE','SIMULATED_PERMANENT_FAILURE']);
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(x))&&
  Object.keys(x).sort().join('|')===keys.slice().sort().join('|');
const windowOk=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000;
const result=(status,extra={})=>Object.freeze({mode:'PG17_DISPOSABLE_QA_NO_REAL_DELIVERY',
  status,realDeliveryConfirmed:false,notificationsSent:0,...extra});

function createG03Pg17OutboxLab(pool) {
 if(!pool||typeof pool.connect!=='function'||typeof pool.query!=='function')
  throw new TypeError('Explicit disposable test pool required');
 async function persist(input,{injectRollbackAfterIncident=false}={}){
  if(!exact(input,['snapshot','windowIndex'])||!windowOk(input.windowIndex))
   return result('REJECTED_INPUT');
  const preview=createV136DualChannelPreview(input.snapshot);
  if(!preview.validInput||preview.deliveryAuthorized||preview.notificationSent||
     preview.destinationsConfigured||preview.persistentQueue||preview.signalA3!=='NOT_EVALUABLE_WITHOUT_INDEPENDENT_CONFIRMED_TRAFFIC')
   return result('REJECTED_UNSAFE_SNAPSHOT');
  const entries=preview.notifications;
  if(entries.length===0)return result('NO_CANDIDATE');
  if(entries.length>2||entries.some(x=>!['A1','A2'].includes(x.signal)||
     !['HIGH','MEDIUM'].includes(x.severity)||
     x.transports.length!==2||
     CHANNELS.some((name,i)=>x.transports[i].channel!==name||
       x.transports[i].status!=='NOT_CONFIGURED_NOT_SENT')))
   return result('REJECTED_UNEXPECTED_NOTIFICATION');
  let client;let inserted=0;let rows=0;
  try{
   client=await pool.connect();
   await client.query('BEGIN');
   for(const entry of entries){
    const a=await client.query(
     'INSERT INTO mg_g03_qa.incident(window_index,signal,severity) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING signal',
     [input.windowIndex,entry.signal,entry.severity]);
    inserted+=a.rowCount;
    if(injectRollbackAfterIncident)throw Error('G03_DISPOSABLE_INJECT_ROLLBACK');
    for(const channel of CHANNELS){
     const r=await client.query(
      'INSERT INTO mg_g03_qa.outbox(window_index,signal,channel) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING channel',
      [input.windowIndex,entry.signal,channel]);
     rows+=r.rowCount;
    }
   }
   await client.query('COMMIT');
   return result('PG17_COMMITTED_SYNTHETIC',Object.freeze({incidentsInserted:inserted,outboxRowsInserted:rows}));
  }catch{
   if(client){
    try{await client.query('ROLLBACK')}catch{}
   }
   return result('PG17_DENIED_OR_ROLLED_BACK');
  }finally{
   if(client){try{client.release()}catch{}}
  }
 }
 async function claim(windowIndex){
  if(!windowOk(windowIndex))return result('CLAIM_REJECTED');
  const claimToken=randomUUID();
  try{
   const q=await pool.query(
    `WITH next AS (
       SELECT window_index,signal,channel FROM mg_g03_qa.outbox
       WHERE window_index=$2 AND attempt_count<3 AND
        (state='QUEUED_SIMULATED' OR
          (state='LEASED_SIMULATED' AND lease_until<clock_timestamp()))
       ORDER BY signal,channel
       FOR UPDATE SKIP LOCKED LIMIT 1
     )
     UPDATE mg_g03_qa.outbox o
     SET state='LEASED_SIMULATED',claim_token=$1::uuid,
         lease_until=clock_timestamp()+interval '10 seconds',
         attempt_count=o.attempt_count+1
     FROM next n
     WHERE o.window_index=n.window_index AND o.signal=n.signal AND o.channel=n.channel
     RETURNING o.signal,o.channel,o.window_index,o.attempt_count`,
    [claimToken,windowIndex]);
   if(q.rowCount===0)return result('NO_ELIGIBLE_SIMULATED_WORK');
   const row=q.rows[0];
   return result('LEASED_SIMULATED',{claimToken,signal:row.signal,channel:row.channel,
     windowIndex:Number(row.window_index),attemptCount:row.attempt_count});
  }catch{return result('CLAIM_DB_ERROR_NO_SEND')}
 }
 async function settle(input){
  if(!exact(input,['windowIndex','signal','channel','claimToken','outcome'])||
    !windowOk(input.windowIndex)||!['A1','A2'].includes(input.signal)||
    !CHANNELS.includes(input.channel)||!OUTCOMES.has(input.outcome)||
    typeof input.claimToken!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.claimToken))
   return result('SETTLE_REJECTED');
  try{
   const q=await pool.query(
    `UPDATE mg_g03_qa.outbox SET
     state=CASE WHEN $5='SIMULATED_ACCEPTED' THEN 'ACCEPTED_SIMULATED'
      WHEN $5='SIMULATED_PERMANENT_FAILURE' THEN 'TERMINAL_SIMULATED'
      WHEN attempt_count>=3 THEN 'TERMINAL_SIMULATED'
      ELSE 'QUEUED_SIMULATED' END,
     claim_token=NULL,lease_until=NULL
     WHERE window_index=$1 AND signal=$2 AND channel=$3 AND claim_token=$4::uuid
       AND state='LEASED_SIMULATED' AND lease_until>clock_timestamp()
     RETURNING state`,
    [input.windowIndex,input.signal,input.channel,input.claimToken,input.outcome]);
   return q.rowCount===1?result('SETTLED_SIMULATED',{state:q.rows[0].state}):
    result('STALE_OR_DUPLICATE_TOKEN_REJECTED');
  }catch{return result('SETTLE_DB_ERROR_NO_SEND')}
 }
 return Object.freeze({persist,claim,settle});
}
module.exports={createG03Pg17OutboxLab};
