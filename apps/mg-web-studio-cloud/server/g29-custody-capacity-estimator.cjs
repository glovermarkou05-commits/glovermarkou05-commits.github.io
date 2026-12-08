'use strict';
// G29 capacity estimator: quantities only; no vendor prices or spend approval.
const exact=(x,k)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 (Object.getPrototypeOf(x)===Object.prototype||
 Object.getPrototypeOf(x)===null)&&Object.keys(x).length===k.length&&
 k.every(p=>Object.prototype.hasOwnProperty.call(x,p));
const KEYS=['scope','eventsPerDay','bytesPerEvent','retentionDays',
 'readRequestsPerMonth','replicationCopies'];
const fail=code=>Object.freeze({ok:false,code,
 pricesVerified:false,quoteAvailable:false,approvedSpendUSD:0,
 purchaseAuthorized:false,productionAuthorized:false,decision:'NO_GO'});
function estimateG29CustodyVolume(x){
 if(!exact(x,KEYS)||x.scope!=='G29_HYPOTHETICAL_SIZE_ONLY'||
  !Number.isSafeInteger(x.eventsPerDay)||x.eventsPerDay<0||
  x.eventsPerDay>10000000||
  !Number.isSafeInteger(x.bytesPerEvent)||x.bytesPerEvent<1||
  x.bytesPerEvent>1048576||
  !Number.isSafeInteger(x.retentionDays)||x.retentionDays<1||
  x.retentionDays>3650||
  !Number.isSafeInteger(x.readRequestsPerMonth)||x.readRequestsPerMonth<0||
  x.readRequestsPerMonth>100000000||
  !Number.isSafeInteger(x.replicationCopies)||x.replicationCopies<1||
  x.replicationCopies>5)
  return fail('G29_INVALID_OR_UNAPPROVED_SIZE_INPUT');
 const totalBytes=BigInt(x.eventsPerDay)*BigInt(x.bytesPerEvent)*
  BigInt(x.retentionDays)*BigInt(x.replicationCopies);
 const eventsPer30Days=BigInt(x.eventsPerDay)*30n;
 return Object.freeze({
  ok:true,code:'G29_CAPACITY_ONLY_NOT_A_PRICE_QUOTE',
  steadyStateRetainedGiB:Number(totalBytes)/1073741824,
  assumedMonthlyWriteRequests:Number(eventsPer30Days),
  assumedMonthlyReadRequests:x.readRequestsPerMonth,
  replications:x.replicationCopies,retentionDays:x.retentionDays,
  nominalEventsPerDay:x.eventsPerDay,
  excludesMetadataRetriesBackupsKMSAndEgress:true,
  pricesVerified:false,quoteAvailable:false,approvedSpendUSD:0,
  purchaseAuthorized:false,productionAuthorized:false,decision:'NO_GO'
 });
}
module.exports={estimateG29CustodyVolume};
