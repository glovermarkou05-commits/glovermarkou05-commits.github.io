'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const {evaluateG28ExternalCustodyDesign:run,CONTROLS,QA}=
 require('../server/g28-external-custody-design-gate.cjs');
const create=()=>({
 version:1,scope:'G28_DOCUMENTATION_REVIEW_ONLY',projectRef:QA,
 architectureCandidate:'UNDECIDED',
 custodyPlaneId:'witness-organization',sourcePlaneId:'source-organization',
 signerPlaneId:'security-organization',auditPlaneId:'review-organization',
 controls:CONTROLS.map(id=>({id,
  reviewRequirement:'Documento por revisar independientemente: '+id+
   ', con decisión expresa de DBA y de Seguridad.',
  status:'DOCUMENTED_NOT_VERIFIED'})),
 reviewStatus:'DRAFT_FOR_INDEPENDENT_REVIEW',
 approvedSpendUSD:0,humanDecision:'NOT_AUTHORIZED'
});
function check(s,expectedCode){
 const r=run(s);
 assert.equal(r.productionAuthorized,false);
 assert.equal(r.qaMigrationAuthorized,false);
 assert.equal(r.v98RealPass,false);
 assert.equal(r.v67FormalPass,0);
 assert.equal(r.obs04Closed,false);
 assert.equal(r.designVerifiedByThirdParty,false);
 assert.equal(r.trueCDCConnected,false);
 assert.equal(r.externalWORMVerified,false);
 assert.equal(r.realRevocationAtomic,false);
 assert.equal(r.decision,'NO_GO');
 if(expectedCode)assert.equal(r.code,expectedCode);
 return r;
}
test('01 completed documentation ONLY ready for independent human review',()=>{
 const r=check(create(),'G28_DESIGN_CHECKLIST_COMPLETE_NOT_APPROVED');
 assert.equal(r.ok,true);assert.equal(r.documentationReviewReady,true);
 assert.equal(r.separatedProductionAuthority,false);assert.ok(Object.isFrozen(r));
});
test('02 missing requirement blocks readiness',()=>{
 const x=create();x.controls[0].status='UNRESOLVED';
 const r=check(x,'G28_BLOCKING_REQUIREMENTS_UNRESOLVED');
 assert.deepEqual(r.missing,['separateAdministrativeDomains']);
});
test('03 multiple unresolved items remain visible',()=>{
 const x=create();x.controls[2].status='UNRESOLVED';x.controls[17].status='UNRESOLVED';
 assert.deepEqual(check(x).missing,['committedEventSource','atomicPrecommitRevocationProof']);
});
test('04 self-assertion APPROVED is disallowed for individual control',()=>{
 const x=create();x.controls[5].status='APPROVED';
 check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('05 omissions from 18-item checklist fail',()=>{
 const x=create();x.controls.pop();check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('06 reordering controls fails',()=>{
 const x=create();[x.controls[0],x.controls[1]]=[x.controls[1],x.controls[0]];
 check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('07 duplicate control fails',()=>{
 const x=create();x.controls.push(x.controls[0]);
 check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('08 unknown external source proof field cannot be trusted',()=>{
 const x=create();x.sourceProof=true;
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('09 never accept credentials, tokens, TOTP in gate input',()=>{
 for(const k of ['serviceRoleKey','privateKey','jwt','totp']){
  const x=create();x[k]='sensitive';
  check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
 }
});
test('10 reject non-QA project ID',()=>{
 const x=create();x.projectRef='production';
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('11 humanDecision cannot be overridden by caller',()=>{
 const x=create();x.humanDecision='APPROVED';
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('12 paid spend cannot be implicitly approved',()=>{
 const x=create();x.approvedSpendUSD=1;
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('13 cannot use non-review stage',()=>{
 for(const scope of ['QA_DEPLOY','PRODUCTION','G28_REAL_CUSTODY']){
  const x=create();x.scope=scope;
  check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
 }
});
test('14 review status may not claim approval',()=>{
 const x=create();x.reviewStatus='SIGNED_OFF';
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('15 same signer/source administrative labels fail design',()=>{
 const x=create();x.signerPlaneId=x.sourcePlaneId;
 check(x,'G28_CONTROL_PLANES_NOT_SEPARATED_ON_PAPER');
});
test('16 custody and audit shared control plane fail',()=>{
 const x=create();x.auditPlaneId=x.custodyPlaneId;
 check(x,'G28_CONTROL_PLANES_NOT_SEPARATED_ON_PAPER');
});
test('17 unsafe tenant/control-plane ID fails',()=>{
 const x=create();x.sourcePlaneId='../../root';
 check(x,'G28_CONTROL_PLANES_NOT_SEPARATED_ON_PAPER');
});
test('18 naming candidate providers never asserts real WORM activation',()=>{
 for(const vendor of ['AWS_S3_OBJECT_LOCK_COMPLIANCE','GCP_BUCKET_LOCK']){
  const x=create();x.architectureCandidate=vendor;
  const r=check(x,'G28_DESIGN_CHECKLIST_COMPLETE_NOT_APPROVED');
  assert.equal(r.externalWORMVerified,false);
 }
});
test('19 unknown provider does not count as verified',()=>{
 const x=create();x.architectureCandidate='FREE_UNKNOWN_VENDOR';
 check(x,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('20 empty requirement narrative fails',()=>{
 const x=create();x.controls[2].reviewRequirement='done';
 check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('21 extra per-control privilege field fails',()=>{
 const x=create();x.controls[3].ownerApproved=true;
 check(x,'G28_CONTROL_MATRIX_INVALID');
});
test('22 null and array inputs fail closed',()=>{
 check(null,'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
 check([],'G28_UNTRUSTED_OR_MALFORMED_DESIGN');
});
test('23 missing items are immutable result data',()=>{
 const x=create();x.controls[4].status='UNRESOLVED';
 assert.ok(Object.isFrozen(check(x).missing));
});
test('24 no network, database, private keys or production privileges in gate',()=>{
 const s=readFileSync(resolve(__dirname,'../server/g28-external-custody-design-gate.cjs'),'utf8');
 assert.doesNotMatch(s,/require\(['"](?:node:https|node:net|pg|@supabase\/supabase-js)['"]\)/);
 assert.match(s,/productionAuthorized:false/);
 assert.match(s,/qaMigrationAuthorized:false/);
 assert.equal(CONTROLS.length,18);
});
