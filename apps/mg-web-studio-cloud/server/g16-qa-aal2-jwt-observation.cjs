'use strict';
// G16 — QA-only cryptographic JWT AAL2 OBSERVATION, never V98 trusted
// assurance or production authorization. No logging of JWT/claims/PII.
const {createPublicKey,verify}=require('node:crypto');
const QA_REF='tbfhiqkivsoeuudlpkgi';
const ISSUER='https://'+QA_REF+'.supabase.co/auth/v1';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const output=(code,verified=false)=>Object.freeze({
 ok:verified,code,signatureVerified:verified,
 userAndAal2BoundForQaObservation:verified,
 sessionActiveChecked:false,revocationAtomic:false,
 freshIndependentFactorReceiptVerified:false,
 organizationOwnerVerified:false,v98TrustedAssuranceEstablished:false,
 productionAuthorized:false,formalV67Pass:0,decision:'NO_GO'
});
function readJwt(jwt){
 if(typeof jwt!=='string'||jwt.length<50||jwt.length>8192)return null;
 const chunks=jwt.split('.');
 if(chunks.length!==3||chunks.some(x=>!x||x.length>8096||
   !/^[A-Za-z0-9_-]+$/.test(x)))return null;
 try{
  const a=JSON.parse(Buffer.from(chunks[0],'base64url').toString('utf8'));
  const b=JSON.parse(Buffer.from(chunks[1],'base64url').toString('utf8'));
  if(!a||!b||typeof a!=='object'||Array.isArray(a)||
     typeof b!=='object'||Array.isArray(b))return null;
  return {head:a,claims:b,signingInput:chunks[0]+'.'+chunks[1],
   sig:Buffer.from(chunks[2],'base64url')};
 }catch{return null;}
}
function inspectG16SignedAal2Jwt({jwt,expectedSubject,jwks,nowSec}={}){
 const doc=readJwt(jwt);
 const now=nowSec===undefined?Math.floor(Date.now()/1000):nowSec;
 if(!doc||typeof expectedSubject!=='string'||!UUID.test(expectedSubject)||
    !Number.isSafeInteger(now)||now<=0)
  return output('JWT_CLAIMS_REJECTED_QA_ONLY');
 const {head:h,claims:p}=doc;
 const audOk=p.aud==='authenticated'||
    (Array.isArray(p.aud)&&p.aud.includes('authenticated'));
 if(!audOk||p.iss!==ISSUER||p.sub!==expectedSubject||
   p.role!=='authenticated'||p.aal!=='aal2'||!UUID.test(p.session_id||'')||
   !Number.isSafeInteger(p.iat)||p.iat>now+60||p.iat<=0||
   !Number.isSafeInteger(p.exp)||p.exp<=now||p.exp<=p.iat||
   typeof h.alg!=='string'||h.alg==='none')
   return output('JWT_CLAIMS_REJECTED_QA_ONLY');
 // Legacy HS256 cannot be authenticated by public JWKS. NEVER reinterpret a
 // decoded JWT as cryptographically verified when no matching key is present.
 if(!['ES256','RS256'].includes(h.alg)||typeof h.kid!=='string'||
    h.kid.length<1||h.kid.length>200||
    !jwks||!Array.isArray(jwks.keys))
   return output('JWT_PUBLIC_SIGNATURE_UNAVAILABLE_QA_ONLY');
 const candidates=jwks.keys.filter(k=>k&&typeof k==='object'&&!Array.isArray(k)&&
   k.kid===h.kid&&(k.alg===undefined||k.alg===h.alg)&&
   (k.use===undefined||k.use==='sig')&&
   (h.alg==='ES256'?(k.kty==='EC'&&k.crv==='P-256'):
    (k.kty==='RSA')));
 if(candidates.length!==1)
   return output('JWT_PUBLIC_SIGNATURE_UNAVAILABLE_QA_ONLY');
 try{
  const key=createPublicKey({key:candidates[0],format:'jwk'});
  const opts=h.alg==='ES256'?{key,dsaEncoding:'ieee-p1363'}:key;
  if(verify('sha256',Buffer.from(doc.signingInput,'ascii'),opts,doc.sig))
   return output('JWT_AAL2_PUBLIC_SIGNATURE_VERIFIED_QA_ONLY',true);
 }catch{}
 return output('JWT_PUBLIC_SIGNATURE_REJECTED_QA_ONLY');
}
module.exports={inspectG16SignedAal2Jwt,readJwt,QA_REF,ISSUER};
