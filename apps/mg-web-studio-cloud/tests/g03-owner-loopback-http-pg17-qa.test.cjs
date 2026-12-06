'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {before,after}=require('node:test');
const {Pool}=require('pg'),{createServer,request:rawHttpRequest}=require('node:http');
const {readFileSync}=require('node:fs'),{resolve}=require('node:path');
const {randomBytes}=require('node:crypto');
const {createTrustedAssuranceAdapterV98}=require('../server/v98-trusted-assurance-adapter.cjs');
const {createG03OwnerPanelQa}=require('../qa/g03-owner-panel-private-mfa-adapter.cjs');
const {createG03OwnerLoopbackHandler}=require('../qa/g03-owner-loopback-handler.cjs');
const REQUIRED={
 CI:'true',GITHUB_ACTIONS:'true',RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'glovermarkou05-commits/glovermarkou05-commits.github.io',
 GITHUB_REF:'refs/heads/qa/mg-g03-owner-loopback-http-20261206',
 G03_LOOPBACK_SCOPE:'PG17_LOCAL_HTTP_MOCK_MFA_ONLY',
 G03_PG_DB:'qa_ledger',G03_PG_OWNER_PASSWORD:'g03-panel-fake-only-password'
};
if(Object.entries(REQUIRED).some(([k,v])=>process.env[k]!==v)||
 !/^\d{2,5}$/.test(process.env.G03_PG_PORT||'')||
 ['DATABASE_URL','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','PGHOST','PGUSER',
  'MG_AUTH_QA_URL','SUPABASE_DB_URL'].some(k=>process.env[k]))
 throw new Error('G03_HTTP_QA_ENV_DENIED');
const OWNER='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TOKEN='G03_TEST_FAKE_TOKEN_NO_JWT_SIGNED';
const NOW=2000000000;
let pool,server,base,cookie='',csrf='',mockMode='valid';
const secrets=Array.from({length:3},()=>randomBytes(38).toString('base64url'));
const assetDir=resolve(__dirname,'../qa/g03-connected-owner-panel');
function mockTrustedAssurance(){
 return createTrustedAssuranceAdapterV98({
  nowSec:()=>NOW,
  verifyBoundJwt:async ({accessToken})=>accessToken!==TOKEN||mockMode==='invalid'?
   null:{aal:mockMode==='aal1'?'aal1':'aal2',audienceVerified:true,
    exp:NOW+120,iat:NOW-20,issuerVerified:true,sessionId:SESSION,subject:OWNER,verified:true},
  readPrimarySession:async()=>mockMode==='revoked'?null:{
   active:true,checkedAtSec:NOW,expiresAtSec:NOW+120,primaryRead:true,
   revocationChecked:true,sessionId:SESSION,subject:OWNER},
  readAuthoritativeFactor:async()=>mockMode==='no-factor'?null:{
   aal:'aal2',checkedAtSec:NOW,factorConfirmedAtSec:NOW-60,
   factorType:'totp',factorVerified:true,sessionId:SESSION,
   source:'AUTH_SERVER_VERIFIED_MFA',subject:OWNER}
 });
}
async function request(route,{method='GET',headers={},body,cookieValue=cookie,origin=true}={}){
 const h={...headers};
 if(cookieValue)h.Cookie=cookieValue;
 if(method==='POST'&&origin)h.Origin=base;
 const response=await fetch(base+route,{method,headers:h,body,redirect:'manual'});
 const value=await response.text();
 let json=null;try{json=JSON.parse(value)}catch{}
 return {status:response.status,json,text:value,headers:response.headers};
}
const change=(windowIndex,signal,version,action,resolutionCode=null,headers={})=>
 request('/qa/actions',{method:'POST',headers:{'Content-Type':'application/json',
  'X-G03-CSRF':csrf,...headers},
  body:JSON.stringify({windowIndex,signal,version,action,resolutionCode})});
