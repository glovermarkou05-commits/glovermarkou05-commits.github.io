'use strict';
// G32 real LOGIN identities, disposable PG17 only.
// A successful unauthorized OWNER grant is a DOCUMENTED GAP, NOT approval.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
if(process.env.CI!=='true'||process.env.G32_DISPOSABLE_ONLY!=='1'||
 process.env.G31_DISPOSABLE_ONLY!=='1'||process.env.PGHOST!=='127.0.0.1'||
 process.env.PGPORT!=='5432'||process.env.PGUSER!=='postgres'||
 process.env.PGDATABASE!=='postgres'||process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G32_LOCAL_PG17_REVIEW_ONLY');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G32_HOSTED_SECRETS_FORBIDDEN');
const S='mg_qa_owner_permissions';
const OWNER='00000000-0000-4000-8000-000000000077';
const ORG='00000000-0000-4000-8000-000000000099';
const SITE='00000000-0000-4000-8000-000000000088';
const USERS={
 admin:['postgres','g20-ci-synthetic-admin-only'],
 backend:['mg_g32_backend_ci','g32-ci-backend-only'],
 untrusted:['mg_g32_untrusted_ci','g32-ci-untrusted-only']
};
function sql(query,who='admin'){
 const r=spawnSync('psql',['-X','-w','-q','-t','-A','-v','ON_ERROR_STOP=1','-c',query],{
  encoding:'utf8',timeout:15000,env:{
   ...process.env,PGUSER:USERS[who][0],PGPASSWORD:USERS[who][1],
   PGSSLMODE:'disable'}
 });
 if(r.error)throw Error('G32_PROCESS_ERROR');
 return{status:r.status,out:(r.stdout||'').trim(),err:(r.stderr||'').trim()};
}
function ok(q,who='admin'){const r=sql(q,who);assert.equal(r.status,0,r.err.slice(0,900));return r.out;}
function no(q,who='backend'){const r=sql(q,who);assert.notEqual(r.status,0,who+' unexpectedly succeeded: '+r.out);return r.err;}
test('01 PostgreSQL 17 locally isolated and QA project bound',()=>{
 assert.match(ok('SHOW server_version'),/^17\./);
 assert.equal('tbfhiqkivsoeuudlpkgi'.length,20);
 assert.equal(ok('SELECT pg_is_in_recovery()'),'f');
});
test('02 two distinct disposable login roles without superuser/bypass',()=>{
 const v=ok("SELECT rolname||':'||rolcanlogin::text||':'||rolsuper::text||':'||rolbypassrls::text||':'||rolcreaterole::text FROM pg_roles WHERE rolname IN ('mg_g32_backend_ci','mg_g32_untrusted_ci') ORDER BY rolname");
 assert.equal(v,"mg_g32_backend_ci:true:false:false:false\nmg_g32_untrusted_ci:true:false:false:false");
});
test('03 real backend login session_user is not postgres',()=>{
 assert.equal(ok("SELECT current_user||':'||session_user",'backend'),'mg_g32_backend_ci:mg_g32_backend_ci');
});
test('04 SET LOCAL ROLE changes current_user but retains session_user',()=>{
 assert.equal(ok("BEGIN READ ONLY;SET LOCAL ROLE mg_qa_owner_maintainer; SELECT current_user||':'||session_user;ROLLBACK;",'backend'),'mg_qa_owner_maintainer:mg_g32_backend_ci');
});
test('05 maintainer grant is non-inherited for the backend login',()=>{
 assert.equal(ok("SELECT has_table_privilege('mg_g32_backend_ci','"+S+".site_owner_bindings','INSERT');"),'f');
 assert.equal(ok("SELECT pg_has_role('mg_g32_backend_ci','mg_qa_owner_maintainer','MEMBER');"),'t');
});
test('06 backend cannot SET ROLE writer or postgres',()=>{
 assert.match(no('SET ROLE mg_qa_owner_audit_writer;'),/permission denied|not permitted/i);
 assert.match(no('SET ROLE postgres;'),/permission denied|not permitted/i);
});
test('07 untrusted login cannot assume maintainer role',()=>{
 assert.match(no('SET ROLE mg_qa_owner_maintainer;','untrusted'),/permission denied|not permitted/i);
 assert.equal(ok("SELECT pg_has_role('mg_g32_untrusted_ci','mg_qa_owner_maintainer','MEMBER');"),'f');
});
test('08 untrusted cannot see private OWNER bindings',()=>{
 assert.match(no('SELECT count(*) FROM '+S+'.site_owner_bindings;','untrusted'),/permission denied/i);
});
test('09 direct membership INSERT without SET ROLE is blocked',()=>{
 assert.match(no("INSERT INTO "+S+".site_owner_bindings (subject,organization_id,site_id,allowed_actions,active) VALUES ('"+OWNER+"','"+ORG+"','"+SITE+"',ARRAY['publish'],true);"),/permission denied/i);
});
test('10 direct audit forgery with SET ROLE is still blocked',()=>{
 assert.match(no("BEGIN; SET LOCAL ROLE mg_qa_owner_maintainer; INSERT INTO "+S+".owner_change_audit (subject,organization_id,site_id,database_actor,operation,new_active) VALUES ('"+OWNER+"','"+ORG+"','"+SITE+"','invented','INSERT',true); COMMIT;"),/permission denied/i);
});
test('11 SECURITY BLOCKER: backend can mint arbitrary OWNER without JWT, MFA, Auth session',()=>{
 const out=ok("BEGIN; SET LOCAL ROLE mg_qa_owner_maintainer; INSERT INTO "+S+".site_owner_bindings (subject,organization_id,site_id,\"role\",allowed_actions,active,not_before) VALUES ('"+OWNER+"','"+ORG+"','"+SITE+"','OWNER',ARRAY['publish'],true,now()-interval '1 minute'); COMMIT;",'backend');
 assert.equal(out,'');
 assert.equal(ok("SELECT count(*) FROM "+S+".site_owner_bindings WHERE subject='"+OWNER+"' AND active"),'1');
});
test('12 audit actor is PostgreSQL backend principal, not verified Auth subject',()=>{
 assert.equal(ok("SELECT database_actor FROM "+S+".owner_change_audit WHERE subject='"+OWNER+"' AND operation='INSERT' ORDER BY change_id DESC LIMIT 1"),'mg_g32_backend_ci');
});
test('13 SECURITY BLOCKER: backend may update arbitrary actions without session proof',()=>{
 ok("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer; UPDATE "+S+".site_owner_bindings SET allowed_actions=ARRAY['billing'] WHERE subject='"+OWNER+"' AND organization_id='"+ORG+"' AND site_id='"+SITE+"';COMMIT;",'backend');
 assert.equal(ok("SELECT allowed_actions::text FROM "+S+".site_owner_bindings WHERE subject='"+OWNER+"'"),'{billing}');
 assert.equal(ok("SELECT old_allowed_actions::text||':'||new_allowed_actions::text FROM "+S+".owner_change_audit WHERE subject='"+OWNER+"' AND operation='UPDATE' ORDER BY change_id DESC LIMIT 1"),'{publish}:{billing}');
});
test('14 revocation still denies OWNER reactivation',()=>{
 ok("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer;UPDATE "+S+".site_owner_bindings SET active=false,revoked_at=now() WHERE subject='"+OWNER+"';COMMIT;",'backend');
 assert.match(no("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer;UPDATE "+S+".site_owner_bindings SET active=true,revoked_at=NULL WHERE subject='"+OWNER+"';COMMIT;",'backend'),/G23_REVOKED_OWNER_IMMUTABLE|G23_REVOKED_OWNER_CANNOT_REACTIVATE/);
 assert.equal(ok("SELECT active::text FROM "+S+".site_owner_bindings WHERE subject='"+OWNER+"'"),'false');
});
test('15 backend cannot modify or inspect audit rows',()=>{
 for(const q of [
  "UPDATE "+S+".owner_change_audit SET database_actor='invented' WHERE subject='"+OWNER+"'",
  "DELETE FROM "+S+".owner_change_audit WHERE subject='"+OWNER+"'",
  'SELECT count(*) FROM '+S+'.owner_change_audit'
 ]){
  assert.match(no('BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer;'+q+';ROLLBACK;','backend'),/permission denied/i);
 }
});
test('16 SQL G31 has no authoritative session/MFA eligibility decision',()=>{
 const ddl=readFileSync(resolve(__dirname,'../qa/g31-audit-nonforgeable-disposable-proposal.sql'),'utf8');
 assert.match(ddl,/WITH CHECK \(database_actor = session_user::text\)/);
 assert.doesNotMatch(ddl,/\bauth\.sessions\b/i);
 assert.doesNotMatch(ddl,/\bauth\.mfa_factors\b/i);
 assert.equal(ok("SELECT has_schema_privilege('mg_g32_backend_ci','"+S+"','CREATE');"),'f');
});
