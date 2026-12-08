'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const root=resolve(__dirname,'..');
const m=JSON.parse(readFileSync(resolve(root,'qa/g32-qa-implementation-approval-hold.json'),'utf8'));
const sql=readFileSync(resolve(root,'qa/g32-ci-only-backend-identities.sql'),'utf8');
const doc=readFileSync(resolve(root,'docs/G32-BACKEND-IDENTITY-QA-HANDOFF-20261208.md'),'utf8');
test('01 exact QA project and snapshot mode never a migration',()=>{
 assert.equal(m.projectRef,'tbfhiqkivsoeuudlpkgi');
 assert.equal(m.schema,'MG_G32_QA_APPROVAL_HOLD_V1');
 assert.equal(m.mode,'REVIEW_ONLY_NO_DEPLOY');
 assert.equal(m.baseG31Run,48059339440);
 assert.equal(m.decision,'NO_GO');
});
test('02 eight security findings remain explicitly OPEN',()=>{
 assert.deepEqual(m.findings.map(x=>x.id),Array.from({length:8},(_,i)=>'G32-F0'+(i+1)));
 for(const f of m.findings){
  assert.equal(f.status,'OPEN');
  for(const k of ['description','evidence','closure'])assert.ok(f[k].length>=30,f.id+' '+k);
 }
 assert.ok(m.findings.some(x=>x.description.includes('arbitrary subject')));
});
test('03 all later hosted and release gates require independent authorization',()=>{
 assert.deepEqual(m.checkpoints.map(x=>x.id),['Q0','Q1','Q2','Q3','Q4','Q5','Q6']);
 for(const step of m.checkpoints.slice(1)){
  assert.equal(step.authorized,false,step.id);
  assert.equal(step.performed,false,step.id);
 }
 assert.equal(m.checkpoints[0].performed,true);
});
test('04 no new signed off migration, hosted Auth or cloud expense',()=>{
 for(const k of ['dbaApproved','securityApproved','privacyApproved',
  'qaDdlAuthorized','hostedAuthAuthorized','mergeAuthorized','productionAuthorized'])
  assert.equal(m.approvals[k],false,k);
 assert.equal(m.approvals.externalSpendAuthorizedUSD,0);
 assert.equal(m.formalV67Pass,0);
 assert.equal(m.obs04Closed,false);
 assert.equal(m.v98RealVerified,false);
});
test('05 SQL identities fixture has no real user data or external endpoints',()=>{
 assert.match(sql,/disposable PostgreSQL 17 ONLY/);
 assert.match(sql,/NOINHERIT NOBYPASSRLS/);
 assert.match(sql,/WITH INHERIT FALSE, SET TRUE/);
 assert.doesNotMatch(sql,/\bauth\.(users|sessions|mfa_factors)\b/i);
 assert.doesNotMatch(sql,/https?:\/\/|aws-|pooler\.supabase\.com/i);
 assert.doesNotMatch(sql,/\b(?:CREATE\s+SCHEMA|CREATE\s+TABLE|DROP\s+TABLE)\b/i);
});
test('06 G32 report clearly distinguishes vulnerability proof from release approval',()=>{
 for(const word of ['G32-F01','G32-F02','G32-F03','G32-F04','G32-F05','G32-F06','G32-F07','G32-F08','NO_GO','V67','OBS-04','V98','SECURITY DEFINER','QA'])
  assert.ok(doc.includes(word),word);
 assert.match(doc,/426\/426/);
 assert.match(doc,/sin JWT ni MFA/i);
 assert.match(doc,/no se aplic[oó] ninguna migraci[oó]n/i);
});
