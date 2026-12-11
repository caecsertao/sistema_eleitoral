const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {defineSecret,defineString}=require('firebase-functions/params');
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {createHash}=require('node:crypto');
const {takeRate}=require('./validation.cjs');
const {allowed}=require('./access.cjs');
initializeApp();const db=getFirestore(),cfg=db.doc('config/election');
const emulator=process.env.FUNCTIONS_EMULATOR==='true';
const opts={region:'southamerica-east1',maxInstances:5,timeoutSeconds:60,enforceAppCheck:!emulator};
const oauth=defineSecret('DRIVE_OAUTH_JSON'),folder=defineString('DRIVE_FOLDER_ID');
const live=defineString('CAEC_REAL_ELECTION',{default:'disabled'}),ballotKey=defineString('CAEC_BALLOT_PUBLIC_KEY_B64',{default:''});
const fail=(code,msg)=>{throw new HttpsError(code,msg)};
function user(r){if(!r.auth||!r.auth.token.email_verified||!r.auth.token.email)fail('unauthenticated','Entre com uma conta Google verificada.');return r.auth;}
async function admin(r,op){const u=user(r);if(!allowed(u.token,op,emulator))fail('permission-denied','Permissao administrativa e MFA TOTP obrigatorios.');const current=await getAuth().getUser(u.uid);if(current.disabled||current.customClaims?.admin!==true||current.customClaims?.adminRole!==u.token.adminRole||(!emulator&&!(current.multiFactor?.enrolledFactors||[]).some(x=>x.factorId==='totp')))fail('permission-denied','Permissao revogada ou MFA indisponivel.');const validAfter=Date.parse(current.tokensValidAfterTime||'');if(Number.isFinite(validAfter)&&u.token.auth_time*1000<validAfter)fail('permission-denied','Entre novamente.');return u;}
function text(v,max){return typeof v==='string'&&v.trim().length<=max?v.trim():'';}
async function settings(){return (await cfg.get()).data()||{};}
function isLive(){return emulator||live.value()==='enabled-after-audit';}
function ready(){if(!isLive())fail('failed-precondition','Eleicao real bloqueada no servidor.');}
function key(){return Buffer.from(ballotKey.value(),'base64').toString('utf8');}
async function rate(uid,op,limit,ms){const id=createHash('sha256').update(uid+'|'+op).digest('hex'),ref=db.doc('rateLimits/'+id);await db.runTransaction(async t=>{const state=(await t.get(ref)).data(),next=takeRate(state,Date.now(),limit,ms);if(!next)fail('resource-exhausted','Muitas tentativas. Aguarde e tente novamente.');t.set(ref,next);});}
function audit(t,u,action,details={}){t.create(db.collection('adminAudit').doc(),{actor:u.uid,action,at:Date.now(),...details});}
module.exports={onCall,opts,db,cfg,oauth,folder,fail,user,admin,text,settings,ready,isLive,key,rate,audit};
