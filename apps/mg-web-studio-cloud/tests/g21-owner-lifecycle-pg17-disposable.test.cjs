'use strict';
// G21 - execute only on disposable CI PostgreSQL 17, never hosted Supabase.
const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
if(process.env.CI!=='true'||process.env.G21_DISPOSABLE_ONLY!=='1'||
 process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||
 process.env.PGDATABASE!=='postgres'||process.env.PGUSER!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G21_DISPOSABLE_ONLY_REFUSE_HOSTED_DATABASE');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G21_LIVE_CONNECTION_VARIABLE_FORBIDDEN');
const T='mg_qa_owner_permissions.site_owner_bindings';
const A='mg_qa_owner_permissions.owner_change_audit';
const M='mg_qa_owner_maintainer';
const USER='99999999-9999-4999-8999-999999999999';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const reader='mg_qa_owner_reader';
function psql(sql,role='postgres'){
 const env={...process.env,PGUSER:role,
  PGPASSWORD:role===M?'g21-ci-maintainer-synthetic-only':
   role===reader?'g20-ci-synthetic-reader-only':
   'g20-ci-synthetic-admin-only',PGSSLMODE:'disable'};
 const res=spawnSync('psql',['-X','-w','-q','-A','-t',
  '-v','ON_ERROR_STOP=1','-c',sql],{encoding:'utf8',env,timeout:12000});
 return{code:res.status,out:String(res.stdout||'').trim(),
  error:String(res.stderr||'').trim()};
}
function good(sql,role='postgres'){
 const r=psql(sql,role);
 assert.equal(r.code,0,'Expected SQL success: '+r.error);
 return r.out;
}
function fails(sql,role='postgres'){
 const r=psql(sql,role);
 assert.notEqual(r.code,0,'Expected SQL rejection: '+sql.slice(0,85));
 return r.error;
}
function eq(sql,val,role='postgres'){
 assert.equal(good(sql,role),String(val));
}
test('01 disposable PG17 only, non-bypass maintainer and audit table with forced RLS',()=>{
 assert.match(good('SHOW server_version'),/^17\./);
 eq("SELECT rolsuper::text||'|'||rolbypassrls::text||'|'||rolcanlogin::text FROM pg_roles WHERE rolname='"+M+"'",'false|false|true');
 eq("SELECT relrowsecurity::text||'|'||relforcerowsecurity::text FROM pg_class WHERE oid='"+A+"'::regclass",'true|true');
 eq("SELECT count(*) FROM pg_trigger WHERE tgrelid='"+T+"'::regclass AND NOT tgisinternal AND tgname='g21_owner_change'",1);
 eq("SELECT prosecdef::text FROM pg_proc WHERE oid='mg_qa_owner_permissions.record_owner_change()'::regprocedure",'false');
});
test('02 least privilege: user roles, reader and maintainer cannot read audit',()=>{
 for(const role of ['anon','authenticated','service_role',reader,M]){
  eq("SELECT has_table_privilege('"+role+"','"+A+"','SELECT')",'f');
  eq("SELECT has_table_privilege('"+role+"','"+A+"','UPDATE')",'f');
  eq("SELECT has_table_privilege('"+role+"','"+A+"','DELETE')",'f');
 }
 eq("SELECT has_table_privilege('"+M+"','"+A+"','INSERT')",'t');
 for(const role of ['anon','authenticated','service_role',reader]){
  eq("SELECT has_table_privilege('"+role+"','"+T+"','UPDATE')",'f');
  eq("SELECT has_table_privilege('"+role+"','"+T+"','INSERT')",'f');
 }
 eq("SELECT has_table_privilege('"+M+"','"+T+"','DELETE')",'f');
});
test('03 role cannot read or mutate audit, remove table or change privileged role',()=>{
 fails('SELECT * FROM '+A+' LIMIT 1',M);
 fails('DELETE FROM '+A,M);
 fails('UPDATE '+A+' SET database_actor=\'forged\'',M);
 fails('DELETE FROM '+T,M);
 fails('ALTER TABLE '+A+' DISABLE ROW LEVEL SECURITY',M);
 fails('SET ROLE postgres',M);
});
test('04 audit starts empty because G20 fixtures predate G21 trigger',()=>{
 eq('SELECT count(*) FROM '+A,0);
 eq('SELECT count(*) FROM '+T,5);
});
test('05 private maintainer grants synthetic OWNER and audit fires in same statement',()=>{
 const sql="INSERT INTO "+T+
  " (subject,organization_id,site_id,\"role\",allowed_actions,active,not_before) VALUES "+
  "('"+USER+"','"+ORG+"','"+SITE+"','OWNER',ARRAY['publish','members'],true,now()-interval '1 day')";
 good(sql,M);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",1);
 eq("SELECT operation||'|'||database_actor||'|'||new_active FROM "+A+" WHERE subject='"+USER+"'",'INSERT|'+M+'|true');
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1,reader);
});
test('06 suspended OWNER disappears from reader and inserts exactly 1 audit record',()=>{
 good("UPDATE "+T+" SET active=false WHERE subject='"+USER+"'",M);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,reader);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",2);
 eq("SELECT operation||'|'||old_active||'|'||new_active FROM "+A+" WHERE subject='"+USER+"' ORDER BY change_id DESC LIMIT 1",'UPDATE|true|false');
});
test('07 restoration before irrevocable revocation is audited',()=>{
 good("UPDATE "+T+" SET active=true WHERE subject='"+USER+"'",M);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1,reader);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",3);
});
test('08 ROLLBACK removes both OWNER update and its audit record together',()=>{
 const count=good("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'");
 good('BEGIN; UPDATE '+T+" SET active=false WHERE subject='"+USER+"'; ROLLBACK;",M);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",count);
 eq("SELECT active::text FROM "+T+" WHERE subject='"+USER+"'",'true');
});
test('09 revocation is audited, immediately hidden by forced RLS reader',()=>{
 good("UPDATE "+T+" SET active=false,revoked_at=now() WHERE subject='"+USER+"'",M);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,reader);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",4);
 eq("SELECT (new_revoked_at IS NOT NULL)::text FROM "+A+" WHERE subject='"+USER+"' ORDER BY change_id DESC LIMIT 1",'true');
});
test('10 revoked binding cannot be restored through UPDATE',()=>{
 fails("UPDATE "+T+" SET active=true,revoked_at=NULL WHERE subject='"+USER+"'",M);
 fails("UPDATE "+T+" SET revoked_at=NULL WHERE subject='"+USER+"'",M);
 fails("UPDATE "+T+" SET active=true WHERE subject='"+USER+"'",M);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",4);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,reader);
});
test('11 duplicate owner and invalid OWNER role or action fail with no audit',()=>{
 fails("INSERT INTO "+T+" (subject,organization_id,site_id,allowed_actions) VALUES ('"+USER+"','"+ORG+"','"+SITE+"',ARRAY['publish'])",M);
 const before=good('SELECT count(*) FROM '+A);
 fails("INSERT INTO "+T+" (subject,organization_id,site_id,\"role\",allowed_actions) VALUES ('88888888-8888-4888-8888-888888888888','"+ORG+"','"+SITE+"','ADMIN',ARRAY['publish'])",M);
 fails("INSERT INTO "+T+" (subject,organization_id,site_id,\"role\",allowed_actions) VALUES ('88888888-8888-4888-8888-888888888888','"+ORG+"','"+SITE+"','OWNER',ARRAY['remove_owner'])",M);
 eq('SELECT count(*) FROM '+A,before);
});
test('12 trigger and audit are not a tamper-proof independent source of truth',()=>{
 const text=fs.readFileSync(path.resolve(__dirname,
  '../qa/g21-owner-lifecycle-disposable-proposal.sql'),'utf8');
 assert.match(text,/DISPOSABLE-ONLY REVIEW PROPOSAL/);
 assert.match(text,/SECURITY INVOKER/);
 assert.doesNotMatch(text.replace(/--[^\n]*/g,''),/SECURITY DEFINER/);
 assert.match(text,/NOT tamper-proof/);
 assert.doesNotMatch(text,/GRANT DELETE/);
 assert.doesNotMatch(text,/ALTER TABLE auth\./);
 const doc=fs.readFileSync(path.resolve(__dirname,
  '../docs/G21-OWNER-LIFECYCLE-REVIEW-CHECKLIST-20261207.md'),'utf8');
 for(const term of ['NO_GO','V98','V67','DBA','auditoría',
 'revocación'])assert.match(doc,new RegExp(term,'i'));
});
