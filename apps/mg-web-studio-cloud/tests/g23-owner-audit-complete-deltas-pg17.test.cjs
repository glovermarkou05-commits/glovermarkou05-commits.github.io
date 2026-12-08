'use strict';
// G23 disposable PG17 CI only; never connect to hosted Supabase.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
if(process.env.CI!=='true'||process.env.G20_DISPOSABLE_ONLY!=='1'||
 process.env.G21_DISPOSABLE_ONLY!=='1'||process.env.G23_DISPOSABLE_ONLY!=='1'||
 process.env.PGHOST!=='127.0.0.1'||process.env.PGPORT!=='5432'||
 process.env.PGDATABASE!=='postgres'||process.env.PGUSER!=='postgres'||
 process.env.PGPASSWORD!=='g20-ci-synthetic-admin-only')
 throw Error('G23_DISPOSABLE_ONLY_NO_HOSTED_DB');
for(const k of ['SUPABASE_URL','SUPABASE_DB_URL','DATABASE_URL',
 'SUPABASE_SERVICE_ROLE_KEY','SUPABASE_ACCESS_TOKEN','MG_AUTH_QA_URL'])
 if(process.env[k])throw Error('G23_HOSTED_PROJECT_VARIABLE_FORBIDDEN');

const T='mg_qa_owner_permissions.site_owner_bindings';
const A='mg_qa_owner_permissions.owner_change_audit';
const M='mg_qa_owner_maintainer';
const READER='mg_qa_owner_reader';
const USER='77777777-7777-4777-8777-777777777777';
const ORG='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SITE='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OLDUSER='99999999-9999-4999-8999-999999999999';
function query(sql,role='postgres'){
 const env={...process.env,PGUSER:role,PGSSLMODE:'disable',
  PGPASSWORD:role===M?'g21-ci-maintainer-synthetic-only':
   role===READER?'g20-ci-synthetic-reader-only':'g20-ci-synthetic-admin-only'};
 const x=spawnSync('psql',['-X','-w','-q','-A','-t','-v','ON_ERROR_STOP=1',
  '-c',sql],{env,encoding:'utf8',timeout:12000});
 if(x.error)throw Error('G23_PSQL_FAILED_TO_START');
 return {status:x.status,stdout:String(x.stdout||'').trim(),
  stderr:String(x.stderr||'').trim()};
}
const ok=(sql,role='postgres')=>{
 const x=query(sql,role);
 assert.equal(x.status,0,x.stderr.slice(0,900));
 return x.stdout;
};
const no=(sql,role=M)=>{
 const x=query(sql,role);
 assert.notEqual(x.status,0,'statement must fail');
 return x.stderr;
};
const eq=(sql,val,role='postgres')=>assert.equal(ok(sql,role),String(val));
const aLast=field=>"SELECT "+field+" FROM "+A+" WHERE subject='"+USER+
 "' ORDER BY change_id DESC LIMIT 1";
