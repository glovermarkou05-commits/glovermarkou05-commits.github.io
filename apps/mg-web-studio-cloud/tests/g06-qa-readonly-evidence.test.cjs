'use strict';
// G06: checks the safety of a reproducible audit recipe; no database connection.
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const sql=readFileSync(resolve(__dirname,'../qa/g06-real-qa-readonly-preflight.sql'),'utf8');
const doc=readFileSync(resolve(__dirname,'../docs/G06-SUPABASE-AUTH-QA-READONLY-20261206.md'),'utf8');
const branch='qa/mg-g06-real-qa-readonly-preflight-20261206';
if(process.env.GITHUB_ACTIONS==='true' &&
  (process.env.GITHUB_REPOSITORY!=='glovermarkou05-commits/glovermarkou05-commits.github.io'||
   process.env.GITHUB_REF!=='refs/heads/'+branch))throw Error('G06_QA_BRANCH_REQUIRED');
const statements=sql
  .split('\n').filter(line=>!line.trim().startsWith('--')).join('\n')
  .split(';').map(s=>s.trim()).filter(Boolean);
test('01 project identifier is pinned to dedicated AUTH QA',()=>{
 assert.match(sql,/tbfhiqkivsoeuudlpkgi/);
 assert.match(doc,/MG WEB STUDIO AUTH QA/);
});
test('02 SQL file contains only SELECT statements, no operational changes',()=>{
 assert.ok(statements.length>=6);
 for(const stmt of statements)assert.match(stmt,/^SELECT\s/i);
});
test('03 only aggregate authentication data, never user rows',()=>{
 for(const source of ['auth.users','auth.sessions','auth.mfa_factors','auth.mfa_challenges'])
  assert.match(sql,new RegExp('count\\(\\*\\) FROM '+source.replace('.','\\.')));
 assert.doesNotMatch(sql,/SELECT\s+\*\s+FROM\s+auth\./i);
});
test('04 private schemas are audited via catalog and counts, not row export',()=>{
 assert.match(sql,/pg_class/);
 assert.match(sql,/pg_policy/);
 assert.match(sql,/information_schema\.column_privileges/);
 assert.match(sql,/count\(\*\) FROM mg_qa_mfa_receipts\.verified_mfa_events/);
});
test('05 audit records both project health and zero active Auth identities',()=>{
 assert.match(doc,/ACTIVE_HEALTHY/);
 assert.match(doc,/PostgreSQL \`17\.11\`/);
 assert.match(doc,/\`0\`/);
 assert.match(doc,/no se probó login real/i);
});
test('06 project data security and roles remain constrained',()=>{
 assert.match(doc,/FORCE RLS/);
 assert.match(doc,/sin SUPERUSER ni BYPASSRLS/i);
 assert.match(doc,/por columna/);
});
test('07 do not silently patch managed Supabase Auth tables',()=>{
 assert.match(doc,/No conceder lectura/);
 assert.match(doc,/sin añadir políticas a \`auth.sessions\`/);
});
test('08 real MFA and token/session revocation remain expressly unverified',()=>{
 assert.match(doc,/no se probó login real/i);
 assert.match(doc,/no se ha demostrado revalidación/i);
 assert.match(doc,/V67 formal 0\/32/);
});
test('09 QA-only, PR #7 draft, production NO_GO',()=>{
 assert.match(doc,/PR #7 DRAFT \/ NO MERGE/);
 assert.match(doc,/producción NO_GO/);
 assert.doesNotMatch(doc,/productionAuthorized:\s*true/i);
});
