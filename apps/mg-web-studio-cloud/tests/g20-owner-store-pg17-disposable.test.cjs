'use strict';
// G20: Executes only against an ephemeral PostgreSQL17 GitHub Actions container.
// NEVER run on hosted Supabase or any non-disposable database.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {OWNER_SQL}=require('../server/g19-private-owner-qa-reader.cjs');

if(process.env.CI!=='true'||process.env.G20_DISPOSABLE_ONLY!=='1'||
 process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||
 process.env.PGDATABASE!=='postgres'||process.env.PGUSER!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only'){
 throw new Error('G20_DISPOSABLE_PG17_CI_ONLY_NO_HOSTED_CONNECTION');
}
for(const key of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[key])throw new Error('G20_FORBIDDEN_LIVE_CONNECTION_VARIABLE');
const adminPass='g20-ci-synthetic-admin-only';
const readerPass='g20-ci-synthetic-reader-only';
const user='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const org='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const site='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const otherOrg='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const otherSite='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const table='mg_qa_owner_permissions.site_owner_bindings';
const stripped=s=>String(s||'').trim();
function run(sql,role='postgres'){
 const env={...process.env,PGUSER:role,
  PGPASSWORD:role==='postgres'?adminPass:readerPass,
  PGSSLMODE:'disable'};
 const r=spawnSync('psql',['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1',
  '-c',sql],{encoding:'utf8',env,timeout:10000,windowsHide:true});
 if(r.error)throw new Error('PSQL_CI_EXECUTION_ERROR');
 return{status:r.status,stdout:stripped(r.stdout),stderr:stripped(r.stderr)};
}
const good=(sql,role='postgres')=>{
 const res=run(sql,role);
 assert.equal(res.status,0,'Expected disposable PG17 SQL success: '+res.stderr);
 return res.stdout;
};
const bad=(sql,role='postgres')=>{
 const r=run(sql,role);
 assert.notEqual(r.status,0,'SQL must fail closed');
 return r.stderr;
};
const eq=(sql,value,role='postgres')=>assert.equal(good(sql,role),String(value));
test('01 database is disposable PostgreSQL 17, never a production DB',()=>{
 eq('SELECT current_database()','postgres');
 assert.match(good('SHOW server_version'),/^17\./);
 eq('SELECT pg_is_in_recovery()','f');
 const row=good("SELECT rolcanlogin::text||'|'||rolbypassrls::text||'|'||rolsuper::text FROM pg_roles WHERE rolname='mg_qa_owner_reader'");
 assert.equal(row,'true|false|false');
});
test('02 installed private namespace with 1 table and RLS enabled+forced',()=>{
 eq("SELECT COUNT(*) FROM pg_tables WHERE schemaname='mg_qa_owner_permissions'",1);
 eq("SELECT relrowsecurity::text||'|'||relforcerowsecurity::text FROM pg_class WHERE oid='"+table+"'::regclass",'true|true');
 eq("SELECT COUNT(*) FROM pg_policies WHERE schemaname='mg_qa_owner_permissions' AND tablename='site_owner_bindings' AND policyname='owner_reader_live_bindings'",1);
});
test('03 unrelated API roles have no schema usage or table SELECT grants',()=>{
 for(const role of ['anon','authenticated','service_role']){
  eq("SELECT has_schema_privilege('"+role+"','mg_qa_owner_permissions','USAGE')",'f');
  eq("SELECT has_table_privilege('"+role+"','"+table+"','SELECT')",'f');
  eq("SELECT has_table_privilege('"+role+"','"+table+"','INSERT')",'f');
 }
});
test('04 reader is allowed only SELECT on required columns, not created_at',()=>{
 eq("SELECT has_schema_privilege('mg_qa_owner_reader','mg_qa_owner_permissions','USAGE')",'t');
 for(const col of ['subject','organization_id','site_id','role',
  'allowed_actions','active','revoked_at','not_before','not_after']){
  eq("SELECT has_column_privilege('mg_qa_owner_reader','"+table+"','"+col+"','SELECT')",'t');
 }
 eq("SELECT has_column_privilege('mg_qa_owner_reader','"+table+"','created_at','SELECT')",'f');
 for(const op of ['INSERT','UPDATE','DELETE'])
  eq("SELECT has_table_privilege('mg_qa_owner_reader','"+table+"','"+op+"')",'f');
});
test('05 real reader login is isolated to synthetic credentials and RLS sees two active rows',()=>{
 eq('SELECT current_user||\'|\'||session_user','mg_qa_owner_reader|mg_qa_owner_reader','mg_qa_owner_reader');
 eq('SELECT COUNT(*) FROM '+table,2,'mg_qa_owner_reader');
 eq('SELECT COUNT(*) FROM '+table,5,'postgres');
});
test('06 exact G19 parameterized SQL resolves only authorized synthetic OWNER action',()=>{
 const find=(subject,organization,siteId,action)=>{
  const sql='PREPARE qa_owner(uuid,uuid,uuid,text) AS '+OWNER_SQL+
   "; EXECUTE qa_owner('"+subject+"','"+organization+"','"+siteId+"','"+action+"');";
  return good(sql,'mg_qa_owner_reader');
 };
 const row=find(user,org,site,'publish');
 const cells=row.split('|');
 assert.equal(cells.length,5);
 assert.deepEqual(cells.slice(0,4),[user,org,site,'OWNER']);
 assert.ok(Number.isSafeInteger(Number(cells[4])));
 assert.ok(Math.abs(Date.now()/1000-Number(cells[4]))<10);
 assert.equal(find(user,org,site,'members').split('|').length,5);
 assert.equal(find(user,org,site,'billing'),'');
 assert.equal(find(user,otherOrg,site,'publish'),'');
 assert.equal(find(user,otherOrg,site,'billing').split('|').length,5);
 assert.equal(find(user,org,otherSite,'publish'),'');
 assert.equal(find(org,org,site,'publish'),'');
});
test('07 revoked, not yet valid and expired records are hidden by forced RLS',()=>{
 const q="SELECT COUNT(*) FROM "+table+" WHERE revoked_at IS NOT NULL";
 eq(q,0,'mg_qa_owner_reader');
 eq("SELECT COUNT(*) FROM "+table+" WHERE subject IN ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')",0,'mg_qa_owner_reader');
 eq("SELECT COUNT(*) FROM "+table+" WHERE revoked_at IS NOT NULL",1,'postgres');
});
test('08 reader cannot write, update, delete or select protected metadata column',()=>{
 bad("INSERT INTO "+table+" (subject,organization_id,site_id,allowed_actions) VALUES ('99999999-9999-4999-8999-999999999999','"+org+"','"+site+"',ARRAY['publish'])",'mg_qa_owner_reader');
 bad("UPDATE "+table+" SET active=false WHERE subject='"+user+"'",'mg_qa_owner_reader');
 bad("DELETE FROM "+table+" WHERE subject='"+user+"'",'mg_qa_owner_reader');
 bad("SELECT created_at FROM "+table,'mg_qa_owner_reader');
 eq('SELECT COUNT(*) FROM '+table,5,'postgres');
});
test('09 reader cannot create or alter the private namespace or elevate role',()=>{
 bad('CREATE TABLE mg_qa_owner_permissions.bad (id int)','mg_qa_owner_reader');
 bad('ALTER TABLE '+table+' DISABLE ROW LEVEL SECURITY','mg_qa_owner_reader');
 bad('SET ROLE postgres','mg_qa_owner_reader');
});
test('10 duplicate OWNER binding rejected by unique key',()=>{
 bad("INSERT INTO "+table+" (subject,organization_id,site_id,allowed_actions) VALUES ('"+user+"','"+org+"','"+site+"',ARRAY['publish'])");
 eq('SELECT COUNT(*) FROM '+table,5);
});
test('11 invalid role and actions are refused by table constraints',()=>{
 for(const patch of [
  {role:'ADMIN',actions:"ARRAY['publish']"},
  {role:'OWNER',actions:"ARRAY['delete']"},
  {role:'OWNER',actions:"ARRAY[]::text[]"},
  {role:'OWNER',actions:"ARRAY['publish','publish']"},
  {role:'OWNER',actions:"ARRAY['publish',NULL]::text[]"}
 ]){
  const statement="INSERT INTO "+table+
   " (subject,organization_id,site_id,\"role\",allowed_actions) VALUES "+
   "('99999999-9999-4999-8999-999999999999','"+org+"','"+site+"',"+
   "'"+patch.role+"',"+patch.actions+")";
  bad(statement);
 }
 eq('SELECT COUNT(*) FROM '+table,5);
});
test('12 revoked active contradiction and invalid validity interval are rejected',()=>{
 const prefix="INSERT INTO "+table+
  " (subject,organization_id,site_id,allowed_actions,active,not_before,not_after,revoked_at) VALUES "+
  "('99999999-9999-4999-8999-999999999999','"+org+"','"+site+"',ARRAY['publish'],true,";
 bad(prefix+"now(),now()-interval '1 day',NULL)");
 bad(prefix+"now(),NULL,now())");
 eq('SELECT COUNT(*) FROM '+table,5);
});
test('13 no public API SQL functions and no permissive writer policy are installed',()=>{
 eq("SELECT COUNT(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='mg_qa_owner_permissions'",0);
 eq("SELECT COUNT(*) FROM pg_policies WHERE schemaname='mg_qa_owner_permissions' AND cmd IN ('INSERT','UPDATE','DELETE','ALL')",0);
 eq("SELECT COUNT(*) FROM pg_roles WHERE rolname LIKE 'mg_qa_owner%' AND rolbypassrls",0);
});
test('14 never connect this schema to a real account or claim V98/atomic release',()=>{
 const path=resolve(__dirname,'../qa/g20-owner-store-pg17-disposable-proposal.sql');
 const sql=readFileSync(path,'utf8');
 assert.match(sql,/NON-DEPLOYABLE PROPOSAL/);
 assert.match(sql,/FORCE ROW LEVEL SECURITY/);
 assert.match(sql,/PASSWORD NULL/);
 assert.doesNotMatch(sql,/SECURITY DEFINER/);
 assert.doesNotMatch(sql,/INSERT INTO auth\./);
 assert.doesNotMatch(sql,/ALTER ROLE (?:anon|authenticated|service_role)/);
 assert.doesNotMatch(sql,/CREATE SCHEMA public/);
 const doc=readFileSync(resolve(__dirname,'../docs/G20-OWNER-STORE-PG17-REVIEW-20261207.md'),'utf8');
 assert.match(doc,/NO_GO/);
 assert.match(doc,/G19/);
 assert.match(doc,/V98/);
});