test('01 G23 migration adds exactly 9 missing audit fields to forced-RLS audit',()=>{
 const cols=['old_allowed_actions','new_allowed_actions','old_not_before',
  'new_not_before','old_not_after','new_not_after','old_subject',
  'old_organization_id','old_site_id'];
 const lookup=cols.map(x=>"'"+x+"'").join(',');
 eq("SELECT count(*) FROM information_schema.columns WHERE table_schema='mg_qa_owner_permissions' AND table_name='owner_change_audit' AND column_name IN ("+lookup+")",9);
 eq("SELECT relrowsecurity::text||'|'||relforcerowsecurity::text FROM pg_class WHERE oid='"+A+"'::regclass",'true|true');
 eq("SELECT prosecdef::text FROM pg_proc WHERE oid='mg_qa_owner_permissions.record_owner_change()'::regprocedure",'false');
});
test('02 historical G21 events remain intact, but cannot be backfilled with absent deltas',()=>{
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+OLDUSER+"'",4);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+OLDUSER+"' AND old_allowed_actions IS NULL AND new_allowed_actions IS NULL",4);
});
test('03 new OWNER INSERT preserves complete positive privilege, validity and identity snapshot',()=>{
 ok("INSERT INTO "+T+" (subject,organization_id,site_id,allowed_actions,active,not_before,not_after) VALUES ('"+USER+"','"+ORG+"','"+SITE+"',ARRAY['publish'],true,now()-interval '1 day',now()+interval '10 days')",M);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",1);
 eq(aLast("operation||'|'||new_active::text||'|'||array_to_string(new_allowed_actions,',')"),'INSERT|true|publish');
 eq(aLast("(old_allowed_actions IS NULL AND old_not_before IS NULL AND old_subject IS NULL)::text"),'true');
 eq(aLast("(new_not_before IS NOT NULL AND new_not_after IS NOT NULL AND old_organization_id IS NULL AND old_site_id IS NULL)::text"),'true');
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1,READER);
});
test('04 change allowed_actions records exact old and new privileges',()=>{
 ok("UPDATE "+T+" SET allowed_actions=ARRAY['members','billing'] WHERE subject='"+USER+"'",M);
 eq(aLast("operation||'|'||array_to_string(old_allowed_actions,',')||'|'||array_to_string(new_allowed_actions,',')"),
  'UPDATE|publish|members,billing');
 eq("SELECT array_to_string(allowed_actions,',') FROM "+T+" WHERE subject='"+USER+"'",'members,billing',READER);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",2);
});
test('05 change of validity start is audited and hides OWNER from reader',()=>{
 ok("UPDATE "+T+" SET not_before=now()+interval '1 day' WHERE subject='"+USER+"'",M);
 eq(aLast("(old_not_before < now() AND new_not_before > now() AND old_not_after IS NOT NULL)::text"),'true');
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,READER);
});
test('06 restored start/end dates each have before/after audit',()=>{
 ok("UPDATE "+T+" SET not_before=now()-interval '1 day', not_after=now()+interval '3 days' WHERE subject='"+USER+"'",M);
 eq(aLast("(old_not_before > now() AND new_not_before < now() AND new_not_after < old_not_after)::text"),'true');
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1,READER);
});
test('07 subject, organization and site identity cannot change via UPDATE',()=>{
 for(const [key,val] of [
  ['subject','88888888-8888-4888-8888-888888888888'],
  ['organization_id','33333333-3333-4333-8333-333333333333'],
  ['site_id','44444444-4444-4444-8444-444444444444']
 ]){
  const error=no("UPDATE "+T+" SET "+key+"='"+val+"' WHERE subject='"+USER+"'");
  assert.match(error,/G23_OWNER_IDENTITY_OR_CREATION_IMMUTABLE/);
 }
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",4);
});
test('08 created_at cannot change; identities in UPDATE are original values',()=>{
 assert.match(no("UPDATE "+T+" SET created_at=now()-interval '30 days' WHERE subject='"+USER+"'"),/G23_OWNER_IDENTITY_OR_CREATION_IMMUTABLE/);
 eq(aLast("(old_subject=subject AND old_organization_id=organization_id AND old_site_id=site_id)::text"),'true');
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",4);
});
test('09 role tampering is refused; constraints still reject unknown actions',()=>{
 no("UPDATE "+T+" SET \"role\"='ADMIN' WHERE subject='"+USER+"'");
 no("UPDATE "+T+" SET allowed_actions=ARRAY['delete'] WHERE subject='"+USER+"'");
 no("UPDATE "+T+" SET allowed_actions=ARRAY['billing','billing'] WHERE subject='"+USER+"'");
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",4);
});
test('10 rollback reverts both privilege change and delta audit',()=>{
 const before=ok("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'");
 ok('BEGIN; UPDATE '+T+" SET allowed_actions=ARRAY['publish'] WHERE subject='"+USER+"'; ROLLBACK;",M);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",before);
 eq("SELECT array_to_string(allowed_actions,',') FROM "+T+" WHERE subject='"+USER+"'",'members,billing',READER);
});
test('11 revocation records old/new status, actions and hides binding',()=>{
 ok("UPDATE "+T+" SET active=false,revoked_at=now() WHERE subject='"+USER+"'",M);
 eq(aLast("(old_active=true AND new_active=false AND old_revoked_at IS NULL AND new_revoked_at IS NOT NULL)::text"),'true');
 eq(aLast("(old_allowed_actions=new_allowed_actions AND old_not_before=new_not_before AND old_not_after=new_not_after)::text"),'true');
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,READER);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",5);
});
test('12 revoked binding rejects changes of actions, times or revoke timestamp',()=>{
 for(const part of [
  'active=true,revoked_at=NULL',
  "allowed_actions=ARRAY['publish']",
  "not_before=now()+interval '10 days'",
  "not_after=now()+interval '20 days'",
  'revoked_at=now()+interval \'1 day\''
 ]){
  assert.match(no("UPDATE "+T+" SET "+part+" WHERE subject='"+USER+"'"),/G23_REVOKED_OWNER_IMMUTABLE|G23_REVOKED_OWNER_CANNOT_REACTIVATE/);
 }
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",5);
});
test('13 revoked record remains visible to postgres but not the reader',()=>{
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",1);
 eq("SELECT count(*) FROM "+T+" WHERE subject='"+USER+"'",0,READER);
 eq("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'",5);
});
test('14 CI boundaries leave audit forgery risk explicitly unresolved',()=>{
 eq("SELECT has_table_privilege('"+M+"','"+A+"','INSERT')::text",'true');
 eq("SELECT has_table_privilege('"+M+"','"+A+"','UPDATE')::text",'false');
 eq("SELECT has_table_privilege('"+M+"','"+A+"','DELETE')::text",'false');
 for(const role of ['anon','authenticated','service_role',READER]){
  eq("SELECT has_table_privilege('"+role+"','"+A+"','SELECT')::text",'false');
 }
});
test('15 migration contains neither privilege widening nor security definer',()=>{
 const sql=fs.readFileSync(path.resolve(__dirname,'../qa/g23-owner-audit-complete-deltas-disposable.sql'),'utf8');
 const executable=sql.replace(/--[^\n]*/g,'');
 assert.match(sql,/NON-DEPLOYABLE/);
 assert.match(executable,/LANGUAGE plpgsql SECURITY INVOKER/);
 assert.doesNotMatch(executable,/SECURITY DEFINER|GRANT |CREATE ROLE |ALTER ROLE /);
 assert.doesNotMatch(executable,/\b(?:auth\.sessions|auth\.users|DROP TABLE)\b/i);
 assert.match(executable,/old_allowed_actions/);
 assert.match(executable,/NEW\.organization_id IS DISTINCT FROM OLD\.organization_id/);
});
test('16 forensic design remains incomplete without independent witness source and V98 transaction',()=>{
 const src=fs.readFileSync(path.resolve(__dirname,'../docs/G23-OWNER-AUDIT-DELTA-REVIEW-20261207.md'),'utf8');
 for(const value of ['NO_GO','DBA','V98','V67','OBS-G22-02','WORM','G22','Supabase QA']){
  assert.ok(src.includes(value),value);
 }
 const total=Number(ok("SELECT count(*) FROM "+A+" WHERE subject='"+USER+"'"));
 assert.equal(total,5);
});
