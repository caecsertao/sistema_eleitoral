const MAX_PDF=5*1024*1024;
function pdfBuffer(raw){
 if(typeof raw!=='string'||raw.length>Math.ceil(MAX_PDF/3)*4||raw.length%4!==0||!/^[A-Za-z0-9+/]*={0,2}$/.test(raw))throw Error('PDF invalido.');
 const b=Buffer.from(raw,'base64');
 if(b.length<20||b.length>MAX_PDF||b.toString('base64')!==raw||!/^%PDF-\d\.\d/.test(b.subarray(0,8).toString('ascii'))||! /%%EOF[\x00\t\n\f\r ]*$/.test(b.subarray(-1024).toString('latin1')))throw Error('Envie um PDF valido de ate 5 MB.');
 return b;
}
function takeRate(state,now,limit,windowMs){const start=state?.start;const count=state?.count;if(!Number.isFinite(start)||now-start>=windowMs||now<start)return {start:now,count:1};if(!Number.isSafeInteger(count)||count>=limit)return null;return {start,count:count+1};}
module.exports={pdfBuffer,takeRate};
