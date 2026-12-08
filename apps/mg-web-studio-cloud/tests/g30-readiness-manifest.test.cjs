'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const snapshot=JSON.parse(fs.readFileSync(path.join(root,'qa/g30-readiness-gates.snapshot.json'),'utf8'));
const report=fs.readFileSync(path.join(root,'docs/G30-CONSOLIDATED-QA-READINESS-REVIEW-20261208.md'),'utf8');
const sql=fs.readFileSync(path.join(root,'qa/g30-owner-catalog-qa-readonly.sql'),'utf8');
const checks=['G30-A01','G30-A02','G30-A03','G30-A04','G30-A05',
 'G30-A06','G30-A07','G30-A08','G30-A09','G30-A10','G30-A11'];
test('01 exact G30 QA project and dated snapshot scope',()=>{
 assert.equal(snapshot.schema,'MG_G30_QA_READINESS_MANIFEST_V1');
 assert.equal(snapshot.projectRef,'tbfhiqkivsoeuudlpkgi');
 assert.equal(snapshot.asOf,'2026-12-08');
 assert.equal(snapshot.scope,'READ_ONLY_SNAPSHOT_AND_DISPOSABLE_PG17_REVIEW');
 assert.equal(snapshot.priorLabEvidence.actualHostedOwner,false);
});
test('02 all eleven real blockers have distinct IDs, owners and acceptance requirements',()=>{
 assert.deepEqual(snapshot.gates.map(x=>x.id),checks);
 for(const gate of snapshot.gates){
  assert.equal(gate.status,'OPEN');
  for(const [k,min] of [['title',8],['responsible',5],
    ['needs',25],['acceptance',25]]){
   assert.ok(typeof gate[k]==='string'&&gate[k].length>min,k+' '+gate.id);
  }
 }
});
test('03 hosted QA inventory is not mislabeled as a working OWNER backend',()=>{
 assert.equal(snapshot.observedQa.ownerSchemaInstalled,false);
 assert.equal(snapshot.observedQa.readerRoleInstalled,false);
 assert.equal(snapshot.observedQa.maintainerRoleInstalled,false);
 assert.equal(snapshot.observedQa.qaUsers,undefined);
 assert.equal(snapshot.observedQa.usersCount,1);
 assert.equal(snapshot.observedQa.verifiedTotpCount,1);
 assert.equal(snapshot.observedQa.sessionsCount,0);
 assert.equal(snapshot.observedQa.securityWarning,'auth_leaked_password_protection');
});
test('04 no G30 release approval, merge or external spend',()=>{
 assert.equal(snapshot.decisions.qaDdlAuthorized,false);
 assert.equal(snapshot.decisions.qaAuthChangesAuthorized,false);
 assert.equal(snapshot.decisions.mergeAuthorized,false);
 assert.equal(snapshot.decisions.externalPurchasesAuthorized,false);
 assert.equal(snapshot.decisions.productionAuthorized,false);
 assert.equal(snapshot.decisions.formalV67Pass,0);
 assert.equal(snapshot.decisions.decision,'NO_GO');
 assert.equal(snapshot.pullRequest.number,7);
 assert.equal(snapshot.pullRequest.draft,true);
 assert.equal(snapshot.pullRequest.merged,false);
});
test('05 read-only QA preflight cannot install, modify or read secrets',()=>{
 const active=sql.replace(/--[^\n]*/g,'').trim();
 assert.match(active,/^SELECT\b/i);
 assert.equal((active.match(/;/g)||[]).length,1);
 assert.doesNotMatch(active,/\b(?:CREATE|UPDATE|DELETE|INSERT|GRANT|REVOKE|ALTER|DROP|TRUNCATE|COPY|CALL|EXECUTE)\b/i);
 assert.doesNotMatch(active,/\bauth\.(?:users|mfa_factors|sessions)\b/i);
 assert.match(active,/pg_namespace/);
});
test('06 review report contains technical dependencies not a fictitious GO',()=>{
 for(const s of ['G30-A01','G30-A02','G30-A03','G30-A04','G30-A05',
 'G30-A06','G30-A07','G30-A08','G30-A09','G30-A10','G30-A11',
 'OBS-04','V67','NO_GO','PostgreSQL 17','OWNER','Supabase'])
  assert.ok(report.includes(s),s);
 assert.match(report,/G19/);
 assert.match(report,/388\/388/);
 assert.match(report,/falsa alarma/i);
});
