import React,{useState} from "react";
import {jsPDF} from "jspdf";
import {call} from "../api";
import {participationRows} from "../services/participation";
export default function ParticipationList({panel,busy,run}){
 const [show,setShow]=useState(false);
 const rows=participationRows(panel.electors,panel.config);
 const counted=rows.filter(v=>v.status==="Contabilizado").length;
 async function exportPdf(){
  const fresh=await call("adminList");
  if(fresh.role!=="coordinator")throw Error("Acesso restrito.");
  const list=participationRows(fresh.electors,fresh.config),n=list.filter(v=>v.status==="Contabilizado").length;
  const doc=new jsPDF();
  let y=0;
  function heading(){
   doc.setTextColor(22,33,130);doc.setFontSize(17);doc.text("ELEIÇÕES CAEC",16,20);
   doc.setFontSize(13);doc.text("Lista de votantes",16,29);doc.setTextColor(50);doc.setFontSize(10);
   doc.text(fresh.config.testMode?"AMBIENTE DE TESTE — Uso restrito":"Gestão 2027.1 a 2028.1 — Uso restrito",16,36);
   doc.text("Total: "+list.length+" | Contabilizados: "+n+" | Não contabilizados: "+(list.length-n),16,43);
   doc.text("Emitido em "+new Date().toLocaleString("pt-BR",{timeZone:"America/Maceio"}),16,49);
   doc.setFillColor(235,236,242);doc.rect(16,54,178,9,"F");
   doc.setFontSize(10);doc.text("Matrícula",19,60);doc.text("Situação",79,60);y=70;
  }
  heading();
  for(const row of list){
   if(y>270){doc.addPage();heading();}
   doc.setFontSize(10);doc.text(row.matricula,19,y);doc.text(row.status,79,y);y+=5;
   if(row.detail){doc.setFontSize(9);doc.text(row.detail,79,y);y+=5;}
   doc.setDrawColor(224);doc.line(16,y,194,y);y+=6;
  }
  if(!list.length)doc.text("Nenhum voto recebido.",19,y);
  for(let page=1;page<=doc.getNumberOfPages();page++){doc.setPage(page);doc.setFontSize(8);doc.text("Não contém a escolha do eleitor.",16,286);doc.text(page+" / "+doc.getNumberOfPages(),194,286,{align:"right"});}
  doc.save("lista-votantes-caec"+(fresh.config.testMode?"-teste":"")+".pdf");
 }
 return <section aria-label="Lista de votantes">
  <h3>Lista de votantes</h3>
  <p className="fine">Somente matrículas de quem enviou voto. A escolha permanece secreta. Antes da apuração, votos aprovados ainda aguardam contabilização.</p>
  <div className="stats">{[["Votantes",rows.length],["Contabilizados",counted],["Não contabilizados",rows.length-counted]].map(([label,n])=><div key={label}><b>{n}</b><small>{label}</small></div>)}</div>
  <button type="button" className="secondary" onClick={()=>setShow(s=>!s)}>{show?"Ocultar lista":"Exibir lista por matrícula"}</button>
  {show&&<table style={{width:"100%",textAlign:"left",fontSize:"0.9rem"}}><thead><tr><th scope="col">Matrícula</th><th scope="col">Situação</th></tr></thead><tbody>{rows.map(v=><tr key={v.matricula}><td style={{padding:"8px 0",borderBottom:"1px solid #ddd"}}>{v.matricula}</td><td style={{padding:"8px 0",borderBottom:"1px solid #ddd"}}>{v.status}{v.detail&&<div className="fine">{v.detail}</div>}</td></tr>)}</tbody></table>}
  <button type="button" className="primary" disabled={busy} onClick={()=>run(exportPdf)}>Baixar lista de votantes em PDF</button>
 </section>;
}
