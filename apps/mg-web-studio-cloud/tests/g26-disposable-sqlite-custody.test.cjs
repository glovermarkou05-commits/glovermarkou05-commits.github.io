'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {writeFileSync,copyFileSync,rmSync,existsSync,symlinkSync}=require('node:fs');
const {join,resolve}=require('node:path');
const {spawnSync,spawn}=require('node:child_process');
const {createG26DisposableSQLiteCustody}=require('../server/g26-disposable-sqlite-custody.cjs');
const {validState,QA,ZERO}=require('../server/g25-synthetic-external-custody.cjs');
if(process.env.CI!=='true'||process.env.G26_DISPOSABLE_ONLY!=='1'||
 !process.env.RUNNER_TEMP)throw Error('G26_DISPOSABLE_CI_ONLY');
const ROOT=resolve(process.env.RUNNER_TEMP);
const worker=resolve(__dirname,'../qa/g26-sqlite-custody-worker.py');
const ID='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DIG='a'.repeat(64),DIG2='b'.repeat(64),HASH='c'.repeat(64);
const suite=i=>'g26-case-'+String(i).padStart(2,'0')+'-'+process.pid;
const storage=i=>({lab:join(ROOT,'mg-g26-custody-'+suite(i)),
 sentinel:join(ROOT,'mg-g26-initialized-'+suite(i))});
const make=(i,custom={})=>createG26DisposableSQLiteCustody({
 scope:'G26_DISPOSABLE_SQLITE_ONLY',projectRef:QA,suiteId:suite(i),...custom});
const next=(prev,i=1)=>{
 const record={deliverySeq:i,sourceCommitRef:ID,batchId:ID,
  checkpointDigest:i===1?DIG:DIG2,receiptHash:HASH,lastChangeId:4+i};
 return{revision:i,lastDeliverySeq:i,lastChangeId:4+i,
  checkpointDigest:record.checkpointDigest,records:[...prev.records,record]};
};
const stateZero=()=>({revision:0,lastDeliverySeq:0,lastChangeId:0,
 checkpointDigest:ZERO,records:[]});
function py(code,params=[]){
 const x=spawnSync('python3',['-c',code,...params],{encoding:'utf8',timeout:12000});
 assert.equal(x.status,0,x.stderr);
 return x.stdout.trim();
}
const response=request=>{
 const x=spawnSync('python3',[worker],{input:JSON.stringify(request),encoding:'utf8',
  env:{PATH:process.env.PATH??'',CI:'true',G26_DISPOSABLE_ONLY:'1',RUNNER_TEMP:ROOT}});
 return{status:x.status,data:x.status===0?JSON.parse(x.stdout):null};
};
const deny=async s=>assert.rejects(s.load(),/G26_/);
function paths(i){const x=storage(i);return{
 main:join(x.lab,'ledger.sqlite3'),witness:join(x.lab,'witness.sqlite3'),...x};}
const txSQL=(file,sql)=>py('import sqlite3,sys;db=sqlite3.connect(sys.argv[1]);db.execute(sys.argv[2]);db.commit();db.close()',
 [file,sql]);
