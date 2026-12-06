'use strict';
// G03 test-only HTTP bridge. Never expose publicly, NEVER put synthetic bootstrap
// in a production router. This does not implement Supabase login or real MFA.
const {timingSafeEqual}=require('node:crypto');
const {URL}=require('node:url');
const MAX_BYTES=1024;
const equal=(a,b)=>{
 if(typeof a!=='string'||typeof b!=='string')return false;
 const x=Buffer.from(a),y=Buffer.from(b);
 return x.length===y.length&&timingSafeEqual(x,y);
};
function createG03OwnerLoopbackHandler({panel,sessionSecret,csrfSecret,bootstrapSecret,assets}={}){
 if(!panel||typeof panel.list!=='function'||typeof panel.change!=='function'||
   ![sessionSecret,csrfSecret,bootstrapSecret].every(s=>typeof s==='string'&&
     s.length>=40&&s.length<=180&&!/[^a-zA-Z0-9_-]/.test(s))||
   new Set([sessionSecret,csrfSecret,bootstrapSecret]).size!==3||
   !assets||!['html','js','css'].every(k=>typeof assets[k]==='string')||
   !assets.html.includes('DEMO QA')||!assets.js.includes('G03_QA_CONNECTED_UI_ONLY'))
   throw new TypeError('QA-only session secrets, owner adapter and static content required');
 const fixed=Object.freeze({
  '/':Object.freeze({contentType:'text/html; charset=utf-8',body:assets.html}),
  '/panel.js':Object.freeze({contentType:'text/javascript; charset=utf-8',body:assets.js}),
  '/panel.css':Object.freeze({contentType:'text/css; charset=utf-8',body:assets.css})
 });
 const headers=Object.freeze({
  'Cache-Control':'no-store, max-age=0','Pragma':'no-cache',
  'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'X-Frame-Options':'DENY','Cross-Origin-Resource-Policy':'same-origin',
  'Cross-Origin-Opener-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
 });
 const send=(res,status,data,moreHeaders={})=>{
  res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8',...moreHeaders});
  res.end(JSON.stringify(data));
 };
 const denied=(res,status='DENIED',http=403)=>send(res,http,
  {ok:false,code:status,mode:'G03_QA_NOT_REAL_AUTH',productionAuthorized:false});
 function hasCookie(req){
  const c=req.headers.cookie;
  if(typeof c!=='string'||c.length>512)return false;
  const parts=c.split(';').map(s=>s.trim());
  const matches=parts.filter(s=>s.startsWith('g03_qa_session='));
  return matches.length===1&&equal(matches[0].slice('g03_qa_session='.length),sessionSecret);
 }
 async function readJson(req){
  let bytes=0;const chunks=[];
  for await(const chunk of req){
   bytes+=chunk.length;if(bytes>MAX_BYTES)throw new Error('BODY_TOO_LARGE');
   chunks.push(chunk);
  }
  if(bytes<2)throw new Error('EMPTY_BODY');
  const text=Buffer.concat(chunks).toString('utf8');
  return JSON.parse(text);
 }
 return async function handle(req,res){
  try{
   const address=req.socket?.remoteAddress;
   if(address!=='127.0.0.1'&&address!=='::ffff:127.0.0.1')
    return denied(res,'LOOPBACK_ONLY');
   const local=req.socket?.localPort;
   const host=req.headers.host;
   if(!Number.isInteger(local)||host!==('127.0.0.1:'+local))
    return denied(res,'INVALID_HOST');
   if(req.headers.origin && req.headers.origin!=='http://127.0.0.1:'+local)
    return denied(res,'CROSS_ORIGIN_DENIED');
   if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'&&
     req.headers['sec-fetch-site']!=='none')
    return denied(res,'CROSS_SITE_DENIED');
   const u=new URL(req.url,'http://127.0.0.1:'+local);
   if(u.origin!=='http://127.0.0.1:'+local)return denied(res,'INVALID_TARGET');
   if(req.method==='GET'&&Object.hasOwn(fixed,u.pathname)){
    if(u.search||u.hash)return denied(res,'INVALID_STATIC_QUERY',400);
    const f=fixed[u.pathname];res.writeHead(200,{...headers,'Content-Type':f.contentType});
    return res.end(f.body);
   }
   if(req.method==='POST'&&u.pathname==='/qa/demo-bootstrap'&&!u.search){
    if(!equal(req.headers['x-g03-qa-bootstrap'],bootstrapSecret))
     return denied(res,'BOOTSTRAP_DENIED',401);
    return send(res,200,{ok:true,mode:'SYNTHETIC_SESSION_ONLY',
      realSupabaseAuth:false,realMfa:false},{
      'Set-Cookie':'g03_qa_session='+sessionSecret+
        '; HttpOnly; SameSite=Strict; Path=/qa; Max-Age=600'
    });
   }
   if(!hasCookie(req))return denied(res,'QA_SESSION_REQUIRED',401);
   if(req.method==='GET'&&u.pathname==='/qa/csrf'&&!u.search){
    return send(res,200,{ok:true,csrfToken:csrfSecret,
      mode:'SYNTHETIC_SESSION_ONLY'});
   }
   if(req.method==='GET'&&u.pathname==='/qa/incidents'){
    if(u.searchParams.size!==2||!u.searchParams.has('signal')||
       !u.searchParams.has('status'))return denied(res,'INVALID_FILTER',400);
    const reply=await panel.list({signal:u.searchParams.get('signal'),
      status:u.searchParams.get('status')});
    return send(res,reply.ok?200:reply.code==='OWNER_MFA_REQUIRED'?403:400,reply);
   }
   if(req.method==='POST'&&u.pathname==='/qa/actions'&&!u.search){
    if(!equal(req.headers['x-g03-csrf'],csrfSecret))
     return denied(res,'CSRF_DENIED',403);
    if(req.headers['content-type']!=='application/json')
     return denied(res,'CONTENT_TYPE_REQUIRED',415);
    let input;try{input=await readJson(req)}catch{return denied(res,'INVALID_BODY',400);}
    const reply=await panel.change(input);
    const status=reply.ok?200:reply.code==='VERSION_OR_TRANSITION_CONFLICT'?409:
      reply.code==='OWNER_MFA_REQUIRED'?403:400;
    return send(res,status,reply);
   }
   return denied(res,'UNSUPPORTED_REQUEST',404);
  }catch{
   if(!res.headersSent)return denied(res,'QA_INTERNAL_FAIL_CLOSED',503);
   try{res.destroy()}catch{}
  }
 };
}
module.exports={createG03OwnerLoopbackHandler};
