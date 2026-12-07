'use strict';
// G08. This module does NOTHING on import. Optional --live runs only on the
// owner's local, interactive terminal, never CI, deployment or production.
// REST endpoints are the official Supabase Auth v1 interface. No service_role.
// Auth experiment != V98 trustworthy fresh-MFA / revocation-atomic gate.
const QA_PROJECT_REF='tbfhiqkivsoeuudlpkgi';
const QA_ORIGIN='https://tbfhiqkivsoeuudlpkgi.supabase.co';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JWT_MAX=8192;
const has=Object.prototype.hasOwnProperty;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validJwt=x=>typeof x==='string'&&x.length>=20&&x.length<=JWT_MAX;
const validId=x=>typeof x==='string'&&UUID.test(x);
const outcome=(code,more={})=>Object.freeze({ok:false,code,ownerAuthorized:false,
 productionAuthorized:false,...more});
const pass=(code,more={})=>Object.freeze({ok:true,code,ownerAuthorized:false,
 productionAuthorized:false,...more});
function createG08QaAuthTransport({projectRef,publishableKey,fetchImpl}={}){
 if(projectRef!==QA_PROJECT_REF||
  typeof publishableKey!=='string'||
  !(publishableKey.startsWith('sb_publishable_')||
   /^eyJ[A-Za-z0-9_-]+\./.test(publishableKey))||
  publishableKey.length>4096||typeof fetchImpl!=='function')
  throw new TypeError('G08_REQUIRES_QA_REF_PUBLIC_KEY_AND_FETCH');
 return async function request({method,path,accessToken,body}={}){
  // Method + route are paired. In G09 POST /factors was accidentally
  // excluded while unit mocks still accepted it; do not regress.
  const factorFlow=/^\/factors\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(challenge|verify)$/i;
  const removeFactor=/^\/factors\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const allowed=(method==='DELETE'&&removeFactor.test(path))||
   (method==='POST'&&path==='/token?grant_type=password')||
   (method==='GET'&&path==='/user')||
   (method==='POST'&&path==='/factors')||
   (method==='POST'&&factorFlow.test(path))||
   (method==='POST'&&path==='/logout?scope=local');
  if(!allowed||
   (accessToken!==undefined&&!validJwt(accessToken))||
   (body!==undefined&&!plain(body)))
   throw new Error('INVALID_QA_AUTH_REQUEST');
  const url=new URL('/auth/v1'+path,QA_ORIGIN);
  if(url.origin!==QA_ORIGIN)throw new Error('INVALID_QA_ORIGIN');
  const headers={apikey:publishableKey,accept:'application/json',
   'cache-control':'no-store'};
  if(accessToken)headers.authorization='Bearer '+accessToken;
  if(body)headers['content-type']='application/json';
  // MFA enrollment may include a large SVG QR code alongside the TOTP secret.
  // Never log the response or exceptions (which may contain account details).
  const MAX_JSON_CHARS=2*1024*1024;
  let result;
  try{
   result=await fetchImpl(url.toString(),{
    method,headers,body:body?JSON.stringify(body):undefined,
    redirect:'error',cache:'no-store',credentials:'omit',
    signal:AbortSignal.timeout(12000)
   });
  }catch(error){
   // Classify only trusted exception.name values, never error.message/stack.
   const label=error?.name==='TimeoutError'?'FETCH_TIMEOUT_QA_ONLY':
    error?.name==='AbortError'?'FETCH_ABORTED_QA_ONLY':
    'FETCH_FAILED_QA_ONLY';
   return {status:0,ok:false,data:null,transportCode:label};
  }
  if(!result||!Number.isInteger(result.status)||
     typeof result.text!=='function')
   return {status:0,ok:false,data:null,
    transportCode:'INVALID_AUTH_RESPONSE_QA_ONLY'};
  let raw;
  try{raw=await result.text();}
  catch{return {status:result.status,ok:false,data:null,
   transportCode:'RESPONSE_READ_FAILED_QA_ONLY'};}
  if(typeof raw!=='string'||raw.length>MAX_JSON_CHARS)
   return {status:result.status,ok:false,data:null,
    transportCode:'AUTH_RESPONSE_TOO_LARGE_QA_ONLY'};
  let data=null;
  try{if(raw)data=JSON.parse(raw);}
  catch{return {status:result.status,ok:false,data:null,
   transportCode:'INVALID_JSON_QA_ONLY'};}
  return {status:result.status,ok:result.status>=200&&result.status<300,data};
 };
}
function createG08QaLocalTotpTrial({scope,projectRef,request}={}){
 if(scope!=='G08_LOCAL_QA_ONLY'||projectRef!==QA_PROJECT_REF||typeof request!=='function')
  throw new TypeError('G08_LOCAL_QA_SCOPE_REQUIRED');
 let token=null,subject=null,factor=null,pendingFactor=null,exclusiveVerifiedTotp=false,phase='NEW';
 const call=async args=>{try{return await request(args);}catch{return null;}};
 const signedIn=()=>validJwt(token)&&validId(subject);

 async function signIn(input={}){
  if(!plain(input)||Object.keys(input).sort().join(',')!=='email,password')
   return outcome('INVALID_SIGNIN_INPUT');
  const {email,password}=input;
  if(phase!=='NEW'||typeof email!=='string'||
   !/^[^\s@]{1,100}@[^\s@]{1,250}$/.test(email)||
   typeof password!=='string'||password.length<8||password.length>2048)
   return outcome('INVALID_SIGNIN_INPUT');
  phase='LOGIN_PENDING';
  const login=await call({method:'POST',path:'/token?grant_type=password',
   body:{email,password}});
  // Do not keep the password or email in closure, logs, response or files.
  if(!login?.ok||!plain(login.data)||!validJwt(login.data.access_token)||
   !plain(login.data.user)||!validId(login.data.user.id)){
   phase='DENIED';return outcome('LOGIN_UNVERIFIED');
  }
  token=login.data.access_token;subject=login.data.user.id;
  const checked=await call({method:'GET',path:'/user',accessToken:token});
  if(!checked?.ok||!plain(checked.data)||checked.data.id!==subject){
   phase='DENIED';return outcome('GET_USER_UNVERIFIED');
  }
  phase='SIGNED_IN_AAL_UNCHECKED';
  return pass('USER_OBSERVED_QA_ONLY');
 }
 async function readFactors(){
  if(phase!=='SIGNED_IN_AAL_UNCHECKED'||!signedIn())
   return outcome('SIGNED_IN_REQUIRED');
  // Supabase Auth user.factors is the authoritative source used by the SDK's
  // mfa.listFactors(); /auth/v1/factors supports POST enrollment, not GET.
  const r=await call({method:'GET',path:'/user',accessToken:token});
  if(!r?.ok||!plain(r.data)||r.data.id!==subject)
   return outcome('FACTORS_UNAVAILABLE');
  // SDK listFactors treats missing/null user.factors as [] for new accounts.
  // But malformed non-array values are a hard failure.
  const rows=r.data.factors==null ? [] : r.data.factors;
  if(!Array.isArray(rows))return outcome('FACTORS_UNAVAILABLE');
  const pending=rows.filter(x=>plain(x)&&x.factor_type==='totp'&&x.status==='unverified');
  if(pending.length){
   // Only a single exclusively pending TOTP factor is removable locally.
   // Several or any other factor remain fully blocked.
   if(pending.length===1&&rows.length===1&&validId(pending[0].id)){
    pendingFactor=pending[0].id;phase='PENDING_FACTOR';
   } else phase='BLOCKED';
   return outcome('PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW');
  }
  const verified=rows.filter(x=>plain(x)&&x.status==='verified'&&
   validId(x.id)&&(x.factor_type==='totp'||x.factor_type===undefined));
  if(verified.length>1)return outcome('MULTIPLE_TOTP_FACTORS_REQUIRE_MANUAL_REVIEW');
  if(verified.length===1){
   factor=verified[0].id;phase='FACTOR_SELECTED';
   // Recovery can remove ONLY an exclusive verified TOTP, never a mixed set.
   exclusiveVerifiedTotp=rows.length===1&&verified[0].factor_type==='totp';
   return pass('VERIFIED_TOTP_FACTOR_FOUND');
  }
  phase='NO_VERIFIED_FACTOR';
  return outcome('NO_VERIFIED_TOTP_FACTOR');
 }
 async function resetPendingTotp(){
  // Explicit --reset-pending + typed BORRAR in the OWNER'S QA terminal only.
  // No SQL, no Auth Admin key; DELETE own factor via official Auth API.
  if(phase!=='PENDING_FACTOR'||!signedIn()||!validId(pendingFactor))
   return outcome('PENDING_FACTOR_RESET_NOT_ALLOWED');
  phase='RESET_PENDING';
  const removed=await call({method:'DELETE',path:'/factors/'+pendingFactor,
   accessToken:token});
  if(!removed?.ok){
   phase='BLOCKED';
   return outcome('PENDING_TOTP_REMOVE_NOT_CONFIRMED');
  }
  const user=await call({method:'GET',path:'/user',accessToken:token});
  const rows=user?.data?.factors==null?[]:user?.data?.factors;
  if(!user?.ok||user.data?.id!==subject||!Array.isArray(rows)||
     rows.some(x=>plain(x)&&x.id===pendingFactor)){
   phase='BLOCKED';
   return outcome('PENDING_TOTP_REMOVE_NOT_CONFIRMED');
  }
  pendingFactor=null;phase='PENDING_REMOVED';
  return pass('PENDING_TOTP_FACTOR_REMOVED_QA_ONLY');
 }
 async function enrollTotp(){
  // Called only after a local user explicitly passed --enroll.
  if(phase!=='NO_VERIFIED_FACTOR'||!signedIn())
   return outcome('ENROLL_NOT_ALLOWED');
  const r=await call({method:'POST',path:'/factors',accessToken:token,
   body:{factor_type:'totp',friendly_name:'MG QA G08 owner-only trial'}});
  const status=Number.isInteger(r?.status)&&r.status>=100&&r.status<=599?r.status:0;
  if(!r?.ok){
   // A remote HTTP 4xx is different from a local transport/parsing failure.
   // Either case could leave an MFA factor behind; block repeat in-session.
   phase='ENROLL_RESPONSE_UNUSABLE';
   return outcome('ENROLL_UNCONFIRMED',{
    reason:typeof r?.transportCode==='string'&&
     /^(FETCH_TIMEOUT_QA_ONLY|FETCH_ABORTED_QA_ONLY|FETCH_FAILED_QA_ONLY|INVALID_AUTH_RESPONSE_QA_ONLY|RESPONSE_READ_FAILED_QA_ONLY|AUTH_RESPONSE_TOO_LARGE_QA_ONLY|INVALID_JSON_QA_ONLY)$/.test(r.transportCode)?
      r.transportCode:status>0?'HTTP_REJECTED_QA_ONLY':'NO_RESPONSE_QA_ONLY',
    httpStatus:status
   });
  }
  if(!validId(r.data?.id)){
   phase='ENROLL_RESPONSE_UNUSABLE';
   return outcome('ENROLL_UNCONFIRMED',{reason:'INVALID_FACTOR_ID_QA_ONLY',
    httpStatus:status});
  }
  const totp=plain(r.data?.totp)?r.data.totp:null;
  const validSecret=s=>typeof s==='string'&&s.length>=8&&s.length<=256&&
    /^[A-Z2-7]+=*$/i.test(s);
  let secret=totp?.secret;
  if(!validSecret(secret)&&typeof totp?.uri==='string'&&totp.uri.length<=4096){
   try{
    const u=new URL(totp.uri);
    if(u.protocol==='otpauth:'&&u.host==='totp')
     secret=u.searchParams.get('secret');
   }catch{secret=null;}
  }
  if(!validSecret(secret)){
   phase='ENROLL_RESPONSE_UNUSABLE';
   // Do not repeat enrollment: HTTP 200 can ALREADY have created factor.
   return outcome('ENROLL_UNCONFIRMED',{
    reason:'RESPONSE_SECRET_UNAVAILABLE_QA_ONLY',httpStatus:status,
    factorIdPresent:true,totpFieldsPresent:!!totp,
    secretFieldPresent:typeof totp?.secret==='string',
    uriFieldPresent:typeof totp?.uri==='string'
   });
  }
  factor=r.data.id;phase='FACTOR_SELECTED';
  // One-time secret stays in owner's local terminal; never GitHub or chat.
  return pass('LOCAL_TOTP_ENROLLMENT_PENDING_VERIFY',{
   localEnrollmentSecret:secret
  });
 }
 async function verifyTotp(code){
  if(phase!=='FACTOR_SELECTED'||!signedIn()||!validId(factor)||
   typeof code!=='string'||!/^\d{6}$/.test(code))
   return outcome('INVALID_MFA_INPUT');
  phase='CHALLENGE_PENDING';
  const challenge=await call({method:'POST',
   path:'/factors/'+factor+'/challenge',accessToken:token,body:{}});
  if(!challenge?.ok||!validId(challenge.data?.id)){
   phase='DENIED';return outcome('MFA_CHALLENGE_FAILED');
  }
  const verified=await call({method:'POST',
   path:'/factors/'+factor+'/verify',accessToken:token,
   body:{challenge_id:challenge.data.id,code}});
  if(!verified?.ok||!validJwt(verified.data?.access_token)){
   phase='DENIED';return outcome('MFA_VERIFY_FAILED');
  }
  // A successful server-side challenge/verify is a genuine interactive MFA
  // operation only IF run against real QA, not in the CI mock test.
  const freshToken=verified.data.access_token;
  const checked=await call({method:'GET',path:'/user',accessToken:freshToken});
  if(!checked?.ok||checked.data?.id!==subject){
   phase='DENIED';return outcome('AFTER_MFA_USER_MISMATCH');
  }
  token=freshToken;
  phase='MFA_OBSERVED';
  return pass('AUTH_TOTP_CHALLENGE_VERIFIED_QA_ONLY',{
   realSessionRevocationVerified:false,
   atomicRevocationBeforeCommit:false,
   ownerOrganizationAuthorizationVerified:false,
   v67FormalPass:0
  });
 }
 async function removeExposedVerifiedTotp(){
  // Only after real Auth challenge+verify gave this same user a fresh MFA JWT.
  // The GoTrue DELETE route itself enforces aal2 for verified factors.
  if(phase!=='MFA_OBSERVED'||!signedIn()||!validId(factor)||
     exclusiveVerifiedTotp!==true)
   return outcome('VERIFIED_TOTP_ROTATION_NOT_ALLOWED');
  phase='VERIFIED_DELETE_PRECHECK';
  const user=await call({method:'GET',path:'/user',accessToken:token});
  const rows=user?.data?.factors;
  if(!user?.ok||user.data?.id!==subject||!Array.isArray(rows)||
    rows.length!==1||rows[0]?.id!==factor||
    rows[0]?.factor_type!=='totp'||rows[0]?.status!=='verified'){
   phase='BLOCKED';return outcome('VERIFIED_TOTP_ROTATION_NOT_ALLOWED');
  }
  const previousFactor=factor;
  phase='VERIFIED_DELETE_REQUESTED';
  const removed=await call({
   method:'DELETE',path:'/factors/'+previousFactor,accessToken:token
  });
  if(!removed?.ok){
   phase='BLOCKED';return outcome('VERIFIED_TOTP_REMOVE_UNCONFIRMED');
  }
  const checked=await call({method:'GET',path:'/user',accessToken:token});
  const newFactors=checked?.data?.factors==null?[]:checked?.data?.factors;
  if(!checked?.ok||checked.data?.id!==subject||
    !Array.isArray(newFactors)||newFactors.some(x=>x?.id===previousFactor)){
   phase='BLOCKED';
   // A successful DELETE could revoke the session. Review DB counts,
   // never automatically repeat the request or claim success.
   return outcome('VERIFIED_TOTP_REMOVE_UNCONFIRMED');
  }
  factor=null;exclusiveVerifiedTotp=false;phase='EXPOSED_FACTOR_REMOVED';
  return pass('EXPOSED_VERIFIED_TOTP_REMOVED_QA_ONLY');
 }
 async function signOut(){
  if(!signedIn()){token=null;subject=null;factor=null;pendingFactor=null;exclusiveVerifiedTotp=false;phase='CLOSED';
   return outcome('NO_ACTIVE_QA_SESSION');}
  const old=token;
  const r=await call({method:'POST',path:'/logout?scope=local',accessToken:old,body:{}});
  // Only this QA session, not every device; clear local references even on error.
  token=null;subject=null;factor=null;pendingFactor=null;exclusiveVerifiedTotp=false;phase='CLOSED';
  return r?.ok?pass('LOGOUT_ACCEPTED_REFRESH_TOKENS_REVOKED_ONLY',{
   accessTokenMayRemainValidUntilExpiry:true
  }):outcome('LOGOUT_UNCONFIRMED_REVIEW_QA_SESSION');
 }
 return Object.freeze({
  signIn,readFactors,resetPendingTotp,enrollTotp,verifyTotp,
  removeExposedVerifiedTotp,signOut,
  state:()=>phase,
  readiness:Object.freeze({
   scope:'EXPLICIT_LOCAL_RUN_ONLY',ref:QA_PROJECT_REF,
   realAuthConnectedByDefault:false,
   noAuthUserCreatedByScript:true,
   noProductionWrites:true,
   noUserOrSecretLogging:true,
   realMfaVerifiedUntilInteractiveRun:false,
   formalV67Pass:0,decision:'NO_GO'
  })
 });
}
// G14: show TOTP only in local Windows dialog, NEVER stdout/stderr, process
// arguments, clipboard, GitHub log or a file. Secret passes via child stdin.
function showTotpSecretPrivately(secret,{platform=process.platform,spawnImpl}={}){
 if(platform!=='win32'||typeof secret!=='string'||
    secret.length<8||secret.length>256||!/^[A-Z2-7]+=*$/i.test(secret))
  return outcome('PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');
 const script="Add-Type -AssemblyName System.Windows.Forms\n$secret=[Console]::In.ReadLine()\nif ($null -eq $secret -or $secret -notmatch '^[A-Z2-7]+=*
 const stdin=process.stdin,stdout=process.stdout;
 if(!stdin.isTTY||typeof stdin.setRawMode!=='function')
  throw new Error('INTERACTIVE_TTY_REQUIRED');
 stdout.write(prompt);
 return new Promise((resolve,reject)=>{
  let value='',finished=false;
  const cleanup=()=>{
   if(finished)return;finished=true;
   stdin.removeListener('data',onData);stdin.setRawMode(false);
   stdout.write('\n');
  };
  const onData=chunk=>{
   for(const c of String(chunk)){
    if(c==='\r'||c==='\n'){cleanup();resolve(value);return;}
    if(c==='\u0003'){cleanup();reject(new Error('USER_ABORTED'));return;}
    if(c==='\u007f'||c==='\b'){
     if(value.length){value=value.slice(0,-1);
      if(!hidden)stdout.write('\b \b');}
     continue;
    }
    if(c.charCodeAt(0)<32||c.charCodeAt(0)>126)continue;
    if(value.length>=max){cleanup();reject(new Error('INPUT_TOO_LONG'));return;}
    value+=c;if(!hidden)stdout.write(c);
   }
  };
  stdin.setEncoding('utf8');stdin.setRawMode(true);stdin.resume();
  stdin.on('data',onData);
 });
}
async function main(){
 const argv=process.argv.slice(2);
 if(argv.length===0||argv.includes('--help')){
  process.stdout.write(
   'G13 QA: node g08-qa-totp-local-trial.cjs --live [--enroll | --reset-pending | --rotate-exposed]\n'+
   'Solo en terminal local. Debe existir un usuario Auth QA.\n'+
   'Se requiere MG_QA_PUBLISHABLE_KEY en el entorno local.\n'+
   'No use service_role ni comparta claves, contraseñas o TOTP.\n');
  return;
 }
 if(argv.some(x=>!['--live','--enroll','--reset-pending','--rotate-exposed'].includes(x))||
    !argv.includes('--live')||
    ['--enroll','--reset-pending','--rotate-exposed'].filter(x=>argv.includes(x)).length>1||
    process.env.GITHUB_ACTIONS==='true')
  throw new Error('LOCAL_MANUAL_MODE_ONLY');
 if(!process.stdin.isTTY)throw new Error('INTERACTIVE_TTY_REQUIRED');
 const request=createG08QaAuthTransport({
  projectRef:QA_PROJECT_REF,
  publishableKey:process.env.MG_QA_PUBLISHABLE_KEY,
  fetchImpl:globalThis.fetch
 });
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA_PROJECT_REF,request
 });
 let password;
 try{
  const email=await readTerminal('Correo de cuenta temporal QA (oculto): ',{hidden:true});
  password=await readTerminal('Contraseña QA (oculta): ',{hidden:true});
  const login=await trial.signIn({email,password});
  password=undefined;
  process.stdout.write(login.code+'\n');
  if(!login.ok)return;
  const factors=await trial.readFactors();
  process.stdout.write(factors.code+'\n');
  if(argv.includes('--rotate-exposed')){
   if(factors.code!=='VERIFIED_TOTP_FACTOR_FOUND')return;
   const code=await readTerminal('Código actual TOTP QA (oculto): ',
    {hidden:true,max:6});
   const verified=await trial.verifyTotp(code);
   process.stdout.write(verified.code+'\n');
   if(!verified.ok)return;
   const approval=await readTerminal(
    'RETIRAR solo el TOTP verificado expuesto en AUTH QA; escribir ROTAR: ',
    {max:5});
   if(approval!=='ROTAR'){
    process.stdout.write('VERIFIED_TOTP_ROTATION_CANCELLED_QA_ONLY\n');return;
   }
   const result=await trial.removeExposedVerifiedTotp();
   process.stdout.write(result.code+'\n');
   return;
  }
  if(argv.includes('--reset-pending')){
   if(factors.code!=='PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW')return;
   const approval=await readTerminal(
    'Eliminar SOLO el factor TOTP pendiente de esta cuenta QA. Escriba BORRAR: ',
    {max:6});
   if(approval!=='BORRAR'){
    process.stdout.write('PENDING_FACTOR_REMOVE_CANCELLED_QA_ONLY\n');return;
   }
   const reset=await trial.resetPendingTotp();
   process.stdout.write(reset.code+'\n');
   return;
  }
  if(factors.code==='NO_VERIFIED_TOTP_FACTOR'&&argv.includes('--enroll')){
   const created=await trial.enrollTotp();
   process.stdout.write(created.code+'\n');
   if(!created.ok){
    // Fixed controlled diagnostics only, NEVER raw HTTP payload or secrets.
    if(created.reason)process.stdout.write('MOTIVO_QA: '+created.reason+'\n');
    if(created.httpStatus)process.stdout.write('HTTP_QA: '+created.httpStatus+'\n');
    if(created.factorIdPresent===true)process.stdout.write('FACTOR_ID_PRESENTE_QA: SI\n');
    if(created.totpFieldsPresent===true)process.stdout.write('TOTP_FIELDS_PRESENTE_QA: SI\n');
    return;
   }
   process.stdout.write(
    'MFA_QA: se abrira una ventana privada de Windows con la clave.\n'+
    'Introduzca la clave alli en su autenticador. NO envie capturas.\n');
   const shown=showTotpSecretPrivately(created.localEnrollmentSecret);
   process.stdout.write(shown.code+'\n');
   if(!shown.ok)return;
  }else if(!factors.ok)return;
  const code=await readTerminal('Código de 6 dígitos TOTP (oculto): ',
    {hidden:true,max:6});
  const verified=await trial.verifyTotp(code);
  process.stdout.write(verified.code+'\n');
  if(verified.ok)process.stdout.write(
   'Prueba Auth + TOTP observada solo en QA; NO acredita V98, V67, ni producción.\n');
 }finally{
  password=undefined;
  const status=await trial.signOut();
  process.stdout.write(status.code+'\n');
 }
}
if(require.main===module){
 main().catch(()=>{process.stderr.write('G08_FAILED_CLOSED_NO_SECRETS_PRINTED\n');
  process.exitCode=2;});
}
module.exports={createG08QaAuthTransport,createG08QaLocalTotpTrial,
 showTotpSecretPrivately,QA_PROJECT_REF};
) { exit 7 }\n$message=\"Ingrese manualmente esta clave en su autenticador para MG AUTH QA:`n`n\"+$secret+\"`n`nNO comparta la clave, codigos ni capturas de esta ventana.\"\n[void][System.Windows.Forms.MessageBox]::Show($message,\"MG AUTH QA - Clave privada\",[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Information)\n$secret=$null\nexit 0";
 const invoke=spawnImpl||require('node:child_process').spawnSync;
 let result;
 try{
  result=invoke('powershell.exe',
   ['-NoProfile','-NonInteractive','-STA','-Command',script],
   {input:secret+'\n',encoding:'utf8',stdio:['pipe','ignore','ignore'],
    timeout:300000,windowsHide:false});
 }catch{return outcome('PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');}
 if(!result||result.error||result.status!==0)
  return outcome('PRIVATE_TOTP_DIALOG_UNAVAILABLE_QA_ONLY');
 return pass('PRIVATE_TOTP_DIALOG_SHOWN_QA_ONLY');
}
async function readTerminal(prompt,{hidden=false,max=2048}={}){
 const stdin=process.stdin,stdout=process.stdout;
 if(!stdin.isTTY||typeof stdin.setRawMode!=='function')
  throw new Error('INTERACTIVE_TTY_REQUIRED');
 stdout.write(prompt);
 return new Promise((resolve,reject)=>{
  let value='',finished=false;
  const cleanup=()=>{
   if(finished)return;finished=true;
   stdin.removeListener('data',onData);stdin.setRawMode(false);
   stdout.write('\n');
  };
  const onData=chunk=>{
   for(const c of String(chunk)){
    if(c==='\r'||c==='\n'){cleanup();resolve(value);return;}
    if(c==='\u0003'){cleanup();reject(new Error('USER_ABORTED'));return;}
    if(c==='\u007f'||c==='\b'){
     if(value.length){value=value.slice(0,-1);
      if(!hidden)stdout.write('\b \b');}
     continue;
    }
    if(c.charCodeAt(0)<32||c.charCodeAt(0)>126)continue;
    if(value.length>=max){cleanup();reject(new Error('INPUT_TOO_LONG'));return;}
    value+=c;if(!hidden)stdout.write(c);
   }
  };
  stdin.setEncoding('utf8');stdin.setRawMode(true);stdin.resume();
  stdin.on('data',onData);
 });
}
async function main(){
 const argv=process.argv.slice(2);
 if(argv.length===0||argv.includes('--help')){
  process.stdout.write(
   'G13 QA: node g08-qa-totp-local-trial.cjs --live [--enroll | --reset-pending | --rotate-exposed]\n'+
   'Solo en terminal local. Debe existir un usuario Auth QA.\n'+
   'Se requiere MG_QA_PUBLISHABLE_KEY en el entorno local.\n'+
   'No use service_role ni comparta claves, contraseñas o TOTP.\n');
  return;
 }
 if(argv.some(x=>!['--live','--enroll','--reset-pending','--rotate-exposed'].includes(x))||
    !argv.includes('--live')||
    ['--enroll','--reset-pending','--rotate-exposed'].filter(x=>argv.includes(x)).length>1||
    process.env.GITHUB_ACTIONS==='true')
  throw new Error('LOCAL_MANUAL_MODE_ONLY');
 if(!process.stdin.isTTY)throw new Error('INTERACTIVE_TTY_REQUIRED');
 const request=createG08QaAuthTransport({
  projectRef:QA_PROJECT_REF,
  publishableKey:process.env.MG_QA_PUBLISHABLE_KEY,
  fetchImpl:globalThis.fetch
 });
 const trial=createG08QaLocalTotpTrial({
  scope:'G08_LOCAL_QA_ONLY',projectRef:QA_PROJECT_REF,request
 });
 let password;
 try{
  const email=await readTerminal('Correo de cuenta temporal QA (oculto): ',{hidden:true});
  password=await readTerminal('Contraseña QA (oculta): ',{hidden:true});
  const login=await trial.signIn({email,password});
  password=undefined;
  process.stdout.write(login.code+'\n');
  if(!login.ok)return;
  const factors=await trial.readFactors();
  process.stdout.write(factors.code+'\n');
  if(argv.includes('--rotate-exposed')){
   if(factors.code!=='VERIFIED_TOTP_FACTOR_FOUND')return;
   const code=await readTerminal('Código actual TOTP QA (oculto): ',
    {hidden:true,max:6});
   const verified=await trial.verifyTotp(code);
   process.stdout.write(verified.code+'\n');
   if(!verified.ok)return;
   const approval=await readTerminal(
    'RETIRAR solo el TOTP verificado expuesto en AUTH QA; escribir ROTAR: ',
    {max:5});
   if(approval!=='ROTAR'){
    process.stdout.write('VERIFIED_TOTP_ROTATION_CANCELLED_QA_ONLY\n');return;
   }
   const result=await trial.removeExposedVerifiedTotp();
   process.stdout.write(result.code+'\n');
   return;
  }
  if(argv.includes('--reset-pending')){
   if(factors.code!=='PENDING_TOTP_FACTOR_REQUIRES_MANUAL_REVIEW')return;
   const approval=await readTerminal(
    'Eliminar SOLO el factor TOTP pendiente de esta cuenta QA. Escriba BORRAR: ',
    {max:6});
   if(approval!=='BORRAR'){
    process.stdout.write('PENDING_FACTOR_REMOVE_CANCELLED_QA_ONLY\n');return;
   }
   const reset=await trial.resetPendingTotp();
   process.stdout.write(reset.code+'\n');
   return;
  }
  if(factors.code==='NO_VERIFIED_TOTP_FACTOR'&&argv.includes('--enroll')){
   const created=await trial.enrollTotp();
   process.stdout.write(created.code+'\n');
   if(!created.ok){
    // Fixed controlled diagnostics only, NEVER raw HTTP payload or secrets.
    if(created.reason)process.stdout.write('MOTIVO_QA: '+created.reason+'\n');
    if(created.httpStatus)process.stdout.write('HTTP_QA: '+created.httpStatus+'\n');
    if(created.factorIdPresent===true)process.stdout.write('FACTOR_ID_PRESENTE_QA: SI\n');
    if(created.totpFieldsPresent===true)process.stdout.write('TOTP_FIELDS_PRESENTE_QA: SI\n');
    return;
   }
   process.stdout.write(
    'ATENCION: secreto TOTP temporal, solo visible en esta terminal.\n'+
    'Registre el secreto en su app autenticadora; NO comparta pantallazos.\n'+
    created.localEnrollmentSecret+'\n');
  }else if(!factors.ok)return;
  const code=await readTerminal('Código de 6 dígitos TOTP (oculto): ',
    {hidden:true,max:6});
  const verified=await trial.verifyTotp(code);
  process.stdout.write(verified.code+'\n');
  if(verified.ok)process.stdout.write(
   'Prueba Auth + TOTP observada solo en QA; NO acredita V98, V67, ni producción.\n');
 }finally{
  password=undefined;
  const status=await trial.signOut();
  process.stdout.write(status.code+'\n');
 }
}
if(require.main===module){
 main().catch(()=>{process.stderr.write('G08_FAILED_CLOSED_NO_SECRETS_PRINTED\n');
  process.exitCode=2;});
}
module.exports={createG08QaAuthTransport,createG08QaLocalTotpTrial,QA_PROJECT_REF};
