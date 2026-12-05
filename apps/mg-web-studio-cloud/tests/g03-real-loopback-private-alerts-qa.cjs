'use strict';
// G03: private telemetry + alert preview over REAL local HTTP V63-V66.
// Never reaches Internet; no secrets, recipients, durable storage or live sends.
const assert=require('node:assert/strict');
const http=require('node:http');
const {createHttpSiteGate}=require('../server/http-site-gate-v63.cjs');
const {createNodeHttpTransport}=require('../server/node-http-transport-v64.cjs');
const {createHttpServerBlueprint}=require('../server/http-server-blueprint-v65.cjs');
const {createRequestBudget}=require('../server/request-budget-v66.cjs');
const {createV96PrivateObserver}=require('../server/v96-private-observability.cjs');
const {createV136DualChannelPreview}=require('../server/v136-dual-channel-preview.cjs');
const {simulateV137DualChannel,evaluateV137A3Fixture}=require('../server/v137-dual-channel-offline-fixtures.cjs');
const required={
 GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
 GITHUB_REF:'refs/heads/qa/mg-g02-v115-timeouts-20261205',
 G03_LAB_SCOPE:'MG_G03_LOOPBACK_OBSERVABILITY_ONLY'
};
for(const [key,value] of Object.entries(required)){
 if(process.env[key]!==value)throw Error('G03_BLOCKED: unsafe execution context');
}
for(const k of ['DATABASE_URL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL']){
 if(process.env[k])throw Error('G03_BLOCKED: external DB/Auth env');
}
const org='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const site='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const uid='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const target='/api/v1/organizations/'+org+'/sites/'+site+'/access';
const token='Bearer synthetic-g03-private-only';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function scenario({rateLimit=30,failAt=0,authorizationOverride}={}){
 const observer=createV96PrivateObserver();
 const seen=[];
 let attempts=0,server,port;
 const authorize=async({authorization,organizationId,siteId})=>{
  attempts++;
  if(failAt&&attempts===failAt)throw Error('FICTIONAL_INTERNAL_ERROR');
  if(authorization==='Bearer g03-forbidden')
    return {ok:false,status:403,code:'FORBIDDEN'};
  if(authorization!==token)return {ok:false,status:401,code:'UNAUTHENTICATED'};
  return {ok:true,context:{userId:uid,organizationId,siteId,role:'CLIENT_VIEWER'}};
 };
 const gate=createHttpSiteGate({authorize});
 const transport=createNodeHttpTransport({gate,deadlineMs:1500});
 const observe=e=>{
  assert.deepEqual(Object.keys(e).sort(),['durationBucketMs','event','status']);
  assert.equal(JSON.stringify(e).includes(token),false);
  assert.equal(JSON.stringify(e).includes(uid),false);
  assert.equal(JSON.stringify(e).includes(org),false);
  seen.push(e);
  assert.equal(observer.observe(e),true);
 };
 const admission=createRequestBudget({serve:transport,maxConcurrent:2,
  maxRequestsPerPeer:rateLimit,windowMs:60000,maxPeers:4,observe});
 const blueprint=createHttpServerBlueprint({serve:admission});
 server=http.createServer(blueprint.options,blueprint.onRequest);
 blueprint.configure(server);
 server.maxConnections=4;
 try{
  await new Promise((resolve,reject)=>{
   server.once('error',reject);
   server.listen({host:'127.0.0.1',port:0,exclusive:true},resolve);
  });
  const address=server.address();
  assert.equal(address.address,'127.0.0.1');
  assert.equal(address.family,'IPv4');
  port=address.port;
  async function send({auth=token,path=target,spoof='198.51.100.111'}={}){
   return await new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port,path,method:'GET',agent:false,
     headers:{Host:'localhost',Connection:'close',
      ...(auth===null?{}:{Authorization:auth}),
      'X-Forwarded-For':spoof,'X-Fictional-Role':'CLIENT_OWNER'}},res=>{
      let body='',bytes=0;
      res.on('data',chunk=>{
       bytes+=chunk.length;
       if(bytes>2048){req.destroy();reject(Error('G03_RESPONSE_OVER_LIMIT'));return;}
       body+=chunk.toString('utf8');
      });
      res.on('end',()=>{
       assert.equal(body.includes(uid),false);
       assert.equal(body.includes(token),false);
       resolve(res.statusCode);
      });
     });
    req.setTimeout(3000,()=>req.destroy(Error('G03_CLIENT_TIMEOUT')));
    req.on('error',reject);
    req.end();
   });
  }
  return {send,observer,seen,attempts:()=>attempts};
 }catch(e){server.closeAllConnections();await new Promise(resolve=>server.close(()=>resolve()));throw e;}
 // Do not close until caller has finished requests.
}
async function withScenario(options,fn){
 const observer=createV96PrivateObserver();
 const observed=[];
 let attempts=0;
 const authorize=async({authorization,organizationId,siteId})=>{
  attempts++;
  if(options.failAt&&attempts===options.failAt)throw Error('G03_SYNTHETIC_FAILURE');
  if(authorization==='Bearer g03-forbidden')return {ok:false,status:403,code:'FORBIDDEN'};
  if(authorization!==token)return {ok:false,status:401,code:'UNAUTHENTICATED'};
  return {ok:true,context:{userId:uid,organizationId,siteId,role:'CLIENT_VIEWER'}};
 };
 const gate=createHttpSiteGate({authorize});
 const transport=createNodeHttpTransport({gate,deadlineMs:1500});
 const admit=createRequestBudget({serve:transport,maxConcurrent:2,
  maxRequestsPerPeer:options.rateLimit||30,windowMs:60000,maxPeers:4,observe:e=>{
    assert.deepEqual(Object.keys(e).sort(),['durationBucketMs','event','status']);
    const encoded=JSON.stringify(e);
    for(const privateItem of [uid,token,org,site])assert.equal(encoded.includes(privateItem),false);
    observed.push(e);assert.equal(observer.observe(e),true);
  }});
 const bp=createHttpServerBlueprint({serve:admit});
 const server=http.createServer(bp.options,bp.onRequest);
 bp.configure(server);server.maxConnections=4;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen({host:'127.0.0.1',port:0,exclusive:true},resolve);});
 const addr=server.address();
 assert.equal(addr.address,'127.0.0.1');
 async function send({auth=token,path=target}={}){
  return await new Promise((resolve,reject)=>{
   const req=http.request({host:'127.0.0.1',port:addr.port,path,method:'GET',agent:false,
    headers:{Host:'localhost',Connection:'close',
     ...(auth===null?{}:{Authorization:auth}),
     'X-Forwarded-For':'198.51.100.99','X-Fictional-Role':'CLIENT_OWNER'}},res=>{
     let bytes=0,body='';
     res.on('data',chunk=>{bytes+=chunk.length;if(bytes>2048){req.destroy();reject(Error('G03_RESPONSE_TOO_BIG'));return;}body+=chunk;});
     res.on('end',()=>{assert.equal(body.includes(uid),false);resolve(res.statusCode)});
    });
   req.setTimeout(3000,()=>req.destroy(Error('G03_LOCAL_TIMEOUT')));
   req.on('error',reject);req.end();
  });
 }
 try{return await fn({send,observer,observed})}
 finally{
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  assert.equal(server.address(),null);
 }
}
async function main(){
 await withScenario({rateLimit:18},async({send,observer})=>{
  const statuses=[];
  for(let i=0;i<20;i++)statuses.push(await send());
  assert.deepEqual(statuses.slice(0,18),Array(18).fill(200));
  assert.deepEqual(statuses.slice(18),[429,429]);
  const snap=observer.snapshot();
  assert.equal(snap.total,20);assert.equal(snap.rateLimited429,2);
  assert.deepEqual(snap.candidateSignals,{A1:false,A2:true,A3:null});
  assert.equal(snap.persisted,false);assert.equal(snap.notificationSent,false);
  const p=createV136DualChannelPreview(snap);
  assert.equal(p.validInput,true);assert.equal(p.notifications.length,1);
  assert.equal(p.notifications[0].signal,'A2');
  assert.deepEqual(p.notifications[0].transports.map(t=>t.status),
   ['NOT_CONFIGURED_NOT_SENT','NOT_CONFIGURED_NOT_SENT']);
  const sample=simulateV137DualChannel(snap,{A2:{
   WHATSAPP_BUSINESS_PLATFORM:['SIMULATED_TRANSIENT_FAILURE','SIMULATED_ACCEPTED'],
   TRANSACTIONAL_EMAIL:['SIMULATED_PERMANENT_FAILURE']
  }});
  assert.equal(sample.validScenario,true);assert.equal(sample.sendsPerformed,0);
  assert.equal(sample.providerConnected,false);assert.equal(sample.liveDeliveryConfirmed,false);
  console.log('G03_INTEGRATED_PASS: HTTP_429_A2_PREVIEW_TWO_CHANNELS_NO_SEND');
 });
 await withScenario({rateLimit:30,failAt:20},async({send,observer})=>{
  const statuses=[];
  for(let i=0;i<20;i++)statuses.push(await send());
  assert.deepEqual(statuses.slice(0,19),Array(19).fill(200));
  assert.equal(statuses[19],503);
  const snap=observer.snapshot();
  assert.equal(snap.total,20);assert.equal(snap.server5xx,1);
  assert.deepEqual(snap.candidateSignals,{A1:true,A2:false,A3:null});
  const p=createV136DualChannelPreview(snap);
  assert.equal(p.validInput,true);assert.equal(p.notifications.length,1);
  assert.equal(p.notifications[0].signal,'A1');
  assert.equal(p.notificationSent,false);
  console.log('G03_INTEGRATED_PASS: HTTP_503_A1_PREVIEW_NOT_SENT');
 });
 await withScenario({rateLimit:30},async({send,observer})=>{
  assert.equal(await send({auth:null}),401);
  assert.equal(await send({auth:'Bearer g03-forbidden'}),403);
  assert.equal(await send({path:'/invalid'}),404);
  const snap=observer.snapshot();
  assert.equal(snap.client4xx,3);assert.equal(snap.total,3);
  assert.equal(snap.candidateSignals.A1,false);
  assert.equal(snap.candidateSignals.A2,false);
  assert.equal(snap.correlationAvailable,false);
  console.log('G03_INTEGRATED_PASS: HTTP_401_403_404_PRIVATE_COUNTS_NO_CROSS_LAYER_CORRELATION');
 });
 const a3=evaluateV137A3Fixture({independentTrafficConfirmed:true,minutesWithoutTelemetry:10});
 assert.equal(a3.validFixture,true);assert.equal(a3.simulatedCandidate,true);
 assert.equal(a3.independentTrafficVerified,false);
 console.log('G03_INTEGRATED_PASS: A3_SIMULATED_ONLY');
 console.log('G03_RESULT: LOOPBACK_SYNTHETIC_PASS; NO_REAL_DELIVERY; NO_RETENTION; NO_REAL_PROXY; NO_INDEPENDENT_TRAFFIC; OBS_01_02_03_04=PENDING; V67=0/32; PRODUCTION=NO_GO');
}
const watchdog=setTimeout(()=>{console.error('G03_FAILED: timeout');process.exit(2)},80000);
main().catch(e=>{console.error('G03_FAILED: '+(e?.message?.startsWith('G03_')?e.message:'LOCAL_INTEGRATION_ASSERTION'));process.exitCode=1;}).finally(()=>clearTimeout(watchdog));
