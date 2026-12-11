const {onCall,opts,db,cfg,oauth,folder,fail,user,admin,text,settings,ready,key,rate,audit}=require('./lib/context.cjs');
const {phase,eligibility,validChoice,matricula,normalizeEmail}=require('./policy.cjs');
const {randomUUID,randomBytes,createHash}=require('node:crypto');
const {google}=require('googleapis');
const {Readable}=require('node:stream');
const {pdfBuffer}=require('./lib/validation.cjs');
function driveClient(){const c=JSON.parse(oauth.value());const a=new google.auth.OAuth2(c.client_id,c.client_secret);a.setCredentials({refresh_token:c.refresh_token});return google.drive({version:'v3',auth:a});}
exports.submitDocument=onCall({...opts,secrets:[oauth],memory:'512MiB'},async r=>{
 ready();const u=user(r);await rate(u.uid,'upload',5,3600000);const m=matricula(r.data?.matricula),name=text(r.data?.name,160),raw=r.data?.pdf;
 if(!m||name.length<3)fail('invalid-argument','Dados invalidos.');
 let buf;try{buf=pdfBuffer(raw);}catch{fail('invalid-argument','Envie um PDF valido de ate 5 MB.');}
 const ref=db.doc(`electors/${m}`),link=db.doc(`accounts/${u.uid}`),attempt=randomUUID();
 await db.runTransaction(async t=>{const [cs,vs,ls]=await Promise.all([t.get(cfg),t.get(ref),t.get(link)]);const c=cs.data()||{},v=vs.data();if(!c.enabled||!c.reviewed||c.closed||!Number.isFinite(c.closesAt)||Date.now()>=c.closesAt)fail('failed-precondition','Inscricoes indisponiveis.');if(!v||normalizeEmail(v.email)!==normalizeEmail(u.token.email))fail('permission-denied','Matricula e conta nao constam juntas na lista eleitoral.');if(ls.exists&&ls.data().matricula!==m)fail('permission-denied','Conta ja vinculada.');if(v.uid&&v.uid!==u.uid)fail('permission-denied','Matricula ja vinculada.');if(v.voted||['approved','pending'].includes(v.status))fail('failed-precondition','Documento ja recebido.');if(v.status==='uploading'&&Date.now()-(v.uploadStarted||0)<300000)fail('failed-precondition','Envio em andamento.');t.set(link,{matricula:m});t.update(ref,{uid:u.uid,name,status:'uploading',attempt,uploadStarted:Date.now()});});
 let fileId,committed=false,drive;
 try{drive=driveClient();const response=await drive.files.create({requestBody:{name:`${m}-${attempt}.pdf`,parents:[folder.value()],mimeType:'application/pdf'},media:{mimeType:'application/pdf',body:Readable.from(buf)},fields:'id',supportsAllDrives:true,ignoreDefaultVisibility:true});fileId=response.data.id;if(!fileId)throw Error('upload');await db.runTransaction(async t=>{const v=(await t.get(ref)).data();if(v?.attempt!==attempt||v.status!=='uploading')fail('aborted','Envio substituido.');t.update(ref,{status:'pending',fileId});});committed=true;return {status:'pending'};}
 catch(e){if(!committed){if(fileId){try{await drive.files.delete({fileId,supportsAllDrives:true});}catch{}}try{await db.runTransaction(async t=>{const v=(await t.get(ref)).data();if(v?.attempt===attempt&&v.status==='uploading')t.update(ref,{status:'rejected'});});}catch{}}fail('internal','Nao foi possivel receber o PDF. Tente novamente.');}
});
