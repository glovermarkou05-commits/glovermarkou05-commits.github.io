/* G03_QA_CONNECTED_UI_ONLY: fetches loopback mock owner API; no real authentication. */
'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const statusLabel={PENDIENTE_QA:'Pendiente QA',EN_REVISION_QA:'En revisión QA',RESUELTO_QA:'Resuelto QA'};
 const reasons={MITIGATED:'Mitigado',FALSE_POSITIVE:'Falso positivo',CAPACITY_REVIEW:'Capacidad',MANUAL_HANDOFF:'Seguimiento manual'};
 let csrf='',list=[],selected=null,filterAll=[],busy=false;
 const say=s=>{$('feedback').textContent=String(s)};
 const create=(tag,text)=>{const el=document.createElement(tag);el.textContent=String(text);return el};
 async function query(url,init={}){
  const resp=await fetch(url,{credentials:'same-origin',cache:'no-store',...init});
  let data;try{data=await resp.json()}catch{throw Error('Respuesta de prueba inválida')}
  if(!resp.ok||!data.ok)throw Error(data.code||'QA_ACCESO_DENEGADO');
  return data;
 }
 async function ready(){
  try{const r=await query('/qa/csrf');csrf=r.csrfToken;
   if(typeof csrf!=='string'||csrf.length<40)throw Error('SIN_SESION_QA');
  }catch{csrf='';say('Acceso denegado: esta demostración requiere iniciar una sesión sintética desde el laboratorio. No es un inicio de sesión Supabase.');}
  $('export').disabled=!csrf;
  if(csrf)await refresh();
 }
 function stats(rows){
  $('total').textContent=String(rows.length);
  for(const [id,n] of [['pending','PENDIENTE_QA'],['review','EN_REVISION_QA'],['resolved','RESUELTO_QA']])
   $(id).textContent=String(rows.filter(r=>r.status===n).length);
 }
 function render(){
  const target=$('rows');target.replaceChildren();
  for(const row of list){
   const tr=document.createElement('tr');
   for(const v of [row.id,row.signal,row.severity,statusLabel[row.status]||'Desconocido'])tr.append(create('td',v));
   const td=document.createElement('td');const b=create('button','Ver detalle');
   b.type='button';b.dataset.key=row.windowIndex+':'+row.signal;
   td.append(b);tr.append(td);target.append(tr);
  }
  $('count').textContent=list.length+' incidente(s) ficticios de laboratorio';
 }
 async function refresh(){
  if(!csrf)return say('Sesión QA requerida');
  try{
   const all=await query('/qa/incidents?status=TODOS&signal=TODOS');filterAll=all.incidents;stats(filterAll);
   const qs=new URLSearchParams({status:$('filterStatus').value,signal:$('filterSignal').value});
   const r=await query('/qa/incidents?'+qs.toString());list=r.incidents;render();
   say('Datos QA leídos del PostgreSQL desechable mediante un adaptador MFA simulado. Sin alertas reales.');
  }catch(e){list=[];filterAll=[];render();stats([]);say('Acceso o lectura QA rechazada: '+e.message)}
 }
 function open(key){
  const row=list.find(r=>r.windowIndex+':'+r.signal===key);if(!row)return;
  selected={windowIndex:row.windowIndex,signal:row.signal,version:row.version,status:row.status};
  $('detailLabel').textContent=row.id+' · '+row.severity+' · '+(statusLabel[row.status]||'');
  const container=$('detailData');container.replaceChildren();
  for(const [k,v] of [['Señal',row.signal],['Estado',statusLabel[row.status]],['Versión',row.version],['Avisos','No enviados'],['Suplente','No designado']]){
   container.append(create('div',k+': '+v));
  }
  const isReview=row.status==='EN_REVISION_QA';
  $('resolutionRow').hidden=!isReview;
  $('act').textContent=row.status==='PENDIENTE_QA'?'Tomar en revisión QA':
   isReview?'Resolver en QA':'Reabrir en QA';
  $('detail').showModal();
 }
 async function change(){
  if(!selected||busy)return;
  busy=true;$('act').disabled=true;
  const {status,...id}=selected;
  const action=status==='PENDIENTE_QA'?'REVISAR':status==='EN_REVISION_QA'?'RESOLVER':'REABRIR';
  const resolutionCode=action==='RESOLVER'?$('resolution').value:null;
  try{
   const r=await query('/qa/actions',{
    method:'POST',headers:{'Content-Type':'application/json','X-G03-CSRF':csrf},
    body:JSON.stringify({...id,action,resolutionCode})});
   $('detail').close();say('Cambio registrado en PostgreSQL QA. Estado: '+r.incident.status+'. No es una resolución real.');
   await refresh();
  }catch(e){say('Cambio rechazado: '+e.message+'. Recarga los datos antes de intentar otra operación.');await refresh();}
  finally{busy=false;$('act').disabled=false;selected=null;}
 }
 $('rows').addEventListener('click',event=>{const el=event.target.closest('button[data-key]');if(el)open(el.dataset.key)});
 $('filterStatus').addEventListener('change',refresh);
 $('filterSignal').addEventListener('change',refresh);
 $('reload').addEventListener('click',refresh);
 $('close').addEventListener('click',()=>$('detail').close());
 $('act').addEventListener('click',change);
 $('export').addEventListener('click',()=>{
  if(!csrf)return;
  const text=JSON.stringify({schema:'G03_QA_ONLY_SANITIZED',production:false,formalV67Pass:0,
   noHumanAck:true,alertsNotSent:true,rows:filterAll.map(r=>({
    id:r.id,signal:r.signal,status:r.status,version:r.version,severity:r.severity
   }))},null,2);
  const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='G03_PG17_QA_PANEL.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 ready();
})();