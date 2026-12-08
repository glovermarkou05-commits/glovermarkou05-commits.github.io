'use strict';
// G24 mapper: strict conversion of synthetic G23 PostgreSQL audit rows to
// canonical v2 evidence. It is NOT a trusted-source integration.
const {E}=require('../server/g24-owner-full-delta-witness.cjs');
const KEYS=E.filter(k=>k!=='ordinal');
const ID=['subject','organizationId','siteId','actor','operation',
 'previousSubject','previousOrganizationId','previousSiteId'];
const B=['previousActive','currentActive'];
const A=['previousActions','currentActions'];
const N=['changeId','previousNotBeforeUs','currentNotBeforeUs',
 'previousNotAfterUs','currentNotAfterUs','previousRevokedUs',
 'currentRevokedUs','observedAtUs'];
const has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const exact=(o,ks)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.getPrototypeOf(o)===Object.prototype&&
 Object.keys(o).length===ks.length&&ks.every(k=>has(o,k));
function normalizeRow(row){
 if(!exact(row,KEYS))throw Error('G24_AUDIT_ROW_SCHEMA_INCOMPLETE');
 const o={};
 for(const k of ID){
  if(!(row[k]===null||typeof row[k]==='string'))
   throw Error('G24_AUDIT_ROW_BAD_TEXT');
  o[k]=row[k];
 }
 for(const k of B){
  if(!(row[k]===null||typeof row[k]==='boolean'))
   throw Error('G24_AUDIT_ROW_BAD_BOOLEAN');
  o[k]=row[k];
 }
 for(const k of A){
  const value=row[k];
  if(value!==null&&(!Array.isArray(value)||value.length<1||
      value.length>3||!value.every(x=>typeof x==='string')||
      new Set(value).size!==value.length))
   throw Error('G24_AUDIT_ROW_INVALID_ACTIONS');
  o[k]=value===null?null:[...value].sort();
 }
 for(const k of N){
  const value=row[k];
  if(value!==null&&(typeof value!=='string'||!/^[1-9][0-9]{0,15}$/.test(value)||
   !Number.isSafeInteger(Number(value))))
   throw Error('G24_AUDIT_ROW_INVALID_INTEGER');
  o[k]=value===null?null:Number(value);
 }
 return Object.freeze(o);
}
function mapG23DisposableAuditRows(rows){
 if(!Array.isArray(rows)||rows.length<1||rows.length>500)
  throw Error('G24_AUDIT_BATCH_REQUIRED');
 const clean=rows.map(normalizeRow);
 let prev=0;
 for(const x of clean){
  if(!Number.isSafeInteger(x.changeId)||x.changeId<=prev)
   throw Error('G24_AUDIT_CHANGE_SEQUENCE_INVALID');
  prev=x.changeId;
 }
 return Object.freeze(clean.map((x,i)=>Object.freeze(
  Object.fromEntries(E.map(k=>[k,k==='ordinal'?i+1:x[k]]))
 )));
}
module.exports={mapG23DisposableAuditRows,KEYS};