async function state(windowIndex){
 const r=await pool.query('SELECT status,version FROM mg_g03_qa.owner_workflow WHERE window_index=$1',
 [windowIndex]);return r.rows[0];
}
before(async()=>{
 pool=new Pool({host:'127.0.0.1',port:Number(process.env.G03_PG_PORT),
  user:'mg_g03_qa_panel_owner',password:process.env.G03_PG_OWNER_PASSWORD,
  database:'qa_ledger',connectionTimeoutMillis:5000,statement_timeout:6000,max:12});
 const check=await pool.query('SELECT current_user,current_database() AS db');
 assert.deepEqual(check.rows[0],{current_user:'mg_g03_qa_panel_owner',db:'qa_ledger'});
 const panel=createG03OwnerPanelQa({
  pool,assurance:mockTrustedAssurance(),ownerSubject:OWNER,
  getServerAccessToken:()=>TOKEN,nowSec:()=>NOW});
 const handler=createG03OwnerLoopbackHandler({
  panel,sessionSecret:secrets[0],csrfSecret:secrets[1],bootstrapSecret:secrets[2],
  assets:{
   html:readFileSync(resolve(assetDir,'index.html'),'utf8'),
   js:readFileSync(resolve(assetDir,'panel.js'),'utf8'),
   css:readFileSync(resolve(assetDir,'panel.css'),'utf8')
  }
 });
 server=createServer((req,res)=>handler(req,res));
 await new Promise((yes,no)=>server.once('error',no).listen(0,'127.0.0.1',yes));
 assert.equal(server.address().address,'127.0.0.1');
 base='http://127.0.0.1:'+server.address().port;
});
after(async()=>{
 if(server)await new Promise(r=>server.close(r));
 if(pool)await pool.end();
});
test('01 loopback dashboard HTML is DEMO QA and secure HTTP response headers',async()=>{
 const r=await request('/');
 assert.equal(r.status,200);
 assert.match(r.text,/DEMO QA/);
 assert.match(r.text,/NO ES AUTENTICACI.N REAL/);
 assert.match(r.headers.get('content-security-policy'),/connect-src 'self'/);
 assert.equal(r.headers.get('x-frame-options'),'DENY');
 assert.equal(r.headers.get('access-control-allow-origin'),null);
});
test('02 static JS and CSS are delivered without secrets or external resources',async()=>{
 for(const [url,regex] of [['/panel.js',/G03_QA_CONNECTED_UI_ONLY/],
  ['/panel.css',/grid-template-columns/]]){
  const r=await request(url);assert.equal(r.status,200);assert.match(r.text,regex);
  for(const secret of secrets)assert.equal(r.text.includes(secret),false);
 }
 assert.equal((await request('/model.js')).status,401); // no QA session, no legacy demo model
});
test('03 list and CSRF calls require a synthetic session',async()=>{
 assert.equal((await request('/qa/csrf')).status,401);
 assert.equal((await request('/qa/incidents?signal=TODOS&status=TODOS')).status,401);
 assert.equal((await request('/qa/actions',{method:'POST',headers:{'Content-Type':'application/json'},
  body:'{}'})).status,401);
});
test('04 bootstrap requires an out-of-band test secret; cookie is HttpOnly and Strict',async()=>{
 const no=await request('/qa/demo-bootstrap',{method:'POST',cookieValue:'',
  headers:{'X-G03-QA-Bootstrap':'forged'}});
 assert.equal(no.status,401);
 const good=await request('/qa/demo-bootstrap',{method:'POST',cookieValue:'',
  headers:{'X-G03-QA-Bootstrap':secrets[2]}});
 assert.equal(good.status,200);
 assert.equal(good.json.realSupabaseAuth,false);
 const set=good.headers.get('set-cookie');
 assert.match(set,/HttpOnly/);
 assert.match(set,/SameSite=Strict/);
 cookie=set.split(';',1)[0];
 assert.ok(cookie.startsWith('g03_qa_session='));
});
test('05 authenticated mock session fetches CSRF token without exposing it in HTML',async()=>{
 const x=await request('/qa/csrf');
 assert.equal(x.status,200);
 assert.equal(x.json.mode,'SYNTHETIC_SESSION_ONLY');
 csrf=x.json.csrfToken;assert.equal(csrf,secrets[1]);
 const html=await request('/');
 assert.equal(html.text.includes(csrf),false);
});
test('06 HTTP list reads exactly four fictional incidents from actual PG17',async()=>{
 const r=await request('/qa/incidents?signal=TODOS&status=TODOS');
 assert.equal(r.status,200);assert.equal(r.json.incidents.length,4);
 assert.equal(r.json.productionAuthorized,false);
 assert.equal(r.json.realAlertSent,false);
 assert.ok(r.json.incidents.every(x=>x.channels.length===2));
 assert.ok(!r.text.includes(OWNER));
 assert.ok(!r.text.includes(TOKEN));
});
test('07 filtered HTTP calls return only server-filtered A2 rows',async()=>{
 const r=await request('/qa/incidents?signal=A2&status=PENDIENTE_QA');
 assert.equal(r.status,200);
 assert.equal(r.json.incidents.length,2);
 assert.ok(r.json.incidents.every(x=>x.signal==='A2'));
 const bad=await request('/qa/incidents?signal=A3&status=TODOS');
 assert.equal(bad.status,400);
});
test('08 invalid host, other origin and cross-site requests blocked',async()=>{
 const rawBadHost=await new Promise((resolve,reject)=>{
  const u=new URL(base);
  const req=rawHttpRequest({hostname:'127.0.0.1',port:Number(u.port),path:'/qa/csrf',
   method:'GET',headers:{Host:'evil.example',Cookie:cookie}},response=>{
    response.resume();response.on('end',()=>resolve(response.statusCode));
  });
  req.once('error',reject);req.end();
 });
 assert.equal(rawBadHost,403);
 assert.equal((await request('/qa/csrf',{headers:{Origin:'https://evil.invalid'}})).status,403);
 assert.equal((await request('/qa/csrf',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
});
test('09 POST requires matching csrf header and strict JSON type',async()=>{
 assert.equal((await change(5201,'A1',1,'REVISAR',null,{'X-G03-CSRF':'bad'})).status,403);
 assert.equal((await request('/qa/actions',{method:'POST',headers:{'X-G03-CSRF':csrf,
  'Content-Type':'text/plain'},body:'{}'})).status,415);
 assert.deepEqual(await state(5201),{status:'PENDIENTE_QA',version:1});
});
test('10 valid QA user changes incident, resolves, reopens and persists audit',async()=>{
 for(const [version,action,reason,status] of [
  [1,'REVISAR',null,'EN_REVISION_QA'],[2,'RESOLVER','MITIGATED','RESUELTO_QA'],
  [3,'REABRIR',null,'PENDIENTE_QA']]){
  const r=await change(5201,'A1',version,action,reason);
  assert.equal(r.status,200,r.text);assert.equal(r.json.code,'OWNER_QA_CHANGE_COMMITTED');
  assert.equal((await state(5201)).status,status);
 }
 const audit=await pool.query('SELECT count(*)::int AS n FROM mg_g03_qa.owner_audit WHERE window_index=5201');
 assert.equal(audit.rows[0].n,3);
});
test('11 duplicated state version returns HTTP 409, no duplicate audit',async()=>{
 const stale=await change(5201,'A1',1,'REVISAR');
 assert.equal(stale.status,409);
 assert.equal(stale.json.code,'VERSION_OR_TRANSITION_CONFLICT');
 assert.equal((await state(5201)).version,4);
});
test('12 6 simultaneous posts: exactly one state change (no lost update)',async()=>{
 const rs=await Promise.all(Array.from({length:6},()=>change(5202,'A1',1,'REVISAR')));
 assert.equal(rs.filter(x=>x.status===200).length,1);
 assert.equal(rs.filter(x=>x.status===409).length,5);
 assert.equal((await state(5202)).version,2);
});
test('13 revocation of mocked provider blocks both GET and POST with no DB write',async()=>{
 mockMode='revoked';
 try{
  assert.equal((await request('/qa/incidents?signal=TODOS&status=TODOS')).status,403);
  assert.equal((await change(5203,'A2',1,'REVISAR')).status,403);
  assert.equal((await state(5203)).version,1);
 }finally{mockMode='valid';}
});
test('14 AAL1 and missing-factor mocked provider denied',async()=>{
 for(const mode of ['aal1','no-factor','invalid']){
  mockMode=mode;
  try{assert.equal((await request('/qa/incidents?signal=TODOS&status=TODOS')).status,403);}
  finally{mockMode='valid';}
 }
});
test('15 malformed body and client-driven owner identity rejected',async()=>{
 assert.equal((await request('/qa/actions',{method:'POST',headers:{'Content-Type':'application/json',
  'X-G03-CSRF':csrf},body:'{not valid'})).status,400);
 const spoof=await request('/qa/actions',{method:'POST',headers:{'Content-Type':'application/json',
  'X-G03-CSRF':csrf},body:JSON.stringify({windowIndex:5203,signal:'A2',
   action:'REVISAR',version:1,resolutionCode:null,owner:OWNER})});
 assert.equal(spoof.status,400);
});
test('16 oversized input rejected and no harmful content reflected',async()=>{
 const r=await request('/qa/actions',{method:'POST',headers:{'Content-Type':'application/json',
  'X-G03-CSRF':csrf},body:'x'.repeat(1500)});
 assert.equal(r.status,400);
 assert.ok(!r.text.includes('xxxxx'));
});
test('17 no hidden public route or real token/user leaked to client',async()=>{
 for(const path of ['/health','/api/auth','/qa/login','/qa/anything']){
  const r=await request(path);
  assert.equal(r.status,404);
 }
 const a=await request('/qa/incidents?signal=TODOS&status=TODOS');
 assert.equal(a.text.includes(secrets[0]),false);
 assert.equal(a.text.includes(secrets[2]),false);
 assert.equal(a.text.includes(OWNER),false);
});
test('18 only local, mocked, disposable endpoint is being tested',async()=>{
 const r=await request('/qa/incidents?signal=TODOS&status=TODOS');
 assert.equal(r.json.mode,'QA_ONLY_AUTH_PROVIDER_INJECTED');
 assert.equal(r.json.productionAuthorized,false);
 assert.equal(r.json.realAlertSent,false);
 assert.equal(server.address().address,'127.0.0.1');
});
