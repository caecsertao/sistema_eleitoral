import React,{useState} from "react";
import {jsPDF} from "jspdf";
import {call} from "../api";
import {localTally,choiceLabel,percentage} from "../services/localTally";
import {downloadEncryptedBallots} from "../services/export";
export default function TallyPanel({panel,result,busy,run,onResult,onMessage,children}) {
 const [file,setFile]=useState(null);
 const c=panel.config, summary=panel.summary;
 const canCount=panel.role==="tally"&&c.closed&&summary&&summary.pending===0;
 function pdf(){
  const doc=new jsPDF();let y=24;
  const line=(s,size=12)=>{doc.setFontSize(size);for(const l of doc.splitTextToSize(s,178)){if(y>270){doc.addPage();y=24;}doc.text(l,16,y);y+=8;}};
  doc.setTextColor(18,34,145);line("ELEIÇÕES CAEC | Apuração",19);doc.setTextColor(30);
  line("Gestão 2027.1 a 2028.1");line("Resultado local para conferência da comissão.");
  line("Recebidos: "+(result.summary?.received??result.total));line("Aprovados: "+result.total);line("Recusados: "+(result.summary?.rejected??0));
  line("Votos válidos em chapas: "+(result.total-(result.counts.branco||0)-(result.counts.nulo||0)));
  y+=5;for(const [id,n] of Object.entries(result.counts))line(choiceLabel(id,result.slates)+": "+n+" ("+percentage(n,result.total)+")");
  y+=5;line("Percentuais sobre o total de cédulas aprovadas, incluindo brancos e nulos.",10);line("Impressão digital: "+result.keyFingerprint,9);
  doc.save("apuracao-caec.pdf");
 }
 return <section aria-label="Apuração eleitoral">
 <h2>Apuração</h2>
 {summary&&<div className="stats">{[["Recebidos",summary.received],["Aprovados",summary.approved],["Recusados",summary.rejected],["Pendentes",summary.pending]].map(([label,n])=><div key={label}><b>{n}</b><small>{label}</small></div>)}</div>}
 {!c.closed?<p className="fine">Disponível após encerramento definitivo.</p>:summary?.pending>0?<p className="fine">Conclua a análise dos votos pendentes antes da apuração.</p>:panel.role!=="tally"?<p className="fine">Cadastre um apurador na seção Comissão eleitoral. Ele poderá acessar a urna encerrada e apurar com a chave privada, sem ver os dados dos eleitores.</p>:<p className="fine">Selecione a chave privada da urna. A leitura e a descriptografia acontecem neste navegador; a chave não é enviada ao servidor.</p>}
 {canCount&&<><label>Chave privada da urna<input type="file" accept=".pem" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);onResult(null);}}/></label>
 <button className="primary" disabled={busy||!file} onClick={()=>run(async()=>{if(file.size>16000)throw Error("Arquivo de chave inválido.");const data=await call("adminResults");onResult(await localTally(data,await file.text()));setFile(null);onMessage("Apuração concluída neste navegador.");})}>Apurar votos</button>
 <button className="secondary" disabled={busy} onClick={()=>run(async()=>downloadEncryptedBallots(await call("adminResults")))}>Exportar urna criptografada</button></>}
 {result&&<div className="results"><h3>Resultado</h3>{Object.entries(result.counts).map(([id,n])=><div key={id}><span>{choiceLabel(id,result.slates)}</span><b>{n} · {percentage(n,result.total)}</b></div>)}<div><b>Total aprovado</b><b>{result.total}</b></div><div><b>Votos válidos em chapas</b><b>{result.total-(result.counts.branco||0)-(result.counts.nulo||0)}</b></div><p className="fine">Percentuais sobre todas as cédulas aprovadas, incluindo brancos e nulos.</p><button className="primary" disabled={busy} onClick={pdf}>Baixar resultado em PDF</button></div>}
 {children}
 </section>;
}
