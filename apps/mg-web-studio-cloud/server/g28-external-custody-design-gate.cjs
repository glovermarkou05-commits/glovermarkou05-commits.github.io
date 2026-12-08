'use strict';
// G28 documentation completeness only. No service calls, keys, privileged access.
// Caller assertions are NEVER proof of actual provider controls or production.
const QA='tbfhiqkivsoeuudlpkgi';
const CONTROLS=Object.freeze([
 'separateAdministrativeDomains','independentSignerAndNonExportableKey',
 'committedEventSource','transactionIdentityAndWatermark',
 'independentSourceReconciliation','durableIdempotentIngestion',
 'strictLatestAnchorAntiReplay','immutableRetentionWORM',
 'retentionAndDeletionPolicy','privacyMinimization',
 'accessLeastPrivilegeAndMFA','keyRotationAndRecovery',
 'failureContainmentAndQuarantine','disasterRecoveryDrill',
 'costAndQuotaReview','DBAAndSecurityDualApproval',
 'realAuthSessionAndOwnerGate','atomicPrecommitRevocationProof'
]);
const CANDIDATES=Object.freeze(['AWS_S3_OBJECT_LOCK_COMPLIANCE','GCP_BUCKET_LOCK','UNDECIDED']);
const REQUIRED=['version','scope','projectRef','architectureCandidate',
 'custodyPlaneId','sourcePlaneId','signerPlaneId','auditPlaneId','controls',
 'reviewStatus','approvedSpendUSD','humanDecision'];
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,k)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 (Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null)&&
 Object.keys(o).length===k.length&&k.every(i=>own(o,i));
const isName=s=>typeof s==='string'&&/^[a-z][a-z0-9-]{3,63}$/.test(s);
const common=()=>({
 designVerifiedByThirdParty:false,separatedProductionAuthority:false,
 trueCDCConnected:false,externalWORMVerified:false,
 realRevocationAtomic:false,v98RealPass:false,v67FormalPass:0,
 obs04Closed:false,qaMigrationAuthorized:false,
 productionAuthorized:false,decision:'NO_GO'
});
function deny(code,missing=[]){
 return Object.freeze({ok:false,code,missing:Object.freeze([...missing]),
 documentationReviewReady:false,...common()});
}
function reviewOnly(){
 return Object.freeze({ok:true,code:'G28_DESIGN_CHECKLIST_COMPLETE_NOT_APPROVED',
 missing:Object.freeze([]),documentationReviewReady:true,...common()});
}
function evaluateG28ExternalCustodyDesign(s){
 if(!exact(s,REQUIRED)||s.version!==1||
    s.scope!=='G28_DOCUMENTATION_REVIEW_ONLY'||s.projectRef!==QA||
    !CANDIDATES.includes(s.architectureCandidate)||
    !Number.isSafeInteger(s.approvedSpendUSD)||s.approvedSpendUSD!==0||
    s.humanDecision!=='NOT_AUTHORIZED'||
    s.reviewStatus!=='DRAFT_FOR_INDEPENDENT_REVIEW')
  return deny('G28_UNTRUSTED_OR_MALFORMED_DESIGN');
 const names=[s.custodyPlaneId,s.sourcePlaneId,s.signerPlaneId,s.auditPlaneId];
 if(!names.every(isName)||new Set(names).size!==4)
  return deny('G28_CONTROL_PLANES_NOT_SEPARATED_ON_PAPER');
 if(!Array.isArray(s.controls)||s.controls.length!==CONTROLS.length||
    !s.controls.every((x,i)=>exact(x,['id','reviewRequirement','status'])&&
      x.id===CONTROLS[i]&&typeof x.reviewRequirement==='string'&&
      x.reviewRequirement.length>=30&&x.reviewRequirement.length<=1200&&
      ['DOCUMENTED_NOT_VERIFIED','UNRESOLVED'].includes(x.status)))
  return deny('G28_CONTROL_MATRIX_INVALID');
 const missing=s.controls.filter(x=>x.status==='UNRESOLVED').map(x=>x.id);
 return missing.length?deny('G28_BLOCKING_REQUIREMENTS_UNRESOLVED',missing):reviewOnly();
}
module.exports={evaluateG28ExternalCustodyDesign,CONTROLS,QA};
