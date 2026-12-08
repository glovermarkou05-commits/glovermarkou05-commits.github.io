'use strict';
// G27 SIMULATED "OTHER AUTHORITY": separate process and directory ONLY.
// Both this process and G26 SQLite run with SAME GitHub runner OS/admin.
// Its private key is test-only and written in RUNNER_TEMP; no WORM, HSM,
// secure remote provenance or independent real-world security boundary.
const fs=require('node:fs');
const path=require('node:path');
const {generateKeyPairSync,createHash,sign,createPublicKey,verify}=
 require('node:crypto');
const {validState,QA,ZERO}=require('../server/g25-synthetic-external-custody.cjs');
const {anchorBytes,receiptDigest}=require('../server/g27-separate-authority-anchor-verifier.cjs');
const STREAM='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const AUTHORITY='g27-ci-local-simulated-authority';
const ID=/^[a-z0-9-]{5,64}$/;
const HEX=/^[a-f0-9]{64}$/;
const K=['version','projectRef','streamId','authorityId','revision',
 'lastDeliverySeq','lastChangeId','checkpointDigest','previousAnchorDigest',
 'issuedAtSec'];
function fail(code){process.stdout.write(JSON.stringify({ok:false,code})+'\n');process.exit(0);}
function only(o,keys){return o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(o,k));}
function safeRoot(suite){
 if(process.env.CI!=='true'||process.env.G27_DISPOSABLE_ONLY!=='1'||
    !process.env.RUNNER_TEMP||typeof suite!=='string'||!ID.test(suite))
  fail('G27_CI_ONLY_OR_BAD_SUITE');
 const root=fs.realpathSync(process.env.RUNNER_TEMP);
 const dir=path.join(root,'mg-g27-separate-anchor-'+suite);
 if(fs.existsSync(dir)&&fs.lstatSync(dir).isSymbolicLink())
  fail('G27_UNSAFE_AUTHORITY_PATH');
 return dir;
}
function safelyWrite(file,data){
 fs.writeFileSync(file,data,{encoding:'utf8',mode:0o600,flag:'wx'});
 const fd=fs.openSync(file,'r');
 try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
}
function syncDir(dir){
 try{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
 catch{} // no simulated offsite durability guarantee
}
function stored(dir){
 const secret=path.join(dir,'ephemeral-test-only-private.pem');
 const publicFile=path.join(dir,'public.pem');
 const latestFile=path.join(dir,'latest.json');
 if(!fs.existsSync(dir)){
  fs.mkdirSync(dir,{mode:0o700});
  const kp=generateKeyPairSync('ed25519');
  safelyWrite(secret,kp.privateKey.export({type:'pkcs8',format:'pem'}));
  safelyWrite(publicFile,kp.publicKey.export({type:'spki',format:'pem'}));
  const genesis={
   version:1,projectRef:QA,streamId:STREAM,authorityId:AUTHORITY,
   revision:0,lastDeliverySeq:0,lastChangeId:0,checkpointDigest:ZERO,
   previousAnchorDigest:ZERO,issuedAtSec:Math.floor(Date.now()/1000)
  };
  const sig=sign(null,anchorBytes(genesis),kp.privateKey).toString('base64url');
  const payload=JSON.stringify({anchor:genesis,signatureBase64url:sig});
  safelyWrite(path.join(dir,'anchor-000000.json'),payload);
  safelyWrite(latestFile,payload);
  safelyWrite(path.join(dir,'initialized'),'lab-only\n');
  syncDir(dir);
 }
 for(const f of [secret,publicFile,latestFile,
  path.join(dir,'initialized'),path.join(dir,'anchor-000000.json')]){
  if(!fs.existsSync(f)||fs.lstatSync(f).isSymbolicLink())
   fail('G27_SIMULATED_AUTHORITY_INCOMPLETE');
 }
 const pem=fs.readFileSync(publicFile,'utf8');
 const priv=fs.readFileSync(secret,'utf8');
 if(createPublicKey(priv).export({type:'spki',format:'pem'})!==pem)
  fail('G27_KEY_PAIR_DIVERGENT');
 const envelope=JSON.parse(fs.readFileSync(latestFile,'utf8'));
 if(!only(envelope,['anchor','signatureBase64url'])||
    !only(envelope.anchor,K)||envelope.anchor.projectRef!==QA||
    envelope.anchor.streamId!==STREAM||
    envelope.anchor.authorityId!==AUTHORITY)
  fail('G27_ANCHOR_CORRUPTED');
 const archive=path.join(dir,
  'anchor-'+String(envelope.anchor.revision).padStart(6,'0')+'.json');
 if(!fs.existsSync(archive)||fs.readFileSync(archive,'utf8')!==JSON.stringify(envelope))
  fail('G27_LATEST_ARCHIVE_MISMATCH');
 const archiveNumbers=fs.readdirSync(dir).filter(x=>/^anchor-\d{6}\.json$/.test(x));
 if(archiveNumbers.length!==envelope.anchor.revision+1)
  fail('G27_ANCHOR_ARCHIVE_GAP_OR_ROLLBACK');
 if(!verify(null,anchorBytes(envelope.anchor),pem,
  Buffer.from(envelope.signatureBase64url,'base64url')))
  fail('G27_INVALID_STORED_SIGNATURE');
 return{pem,priv,envelope,latestFile};
}
function execute(payload){
 if(!only(payload,['op','suite'])&&!only(payload,['op','suite','state']))
  fail('G27_UNKNOWN_AUTHORITY_REQUEST');
 const {op,suite}=payload;
 if(op!=='latest'&&op!=='publish')fail('G27_UNKNOWN_AUTHORITY_REQUEST');
 if(op==='latest'&&Object.prototype.hasOwnProperty.call(payload,'state'))
  fail('G27_UNKNOWN_AUTHORITY_REQUEST');
 if(op==='publish'&&!Object.prototype.hasOwnProperty.call(payload,'state'))
  fail('G27_UNKNOWN_AUTHORITY_REQUEST');
 const dir=safeRoot(suite);
 const ctx=stored(dir);
 const fingerprint=createHash('sha256').update(
  createPublicKey(ctx.pem).export({type:'spki',format:'der'})).digest('hex');
 if(op==='latest')return{ok:true,receipt:ctx.envelope,publicKeyPem:ctx.pem,
  publicKeyFingerprint:fingerprint};
 const state=payload.state;
 if(!validState(state)||state.revision!==ctx.envelope.anchor.revision+1||
    state.lastDeliverySeq!==state.revision||
    state.lastChangeId<=ctx.envelope.anchor.lastChangeId||
    !HEX.test(state.checkpointDigest))
  fail('G27_SOURCE_STATE_NOT_ELIGIBLE_FOR_SIMULATED_SIGNING');
 // No trusted source confirmation. This worker trusts a caller-supplied state.
 const anchor={version:1,projectRef:QA,streamId:STREAM,
  authorityId:AUTHORITY,revision:state.revision,
  lastDeliverySeq:state.lastDeliverySeq,
  lastChangeId:state.lastChangeId,checkpointDigest:state.checkpointDigest,
  previousAnchorDigest:receiptDigest(ctx.envelope),
  issuedAtSec:Math.floor(Date.now()/1000)};
 const newReceipt={anchor,
  signatureBase64url:sign(null,anchorBytes(anchor),ctx.priv).toString('base64url')};
 const data=JSON.stringify(newReceipt);
 // Append-only local archive + a replaceable "latest" pointer. Neither is WORM.
 const record=path.join(dir,'anchor-'+String(anchor.revision).padStart(6,'0')+'.json');
 if(fs.existsSync(record))fail('G27_DUPLICATE_AUTHORITY_REVISION');
 safelyWrite(record,data);
 const stage=path.join(dir,'pending-'+process.pid+'.tmp');
 safelyWrite(stage,data);
 fs.renameSync(stage,ctx.latestFile);
 syncDir(dir);
 return{ok:true,receipt:newReceipt,publicKeyPem:ctx.pem,
  publicKeyFingerprint:fingerprint};
}
try{
 const input=JSON.parse(fs.readFileSync(0,'utf8'));
 process.stdout.write(JSON.stringify(execute(input))+'\n');
}catch{
 fail('G27_SIMULATED_AUTHORITY_UNAVAILABLE');
}
