'use strict';
// G19 — CONTRACT ONLY. No owner table or new role is installed in Supabase QA.
// Reads a PROPOSED private owner store via a caller-injected database pool.
// This is NOT a production authorization or a transactionally shared revocation
// mechanism. It cannot replace the G18 session/MFA/precommit requirements.
const QA_REF='tbfhiqkivsoeuudlpkgi';
const EXPECTED_ROLE='mg_qa_owner_reader'; // NOT INSTALLED, intentionally.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS=new Set(['publish','members','billing']);
const plain=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 [Object.prototype,null].includes(Object.getPrototypeOf(o));
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,keys)=>plain(o)&&Object.keys(o).length===keys.length&&
 keys.every(k=>has(o,k));
const sec=n=>Number.isSafeInteger(n)&&n>0;
const IDENTITY_SQL=[
 'SELECT current_user::text AS current_user,',
 'session_user::text AS session_user,',
 'current_database()::text AS database_name,',
 'pg_is_in_recovery() AS is_replica,',
 '(SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ssl_active'
].join(' ');
const OWNER_SQL=[
 'SELECT subject::text AS subject, organization_id::text AS organization_id,',
 'site_id::text AS site_id, "role"::text AS role,',
 "(extract(epoch FROM statement_timestamp())::bigint)::text AS checked_at_sec",
 'FROM mg_qa_owner_permissions.site_owner_bindings',
 'WHERE subject=$1::uuid AND organization_id=$2::uuid',
 'AND site_id=$3::uuid AND "role"=\'OWNER\'',
 'AND active IS TRUE AND revoked_at IS NULL',
 'AND not_before <= statement_timestamp()',
 'AND (not_after IS NULL OR not_after > statement_timestamp())',
 'AND $4::text = ANY(allowed_actions) LIMIT 2'
].join(' ');
function createG19PrivateOwnerQaReader({
 scope,projectRef,pool,nowSec=()=>Math.floor(Date.now()/1000)
}={}){
 if(scope!=='G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY'||
    projectRef!==QA_REF||!pool||typeof pool.connect!=='function'||
    typeof nowSec!=='function')
  throw TypeError('G19_QA_OFFLINE_OWNER_READER_DEPENDENCIES_REQUIRED');
 async function readOwnerBinding(input){
  if(!exact(input,['subject','organizationId','siteId','action'])||
    !UUID.test(input.subject||'')||
    !UUID.test(input.organizationId||'')||
    !UUID.test(input.siteId||'')||
    !ACTIONS.has(input.action))return null;
  let client,started=false,rolledBack=false;
  try{
   client=await pool.connect();
   if(!client||typeof client.query!=='function'||typeof client.release!=='function')
    return null;
   const auth=await client.query(IDENTITY_SQL);
   if(auth?.command!=='SELECT'||auth.rowCount!==1||
      !Array.isArray(auth.rows)||auth.rows.length!==1||
      !exact(auth.rows[0],['current_user','session_user','database_name',
        'is_replica','ssl_active']))
    return null;
   const i=auth.rows[0];
   if(i.current_user!==EXPECTED_ROLE||i.session_user!==EXPECTED_ROLE||
      i.database_name!=='postgres'||i.is_replica!==false||
      i.ssl_active!==true)return null;
   const begin=await client.query('BEGIN READ ONLY');
   if(begin?.command!=='BEGIN')return null;
   started=true;
   // Read-only snapshot, not a shared lock with Supabase Auth or business COMMIT.
   const row=await client.query(OWNER_SQL,[
    input.subject.toLowerCase(),input.organizationId.toLowerCase(),
    input.siteId.toLowerCase(),input.action
   ]);
   if(row?.command!=='SELECT'||row.rowCount!==1||
      !Array.isArray(row.rows)||row.rows.length!==1||
      !exact(row.rows[0],['subject','organization_id','site_id',
       'role','checked_at_sec']))
    return null;
   const a=row.rows[0],at=nowSec(),checkedAtSec=Number(a.checked_at_sec);
   if(a.subject!==input.subject.toLowerCase()||
      a.organization_id!==input.organizationId.toLowerCase()||
      a.site_id!==input.siteId.toLowerCase()||
      a.role!=='OWNER'||!sec(at)||!sec(checkedAtSec)||
      checkedAtSec>at||at-checkedAtSec>2)
    return null;
   const result=await client.query('ROLLBACK');
   if(result?.command!=='ROLLBACK')return null;
   rolledBack=true;
   return Object.freeze({
    active:true,checkedAtSec,organizationId:a.organization_id,
    siteId:a.site_id,role:'OWNER',source:'PRIVATE_QA_OWNER_ROLE_STORE',
    subject:a.subject
   });
  }catch{return null;}
  finally{
   if(client){
    if(started&&!rolledBack){try{await client.query('ROLLBACK');}catch{}}
    try{client.release(true);}catch{}
   }
  }
 }
 return Object.freeze({
  readOwnerBinding,
  readiness:Object.freeze({
   source:'PROPOSED_NONEXISTENT_PRIVATE_OWNER_TABLE',
   qaProjectRef:QA_REF,privateOwnerStoreInstalled:false,
   trustedQaReaderRoleInstalled:false,realOwnerIdentityVerified:false,
   sessionAndMfaAtomicWithBusinessCommit:false,
   productionAuthorized:false,formalV67Pass:0,decision:'NO_GO'
  })
 });
}
module.exports={createG19PrivateOwnerQaReader,QA_REF,
 EXPECTED_ROLE,IDENTITY_SQL,OWNER_SQL};
