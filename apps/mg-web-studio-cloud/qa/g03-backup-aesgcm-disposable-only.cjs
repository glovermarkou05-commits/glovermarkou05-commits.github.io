'use strict';
// G03 disposable QA encryption envelope. Never reads provider credentials,
// sends messages, or uses production files. A single in-memory AES-256-GCM key
// is saved in a temporary runner-only file to exercise recovery, NOT KMS.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const env=process.env;
const required={
  GITHUB_ACTIONS:'true',CI:'true',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
  GITHUB_REF:'refs/heads/qa/mg-g03-dr-recovery-20261205',
  G03_DR_ENVELOPE:'DISPOSABLE_PG17_BACKUP_ONLY'
};
for(const [k,v] of Object.entries(required))
 if(env[k]!==v)throw Error('G03_CRYPTO_BLOCKED: '+k);
for(const k of ['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL',
  'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(env[k])throw Error('G03_CRYPTO_BLOCKED: external secret');
const [mode,plainPath,encPath,keyPath]=process.argv.slice(2);
const tmp=env.RUNNER_TEMP||'';
assert.ok(path.isAbsolute(tmp)&&tmp.length>8,'runner temp required');
const goodPath=s=>typeof s==='string'&&path.isAbsolute(s)&&
  s.startsWith(tmp+path.sep)&&s.includes(path.sep+'g03-dr-')&&
  !s.includes('..');
for(const f of [plainPath,encPath,keyPath])
 if(!goodPath(f))throw Error('G03_CRYPTO_BLOCKED: path');
const MAGIC=Buffer.from('MGG03QA1');
const AAD=Buffer.from('MG_G03_DISPOSABLE_PG17_BACKUP_2026_12_05_V1','ascii');
const MAX=4*1024*1024;
const readLimited=p=>{
 const st=fs.lstatSync(p);assert.ok(st.isFile()&&!st.isSymbolicLink());
 assert.ok(st.size>0&&st.size<MAX);
 assert.equal(st.mode&0o777,0o600);
 return fs.readFileSync(p);
};
const encrypt=(raw,key)=>{
 const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);
 cipher.setAAD(AAD);
 const encrypted=Buffer.concat([cipher.update(raw),cipher.final()]);
 return Buffer.concat([MAGIC,nonce,cipher.getAuthTag(),encrypted]);
};
const decrypt=(sealed,key)=>{
 if(sealed.length<=MAGIC.length+12+16||
  !crypto.timingSafeEqual(sealed.subarray(0,MAGIC.length),MAGIC))
   throw Error('G03_CRYPTO_DENIED_FORMAT');
 const iv=sealed.subarray(8,20),tag=sealed.subarray(20,36),data=sealed.subarray(36);
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,iv);
 decipher.setAAD(AAD);decipher.setAuthTag(tag);
 return Buffer.concat([decipher.update(data),decipher.final()]);
};
if(!['encrypt','decrypt','verify-tamper','verify-wrong-key'].includes(mode))
 throw Error('G03_CRYPTO_BLOCKED: mode');
if(mode==='encrypt'){
 const raw=readLimited(plainPath),key=crypto.randomBytes(32),sealed=encrypt(raw,key);
 fs.writeFileSync(keyPath,key,{flag:'wx',mode:0o600});
 fs.writeFileSync(encPath,sealed,{flag:'wx',mode:0o600});
 assert.equal(readLimited(keyPath).length,32);
 assert.equal(readLimited(encPath).length,raw.length+36);
 assert.ok(!readLimited(encPath).includes(raw),'ciphertext cannot contain literal raw backup');
 console.log('G03_CRYPTO_PASS: AES_256_GCM_ENVELOPE_AND_PRIVATE_TEMP_KEY');
}else if(mode==='decrypt'){
 const key=readLimited(keyPath);assert.equal(key.length,32);
 const data=decrypt(readLimited(encPath),key);
 assert.ok(data.length>500);
 fs.writeFileSync(plainPath,data,{flag:'wx',mode:0o600});
 console.log('G03_CRYPTO_PASS: AUTHENTICATED_DECRYPTION_BEFORE_RESTORE');
}else if(mode==='verify-tamper'){
 const key=readLimited(keyPath);
 const sealed=Buffer.from(readLimited(encPath));sealed[sealed.length-2]^=1;
 assert.throws(()=>decrypt(sealed,key));
 console.log('G03_CRYPTO_PASS: MODIFIED_CIPHERTEXT_DENIED');
}else{
 const wrong=crypto.randomBytes(32);
 assert.throws(()=>decrypt(readLimited(encPath),wrong));
 console.log('G03_CRYPTO_PASS: WRONG_KEY_DENIED');
}
