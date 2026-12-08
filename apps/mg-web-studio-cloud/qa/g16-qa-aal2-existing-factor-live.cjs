'use strict';
// G16 QA ONLY — use existing verified TOTP; NO enroll, unenroll, owner grant,
// production modification, Auth admin, service_role or persisted credentials.
const {createG08QaAuthTransport}=require('./g08-qa-totp-local-trial.cjs');
const {inspectG16SignedAal2Jwt,readJwt,QA_REF}=require('../server/g16-qa-aal2-jwt-observation.cjs');
const ORIGIN='https://'+QA_REF+'.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validJwt=x=>typeof x==='string'&&x.length>=50&&x.length<=8192;
const validId=x=>typeof x==='string'&&UUID.test(x);
function createG16QaExistingFactorProbe({scope,projectRef,request,readTotp,getJwks,nowSec,onCode}={}){
 if(scope!=='G16_QA_EXISTING_TOTP_OBSERVATION_ONLY'||projectRef!==QA_REF||
    typeof request!=='function'||typeof readTotp!=='function'||
    typeof getJwks!=='function'||typeof nowSec!=='function'||
    typeof onCode!=='function')
  throw TypeError('G16_QA_SCOPE_DEPENDENCIES_REQUIRED');
 let running=false;
 async function run({email,password,probeAfterLogout=false}={}){
  if(running||typeof probeAfterLogout!=='boolean'||typeof email!=='string'||email.length>350||
     !/^[^\s@]{1,100}@[^\s@]{1,250}$/.test(email)||
     typeof password!=='string'||password.length<8||password.length>2048)
   return Object.freeze({code:'INVALID_LOCAL_QA_INPUT',ok:false,productionAuthorized:false});
  running=true;
  let token=null,subject=null,verified=false,classification=null;
  const emit=code=>{onCode(code);return code};
  const safeRequest=async input=>{try{return await request(input)}catch{return null}};
  try{
   const signed=await safeRequest({method:'POST',path:'/token?grant_type=password',
    body:{email,password}});
   if(!signed?.ok)return emit('LOGIN_HTTP_UNVERIFIED_QA_ONLY');
   if(!validJwt(signed.data?.access_token))
    return emit('LOGIN_TOKEN_UNAVAILABLE_QA_ONLY');
   if(!validId(signed.data?.user?.id))
    return emit('LOGIN_USER_ID_UNAVAILABLE_QA_ONLY');
   token=signed.data.access_token;subject=signed.data.user.id;
   const user=await safeRequest({method:'GET',path:'/user',accessToken:token});
   if(!user?.ok||user.data?.id!==subject)return emit('GET_USER_UNVERIFIED_QA_ONLY');
   emit('USER_OBSERVED_QA_ONLY');
   const data=await safeRequest({method:'GET',path:'/user',accessToken:token});
   if(!data?.ok||data.data?.id!==subject||
      !Array.isArray(data.data?.factors))
    return emit('FACTORS_UNAVAILABLE_QA_ONLY');
   const rows=data.data.factors;
   if(rows.length!==1||!validId(rows[0]?.id)||
      rows[0].factor_type!=='totp'||rows[0].status!=='verified')
    return emit('EXACTLY_ONE_VERIFIED_TOTP_REQUIRED_QA_ONLY');
   const factorId=rows[0].id;
   emit('VERIFIED_TOTP_FACTOR_FOUND_QA_ONLY');
   const otp=await readTotp();
   if(typeof otp!=='string'||!/^\d{6}$/.test(otp))
    return emit('INVALID_TOTP_INPUT_QA_ONLY');
   const challenge=await safeRequest({method:'POST',
    path:'/factors/'+factorId+'/challenge',accessToken:token,body:{}});
   if(!challenge?.ok||!validId(challenge.data?.id))
    return emit('MFA_CHALLENGE_FAILED_QA_ONLY');
   const proof=await safeRequest({method:'POST',
    path:'/factors/'+factorId+'/verify',accessToken:token,
    body:{challenge_id:challenge.data.id,code:otp}});
   if(!proof?.ok||!validJwt(proof.data?.access_token))
    return emit('MFA_VERIFY_FAILED_QA_ONLY');
   token=proof.data.access_token;
   const checked=await safeRequest({method:'GET',path:'/user',accessToken:token});
   if(!checked?.ok||checked.data?.id!==subject)
    return emit('AFTER_MFA_USER_MISMATCH_QA_ONLY');
   verified=true;emit('AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY');
   const parsed=readJwt(token);
   // Only asymmetric signing keys can be checked with public JWKs.
   // Legacy HS256 remains NOT VERIFIED, never synthesize a trusted V98 proof.
   let jwks=null;
   if(['ES256','RS256'].includes(parsed?.head?.alg)){
    try{jwks=await getJwks()}catch{jwks=null;}
   }
   classification=inspectG16SignedAal2Jwt({
    jwt:token,expectedSubject:subject,jwks,nowSec:nowSec()
   });
   emit(classification.code);
   return Object.freeze({
    code:classification.code,ok:classification.ok,
    authTotpObserved:verified,
    jwtSignatureVerified:classification.signatureVerified,
    productionAuthorized:false,v98TrustedAssuranceEstablished:false,
    ownerVerified:false,atomicRevocationVerified:false
   });
  }catch{
   return emit('G16_FAILED_CLOSED_QA_ONLY');
  }finally{
   // Keep no access token or OTP in logs. Refresh-token logout does NOT
   // establish immediate access-token revocation before business COMMIT.
   if(token){
    const logout=await safeRequest({method:'POST',
     path:'/logout?scope=local',accessToken:token,body:{}});
    emit(logout?.ok?'LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY':
     'LOGOUT_UNCONFIRMED_REVIEW_QA_SESSION');
    // G17 optional: single read-only Auth observation AFTER logout.
    // This does NOT test revocation atomicity at business COMMIT.
    // No token or user details are ever returned or printed.
    if(probeAfterLogout&&verified&&classification?.ok===true&&
       logout?.ok===true){
     const observed=await safeRequest({method:'GET',path:'/user',accessToken:token});
     if(observed?.ok===true&&observed.data?.id===subject)
      emit('POST_LOGOUT_JWT_STILL_ACCEPTED_BY_AUTH_QA_ONLY');
     else if(observed?.ok===false&&[401,403].includes(observed.status))
      emit('POST_LOGOUT_JWT_REJECTED_BY_AUTH_QA_ONLY');
     else emit('POST_LOGOUT_JWT_INCONCLUSIVE_QA_ONLY');
    }else if(probeAfterLogout){
     emit('POST_LOGOUT_JWT_NOT_TESTED_QA_ONLY');
    }
   }else{
    emit('NO_ACTIVE_QA_SESSION');
    if(probeAfterLogout)emit('POST_LOGOUT_JWT_NOT_TESTED_QA_ONLY');
   }
   token=null;subject=null;running=false;
  }
 }
 return Object.freeze({run,readiness:Object.freeze({
  scope:'EXISTING_FACTOR_INTERACTIVE_QA_ONLY',
  realOwnerRoleVerified:false,authoritativeSessionRead:false,
  atomicRevocationVerified:false,realV98Pass:false,
  productionAuthorized:false,decision:'NO_GO'
 })});
}
async function readTerminal(label,{max=2048,hidden=true}={}){
 const stdin=process.stdin,stdout=process.stdout;
 if(!stdin.isTTY||typeof stdin.setRawMode!=='function')
  throw Error('INTERACTIVE_TTY_REQUIRED');
 stdout.write(label);
 return new Promise((resolve,reject)=>{
  let s='',done=false;
  const clean=()=>{if(done)return;done=true;stdin.removeListener('data',onData);
   stdin.setRawMode(false);stdout.write('\n');};
  const onData=bytes=>{
   for(const ch of String(bytes)){
    if(ch==='\r'||ch==='\n'){clean();resolve(s);return;}
    if(ch==='\u0003'){clean();reject(Error('USER_ABORTED'));return;}
    if(ch==='\u007f'||ch==='\b'){
     if(s.length){s=s.slice(0,-1);if(!hidden)stdout.write('\b \b');}
     continue;
    }
    if(ch.charCodeAt(0)<32||ch.charCodeAt(0)>126)continue;
    if(s.length>=max){clean();reject(Error('INPUT_TOO_LONG'));return;}
    s+=ch;if(!hidden)stdout.write(ch);
   }
  };
  stdin.setEncoding('utf8');stdin.setRawMode(true);
  stdin.resume();stdin.on('data',onData);
 });
}
async function getPinnedJwks(fetchImpl){
 const url=ORIGIN+'/auth/v1/.well-known/jwks.json';
 try{
  const r=await fetchImpl(url,{method:'GET',
   headers:{accept:'application/json','cache-control':'no-store'},
   credentials:'omit',redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(12000)});
  if(r?.status!==200||typeof r.text!=='function')return null;
  const body=await r.text();
  if(typeof body!=='string'||body.length>65536)return null;
  const value=JSON.parse(body);
  return Array.isArray(value?.keys)&&value.keys.length<=20?value:null;
 }catch{return null;}
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length!==2||args[0]!=='--live'||
    !['--observe','--observe-logout'].includes(args[1])||
    process.env.GITHUB_ACTIONS==='true'||!process.stdin.isTTY)
  throw Error('G16_INTERACTIVE_QA_ONLY');
 const request=createG08QaAuthTransport({
  projectRef:QA_REF,publishableKey:process.env.MG_QA_PUBLISHABLE_KEY,
  fetchImpl:globalThis.fetch
 });
 let password;
 try{
  const email=await readTerminal('Correo de cuenta temporal QA (oculto): ');
  password=await readTerminal('Contraseña QA (oculta): ');
  const probe=createG16QaExistingFactorProbe({
   scope:'G16_QA_EXISTING_TOTP_OBSERVATION_ONLY',projectRef:QA_REF,
   request,
   readTotp:()=>readTerminal('Código TOTP actual (oculto): ',{max:6}),
   getJwks:()=>getPinnedJwks(globalThis.fetch),
   nowSec:()=>Math.floor(Date.now()/1000),
   onCode:c=>process.stdout.write(c+'\n')
  });
  await probe.run({email,password,probeAfterLogout:args[1]==='--observe-logout'});
 }finally{password=undefined;}
}
if(require.main===module)
 main().catch(()=>{process.stderr.write('G16_FAILED_CLOSED_NO_SECRETS_PRINTED\n');
  process.exitCode=2;});
module.exports={createG16QaExistingFactorProbe,getPinnedJwks,QA_REF};
