'use strict';
// G30: actual SQL parsing and least-privilege execution on throwaway PG17.
// This is NOT a test of TLS to hosted QA, a real OWNER, Auth, or V98.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {IDENTITY_SQL,OWNER_SQL,EXPECTED_ROLE,QA_REF}=
 require('../server/g19-private-owner-qa-reader.cjs');
if(process.env.CI!=='true'||process.env.G30_DISPOSABLE_ONLY!=='1'||
 process.env.G20_DISPOSABLE_ONLY!=='1'||process.env.G23_DISPOSABLE_ONLY!=='1'||
 process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||
 process.env.PGDATABASE!=='postgres'||process.env.PGUSER!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G30_LOCAL_PG17_ONLY');
for(const v of ['DATABASE_URL','SUPABASE_URL','SUPABASE_DB_URL',
 'SUPABASE_ACCESS_TOKEN','SUPABASE_SERVICE_ROLE_KEY','MG_AUTH_QA_URL'])
 if(process.env[v])throw Error('G30_HOSTED_PROJECT_VARIABLE_FORBIDDEN');
const U='77777777-7777-4777-8777-777777777777';
const O='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const S='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function psql(sql){
 const res=spawnSync('psql',['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',sql],{
  encoding:'utf8',timeout:14000,
  env:{...process.env,PGSSLMODE:'disable'}
 });
 if(res.error)throw Error('G30_PSQL_START_FAILED');
 return{code:res.status,out:String(res.stdout||'').trim(),err:String(res.stderr||'').trim()};
}
function ok(sql){
 const r=psql(sql);assert.equal(r.code,0,r.err.slice(0,800));return r.out;
}
const prepare=(stmt='g30_owner')=>
 'PREPARE '+stmt+'(uuid,uuid,uuid,text) AS '+OWNER_SQL+';';
const exec=(stmt='g30_owner',act='publish')=>
 "EXECUTE "+stmt+"('"+U+"','"+O+"','"+S+"','"+act+"');";
test('01 QA scope and static G19 query are unchanged by G30',()=>{
 assert.equal(QA_REF,'tbfhiqkivsoeuudlpkgi');
 assert.equal(EXPECTED_ROLE,'mg_qa_owner_reader');
 assert.ok(OWNER_SQL.trim().startsWith('SELECT '));
 assert.match(OWNER_SQL,/FROM mg_qa_owner_permissions\.site_owner_bindings/);
 assert.doesNotMatch(OWNER_SQL,/,(\s*)FROM /i);
});
test('02 the disposable database is PostgreSQL 17',()=>{
 assert.match(ok('SHOW server_version;'),/^17\./);
 assert.equal(ok('SELECT current_database()'), 'postgres');
});
test('03 G19 OWNER query is genuinely prepared in PG17 under restricted reader role',()=>{
 const sql='BEGIN READ ONLY; SET LOCAL ROLE mg_qa_owner_reader; '+
  prepare()+exec()+'ROLLBACK;';
 const r=psql(sql);
 assert.equal(r.code,0,r.err.slice(0,1100));
 // At end of G23 fixture owner was revoked and reader may not see it.
 assert.equal(r.out,'');
});
test('04 substitute parameter for prohibited action does not elevate permission',()=>{
 const out=ok('BEGIN READ ONLY; SET LOCAL ROLE mg_qa_owner_reader; '+
  prepare('g30_negative')+exec('g30_negative','delete')+'ROLLBACK;');
 assert.equal(out,'');
});
test('05 G19 identity check SQL parses against real PostgreSQL catalog',()=>{
 const res=ok(IDENTITY_SQL+';');
 assert.match(res,/postgres/);
 assert.match(res,/\bf\b/); // pg text output for primary boolean false
});
test('06 forced RLS persists on OWNER and audit tables in PG17',()=>{
 const v=ok("SELECT string_agg(relname||':'||relrowsecurity::text||':'||relforcerowsecurity::text,',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mg_qa_owner_permissions' AND relname IN ('site_owner_bindings','owner_change_audit');");
 assert.equal(v,'owner_change_audit:true:true,site_owner_bindings:true:true');
});
test('07 anon/authenticated cannot read private OWNER',()=>{
 for(const role of ['anon','authenticated']){
  assert.equal(ok("SELECT has_table_privilege('"+role+
   "','mg_qa_owner_permissions.site_owner_bindings','SELECT');"),'f');
 }
});
test('08 restricted reader may SELECT memberships but not modify or audit',()=>{
 assert.equal(ok("SELECT has_column_privilege('mg_qa_owner_reader','mg_qa_owner_permissions.site_owner_bindings','subject','SELECT');"),'t');
 for(const p of ['INSERT','UPDATE','DELETE']){
  assert.equal(ok("SELECT has_table_privilege('mg_qa_owner_reader','mg_qa_owner_permissions.site_owner_bindings','"+p+"');"),'f');
 }
 assert.equal(ok("SELECT has_table_privilege('mg_qa_owner_reader','mg_qa_owner_permissions.owner_change_audit','SELECT');"),'f');
});
test('09 no SECURITY DEFINER function in private OWNER schema',()=>{
 assert.equal(ok("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON p.pronamespace=n.oid WHERE n.nspname='mg_qa_owner_permissions' AND p.prosecdef;"),'0');
});
test('10 G19 query uses four bound parameters and no interpolated client metadata',()=>{
 for(let i=1;i<=4;i++)assert.match(OWNER_SQL,new RegExp('\\$'+i+'\\b'));
 assert.match(OWNER_SQL,/AND active IS TRUE/);
 assert.match(OWNER_SQL,/AND revoked_at IS NULL/);
 assert.match(OWNER_SQL,/LIMIT 2/);
 assert.doesNotMatch(OWNER_SQL,/\b(?:user_metadata|service_role|DELETE|INSERT|UPDATE)\b/i);
});
test('11 expired, revoked and inactive rows remain hidden from real reader query',()=>{
 const out=ok("BEGIN READ ONLY; SET LOCAL ROLE mg_qa_owner_reader; "+
  "SELECT count(*) FROM mg_qa_owner_permissions.site_owner_bindings WHERE subject='"+U+"';ROLLBACK;");
 assert.equal(out,'0');
});
test('12 the library never claims Supabase reader integration or GO',()=>{
 const {createG19PrivateOwnerQaReader}=require('../server/g19-private-owner-qa-reader.cjs');
 const reader=createG19PrivateOwnerQaReader({
  scope:'G19_PRIVATE_QA_OWNER_CONTRACT_OFFLINE_ONLY',projectRef:QA_REF,
  pool:{connect:async()=>{throw Error('no real pool');}}
 });
 assert.equal(reader.readiness.privateOwnerStoreInstalled,false);
 assert.equal(reader.readiness.productionAuthorized,false);
 assert.equal(reader.readiness.sessionAndMfaAtomicWithBusinessCommit,false);
});
