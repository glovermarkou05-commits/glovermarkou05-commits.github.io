'use strict';
// G31 PG17 disposable tests ONLY. No real Supabase connection, users or credentials.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
if(process.env.CI!=='true'||process.env.G31_DISPOSABLE_ONLY!=='1'||
 process.env.G23_DISPOSABLE_ONLY!=='1'||process.env.PGHOST!=='127.0.0.1'||
 process.env.PGPORT!=='5432'||process.env.PGUSER!=='postgres'||
 process.env.PGDATABASE!=='postgres'||process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G31_DISPOSABLE_PG17_ONLY');
for(const e of ['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL',
 'SUPABASE_ACCESS_TOKEN','SUPABASE_SERVICE_ROLE_KEY','MG_AUTH_QA_URL'])
 if(process.env[e])throw Error('G31_HOSTED_CONNECTION_NOT_ALLOWED');
const schema='mg_qa_owner_permissions';
const A='abababab-abab-4aba-8aba-abababababab';
const A2='cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcdcd';
const O='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const S='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function psql(sql){
 const r=spawnSync('psql',['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',sql],
  {encoding:'utf8',timeout:16000,env:{...process.env,PGSSLMODE:'disable'}});
 if(r.error)throw Error('G31_PSQL_START_FAILURE');
 return{code:r.status,out:(r.stdout||'').trim(),err:(r.stderr||'').trim()};
}
function ok(sql){const v=psql(sql);assert.equal(v.code,0,v.err.slice(0,1000));return v.out}
function deny(sql){const v=psql(sql);assert.notEqual(v.code,0,'Expected denial: '+v.out);return v.err;}
test('01 PG17 isolated with precise QA-free scope',()=>{
 assert.match(ok('SHOW server_version;'),/^17\./);
 assert.equal(ok('SELECT current_database()'),'postgres');
});
test('02 writer is NOLOGIN, NOBYPASSRLS and never superuser',()=>{
 const s=ok("SELECT rolcanlogin::text||':'||rolbypassrls::text||':'||rolsuper::text||':'||rolcreaterole::text FROM pg_roles WHERE rolname='mg_qa_owner_audit_writer'");
 assert.equal(s,'false:false:false:false');
});
test('03 maintainer loses direct INSERT on audit and has no update/delete',()=>{
 for(const p of ['INSERT','UPDATE','DELETE','TRUNCATE']){
  assert.equal(ok("SELECT has_table_privilege('mg_qa_owner_maintainer','"+schema+".owner_change_audit','"+p+"');"),'f');
 }
});
test('04 narrow writer can insert audit but not touch membership rows',()=>{
 assert.equal(ok("SELECT has_table_privilege('mg_qa_owner_audit_writer','"+schema+".owner_change_audit','INSERT');"),'t');
 for(const p of ['INSERT','UPDATE','DELETE','SELECT']){
  assert.equal(ok("SELECT has_table_privilege('mg_qa_owner_audit_writer','"+schema+".site_owner_bindings','"+p+"');"),'f');
 }
});
test('05 private audit trigger is the only narrowly scoped SECURITY DEFINER',()=>{
 const row=ok("SELECT p.proname||':'||p.prosecdef::text||':'||r.rolname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='"+schema+"' AND p.proname='record_owner_change'");
 assert.equal(row,'record_owner_change:true:mg_qa_owner_audit_writer');
 assert.equal(ok("SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid WHERE n.nspname='"+schema+"' AND p.prosecdef;"),'1');
});
test('06 execute on trigger function is not publicly granted to maintainer or clients',()=>{
 for(const r of ['anon','authenticated','service_role','mg_qa_owner_maintainer','mg_qa_owner_reader']){
  assert.equal(ok("SELECT has_function_privilege('"+r+"','"+schema+".record_owner_change()','EXECUTE');"),'f');
 }
 assert.equal(ok("SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(p.proacl) a WHERE p.oid='"+schema+".record_owner_change()'::regprocedure AND a.grantee=0 AND a.privilege_type='EXECUTE';"),'0');
});
test('07 direct forged audit INSERT under restricted maintainer fails permission check',()=>{
 const err=deny("BEGIN; SET LOCAL ROLE mg_qa_owner_maintainer; "+
 "INSERT INTO "+schema+".owner_change_audit (subject,organization_id,site_id,database_actor,operation,new_active) "+
 "VALUES ('"+A+"','"+O+"','"+S+"','mg_qa_owner_maintainer','INSERT',true);ROLLBACK;");
 assert.match(err,/permission denied/i);
});
test('08 restricted maintainer legitimate membership INSERT triggers audit automatically',()=>{
 const out=ok("BEGIN; SET LOCAL ROLE mg_qa_owner_maintainer; "+
 "INSERT INTO "+schema+".site_owner_bindings (subject,organization_id,site_id,\"role\",allowed_actions,active,not_before,not_after) "+
 "VALUES ('"+A+"','"+O+"','"+S+"','OWNER',ARRAY['publish'],true,now()-interval '1 hour',now()+interval '1 day'); COMMIT;");
 assert.equal(out,'');
 assert.equal(ok("SELECT count(*) FROM "+schema+".owner_change_audit WHERE subject='"+A+"' AND operation='INSERT'"),'1');
});
test('09 audit entry actor records DB session_user NOT attacker-provided metadata',()=>{
 const actor=ok("SELECT database_actor FROM "+schema+".owner_change_audit WHERE subject='"+A+"' ORDER BY change_id DESC LIMIT 1");
 // The synthetic pg17 fixture uses postgres -> SET ROLE maintainer.
 assert.equal(actor,'postgres');
 assert.notEqual(actor,'mg_qa_owner_audit_writer');
});
test('10 changes to allowed_actions create old/new audit delta without direct writer',()=>{
 ok("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer; UPDATE "+schema+".site_owner_bindings SET allowed_actions=ARRAY['members'] WHERE subject='"+A+"' AND organization_id='"+O+"' AND site_id='"+S+"'; COMMIT;");
 assert.equal(ok("SELECT old_allowed_actions::text||':'||new_allowed_actions::text FROM "+schema+".owner_change_audit WHERE subject='"+A+"' AND operation='UPDATE' ORDER BY change_id DESC LIMIT 1"),'{publish}:{members}');
});
test('11 revocation still works and produces audit without bypassing RLS',()=>{
 ok("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer; UPDATE "+schema+".site_owner_bindings SET active=false,revoked_at=now() WHERE subject='"+A+"' AND organization_id='"+O+"' AND site_id='"+S+"'; COMMIT;");
 assert.equal(ok("SELECT new_active::text||':'||(new_revoked_at IS NOT NULL)::text FROM "+schema+".owner_change_audit WHERE subject='"+A+"' AND operation='UPDATE' ORDER BY change_id DESC LIMIT 1"),'false:true');
});
test('12 reactivating revoked OWNER remains blocked after G31 trigger replacement',()=>{
 const e=deny("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer; UPDATE "+schema+".site_owner_bindings SET active=true,revoked_at=NULL WHERE subject='"+A+"' AND organization_id='"+O+"' AND site_id='"+S+"'; COMMIT;");
 assert.match(e,/G23_REVOKED_OWNER_IMMUTABLE|G23_REVOKED_OWNER_CANNOT_REACTIVATE/);
 assert.equal(ok("SELECT active::text FROM "+schema+".site_owner_bindings WHERE subject='"+A+"'"),'false');
});
test('13 changing immutable owner identity remains forbidden by G23 checks',()=>{
 ok("BEGIN; SET LOCAL ROLE mg_qa_owner_maintainer; INSERT INTO "+schema+".site_owner_bindings (subject,organization_id,site_id,\"role\",allowed_actions,active) VALUES ('"+A2+"','"+O+"','"+S+"','OWNER',ARRAY['publish'],false);COMMIT;");
 const e=deny("BEGIN;SET LOCAL ROLE mg_qa_owner_maintainer; UPDATE "+schema+".site_owner_bindings SET organization_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' WHERE subject='"+A2+"';COMMIT;");
 assert.match(e,/G23_OWNER_IDENTITY_OR_CREATION_IMMUTABLE/);
});
test('14 reader and API roles cannot read audit data',()=>{
 for(const r of ['anon','authenticated','service_role','mg_qa_owner_reader']){
  assert.equal(ok("SELECT has_table_privilege('"+r+"','"+schema+".owner_change_audit','SELECT');"),'f');
 }
});
test('15 only private audit policy for narrow writer remains',()=>{
 const rows=ok("SELECT polname||':'||array_to_string(ARRAY(SELECT rolname FROM pg_roles WHERE oid=ANY(polroles)),',') FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='"+schema+"' AND c.relname='owner_change_audit' ORDER BY polname");
 assert.match(rows,/owner_private_writer_audit_insert:mg_qa_owner_audit_writer/);
 assert.doesNotMatch(rows,/owner_maintainer_audit_insert/);
});
test('16 both private tables remain under FORCE RLS',()=>{
 const r=ok("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='"+schema+"' AND c.relname IN ('site_owner_bindings','owner_change_audit') AND c.relrowsecurity AND c.relforcerowsecurity;");
 assert.equal(r,'2');
});
test('17 maintainer cannot acquire or inherit audit writer role',()=>{
 assert.equal(ok("SELECT pg_has_role('mg_qa_owner_maintainer','mg_qa_owner_audit_writer','MEMBER');"),'f');
 assert.equal(ok("SELECT has_schema_privilege('mg_qa_owner_maintainer','"+schema+"','CREATE');"),'f');
});
test('18 security definer function source never exposes dynamic SQL or public schema',()=>{
 const v=ok("SELECT pg_get_functiondef('"+schema+".record_owner_change()'::regprocedure);");
 assert.match(v,/SECURITY DEFINER/);
 assert.match(v,/SET search_path TO 'pg_catalog', 'mg_qa_owner_permissions'|SET search_path TO pg_catalog, mg_qa_owner_permissions/);
 assert.doesNotMatch(v,/\bEXECUTE\s+(?:format|[a-z])/i);
});
test('19 sensitive backend session/MFA and business COMMIT not integrated',()=>{
 const {createG18PrivilegedPrecommitQaContract}=require('../server/g18-privileged-precommit-qa-contract.cjs');
 const x=createG18PrivilegedPrecommitQaContract({
  scope:'G18_OFFLINE_SYNTHETIC_ONLY',projectRef:'tbfhiqkivsoeuudlpkgi',
  verifySignedJwt:async()=>null,readPrimarySession:async()=>null,
  readAuthoritativeMfaEvent:async()=>null,readOwnerBinding:async()=>null,
  runDisposableAtomicTransaction:async()=>null
 });
 assert.equal(x.readiness.sharedRevocationCommitLockVerified,false);
 assert.equal(x.readiness.productionAuthorized,false);
});
test('20 cleanup never promotes lab security to real external audit',()=>{
 const {readFileSync}=require('node:fs');
 const script=readFileSync(require('node:path').resolve(__dirname,
  '../qa/g31-audit-nonforgeable-disposable-proposal.sql'),'utf8');
 assert.match(script,/NOT A HOSTED SUPABASE MIGRATION/);
 assert.match(script,/Independent DBA\/Security review/);
 assert.match(script,/SECURITY DEFINER/);
 assert.match(script,/NOBYPASSRLS/);
 assert.doesNotMatch(script,/\bauth\.users\b/i);
});