// Each case uses a different disposable lab ID; never accesses a hosted database.
test('01 first start creates separate persisted SQLite custody and anchor with genesis',async()=>{
 const s=make(1);assert.deepEqual(await s.load(),stateZero());
 const {main,witness,sentinel}=paths(1);
 assert.ok(existsSync(main)&&existsSync(witness)&&existsSync(sentinel));
 assert.equal(py('import os,sys;print(oct(os.stat(sys.argv[1]).st_mode&0o777))',[main]),'0o600');
 assert.equal(s.readiness.productionAuthorized,false);
 assert.equal(s.readiness.independentlyGovernedOffsiteAnchor,false);
});
test('02 actual CAS persists revision across independent Node adapter instances',async()=>{
 const x=make(2),a=await x.load(),b=next(a);
 assert.equal(validState(b),true);
 assert.equal(await x.compareAndSwap(0,b),true);
 assert.deepEqual(await make(2).load(),b);
});
test('03 stale CAS returns false and cannot overwrite committed ledger',async()=>{
 const x=make(3);let s=await x.load();const b=next(s);
 assert.equal(await x.compareAndSwap(0,b),true);
 assert.equal(await x.compareAndSwap(0,b),false);
 assert.deepEqual(await x.load(),b);
});
test('04 two independent Python processes CAS same revision: only one commits',async()=>{
 const s=make(4),a=await s.load(),b=next(a);
 const args={op:'cas',suite:suite(4),expectedRevision:0,nextState:b};
 const exec=()=>new Promise(resolve=>{
  const p=spawn('python3',[worker],{env:{PATH:process.env.PATH??'',CI:'true',
   G26_DISPOSABLE_ONLY:'1',RUNNER_TEMP:ROOT}});
  let o='';p.stdout.setEncoding('utf8');p.stdout.on('data',c=>o+=c);
  p.on('close',code=>resolve({code,body:JSON.parse(o)}));
  p.stdin.end(JSON.stringify(args));
 });
 const res=await Promise.all([exec(),exec()]);
 assert.deepEqual(res.map(x=>x.body.swapped).sort(),[false,true]);
 assert.deepEqual(await s.load(),b);
});
test('05 termination before COMMIT rolls back both attached SQLite databases',async()=>{
 const baseline=make(5);const a=await baseline.load(),b=next(a);
 const crash=make(5,{faultMode:'before_commit'});
 await assert.rejects(crash.compareAndSwap(0,b),/G26_COMMIT_OUTCOME_UNKNOWN/);
 assert.deepEqual(await make(5).load(),a);
 assert.equal(await baseline.compareAndSwap(0,b),true);
});
test('06 termination after COMMIT causes unknown ACK, consistent recovery',async()=>{
 const s=make(6),a=await s.load(),b=next(a);
 await assert.rejects(make(6,{faultMode:'after_commit'}).compareAndSwap(0,b),/G26_COMMIT_OUTCOME_UNKNOWN/);
 assert.deepEqual(await make(6).load(),b);
 assert.equal(await make(6).compareAndSwap(0,b),false);
});
test('07 local ledger content tampering without hash update fails closed',async()=>{
 const s=make(7);await s.load();
 txSQL(paths(7).main,"UPDATE custody_state SET payload='{}' WHERE id=1");
 await deny(s);
});
test('08 overwrite ledger revision alone is caught by separate anchor',async()=>{
 const s=make(8);await s.load();
 txSQL(paths(8).main,'UPDATE custody_state SET revision=77 WHERE id=1');
 await deny(s);
});
test('09 overwrite witness digest alone is caught by ledger',async()=>{
 const s=make(9);await s.load();
 txSQL(paths(9).witness,"UPDATE last_anchor SET checkpoint_digest='"+DIG+"' WHERE id=1");
 await deny(s);
});
test('10 restore only OLD LEDGER snapshot after advancing is rejected',async()=>{
 const s=make(10);const a=await s.load();
 const back=join(ROOT,'g26-old-ledger-'+suite(10)+'.sqlite3');
 copyFileSync(paths(10).main,back);
 await s.compareAndSwap(0,next(a));
 copyFileSync(back,paths(10).main);
 await deny(s);
});
test('11 restore only OLD WITNESS snapshot after advancing is rejected',async()=>{
 const s=make(11);const a=await s.load();
 const back=join(ROOT,'g26-old-witness-'+suite(11)+'.sqlite3');
 copyFileSync(paths(11).witness,back);
 await s.compareAndSwap(0,next(a));
 copyFileSync(back,paths(11).witness);
 await deny(s);
});
test('12 both files restored together are NOT detected: no external anti-rollback',async()=>{
 const s=make(12),a=await s.load();
 const backups=[paths(12).main,paths(12).witness].map((f,i)=>{
  const backup=join(ROOT,'g26-both-'+suite(12)+'-'+i+'.sqlite3');
  copyFileSync(f,backup);return backup;
 });
 await s.compareAndSwap(0,next(a));
 copyFileSync(backups[0],paths(12).main);
 copyFileSync(backups[1],paths(12).witness);
 assert.deepEqual(await s.load(),a); // attacker controlling BOTH files wins
 assert.equal(s.readiness.independentlyGovernedOffsiteAnchor,false);
});
test('13 missing either database file refuses to recreate mirror',async()=>{
 const s=make(13);await s.load();rmSync(paths(13).witness);
 await deny(s);
});
test('14 removing BOTH DB files does not silently reset while sentinel exists',async()=>{
 const s=make(14);await s.load();rmSync(paths(14).witness);rmSync(paths(14).main);
 await deny(s);
});
test('15 deleting bootstrap sentinel refuses existing databases',async()=>{
 const s=make(15);await s.load();rmSync(paths(15).sentinel);
 await deny(s);
});
test('16 corruption of SQLite file is refused without printing contents',async()=>{
 const s=make(16);await s.load();
 writeFileSync(paths(16).main,'corrupted and not a sqlite database');
 await deny(s);
});
test('17 path traversal and missing CI scope rejected before launching worker',()=>{
 for(const v of [{scope:'PRODUCTION'},{projectRef:'something-else'},
  {suiteId:'../../production'},{suiteId:'x'}]){
  assert.throws(()=>make(17,v),TypeError);
 }
 const check=response({op:'load',suite:'../../production'});
 assert.equal(check.status,0);
 assert.equal(check.data.ok,false);
});
test('18 symlink root is refused instead of following attacker path',async()=>{
 const s=make(18);const loc=paths(18);
 symlinkSync(ROOT,loc.lab);
 await deny(s);
});
test('19 transition history survives second CAS and independent process read',async()=>{
 const a=make(19);let start=await a.load();
 const one=next(start,1);assert.equal(await a.compareAndSwap(0,one),true);
 const two=next(one,2);assert.equal(await make(19).compareAndSwap(1,two),true);
 assert.deepEqual(await make(19).load(),two);
});
test('20 invalid direct CAS state is rejected even with fake revision',async()=>{
 const s=make(20);await s.load();
 await assert.rejects(s.compareAndSwap(0,{revision:1,records:[],productionAuthorized:true}),/G26_INVALID_CAS/);
 assert.deepEqual(await s.load(),stateZero());
});
