'use strict';
// G26 DISPOSABLE CI ONLY: persists G25 synthetic custody to 2 SQLite files
// on the SAME runner and admin domain. It is NOT independent, WORM or safe
// for production. Uses no network, no Supabase credentials and no real data.
const {spawnSync}=require('node:child_process');
const {resolve}=require('node:path');
const {QA,validState}=require('./g25-synthetic-external-custody.cjs');
const SUITE=/^[a-z0-9-]{5,64}$/;
const CMD=resolve(__dirname,'../qa/g26-sqlite-custody-worker.py');
function createG26DisposableSQLiteCustody({scope,projectRef,suiteId,faultMode=null}={}){
 if(scope!=='G26_DISPOSABLE_SQLITE_ONLY'||projectRef!==QA||
  !SUITE.test(suiteId||'')||!['before_commit','after_commit',null].includes(faultMode)||
  process.env.CI!=='true'||process.env.G26_DISPOSABLE_ONLY!=='1'||
  typeof process.env.RUNNER_TEMP!=='string'||process.env.RUNNER_TEMP.length<5)
  throw TypeError('G26_ISOLATED_CI_SCOPE_REQUIRED');
 const invoke=(payload)=>{
  const response=spawnSync('python3',[CMD],{
   input:JSON.stringify({suite:suiteId,...payload}),encoding:'utf8',
   timeout:15000,maxBuffer:1024*1024,
   env:{PATH:process.env.PATH??'',CI:'true',G26_DISPOSABLE_ONLY:'1',
    RUNNER_TEMP:process.env.RUNNER_TEMP,PYTHONDONTWRITEBYTECODE:'1'}
  });
  if(response.error||response.status!==0)
   throw Error('G26_COMMIT_OUTCOME_UNKNOWN_OR_WORKER_UNAVAILABLE');
  let data;
  try{data=JSON.parse(response.stdout.trim());}catch{
   throw Error('G26_INVALID_SQLITE_WORKER_RESPONSE');
  }
  if(data?.ok!==true)throw Error('G26_DISPOSABLE_STORAGE_DENIED');
  return data;
 };
 return Object.freeze({
  async load(){
   const payload=invoke({op:'load'}).state;
   if(!validState(payload))throw Error('G26_INVALID_CUSTODY_STATE');
   return payload;
  },
  async compareAndSwap(expectedRevision,next){
   if(!validState(next)||!Number.isSafeInteger(expectedRevision)||
      expectedRevision<0||next.revision!==expectedRevision+1)
    throw TypeError('G26_INVALID_CAS_CANDIDATE');
   const data=invoke({op:'cas',expectedRevision,nextState:next,fault:faultMode});
   return data.swapped===true;
  },
  readiness:Object.freeze({
   scope:'G26_DISPOSABLE_SQLITE_ONLY',qaProjectRef:QA,
   persistenceLabOnly:true,attachedDatabaseRollbackJournal:true,
   trustedExternalWitness:false,realCDC:false,
   independentlyGovernedOffsiteAnchor:false,
   immutableWORM:false,productionAuthorized:false,formalV67Pass:0,
   decision:'NO_GO'
  })
 });
}
module.exports={createG26DisposableSQLiteCustody};
