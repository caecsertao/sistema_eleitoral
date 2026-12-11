import React,{useState} from "react";
import {call} from "../api";
const roles={coordinator:"Coordenador",reviewer:"Revisor de documentos",tally:"Apurador"};
export default function CommissionMembers({members,busy,run,onReload,onMessage}) {
 const [email,setEmail]=useState(""),[role,setRole]=useState("reviewer"),[invite,setInvite]=useState(null);
 const hex=b=>Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,"0")).join("");
 async function create(){
  const code=hex(crypto.getRandomValues(new Uint8Array(32)));
  const codeHash=hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code)));
  await call("adminInvite",{email:email.trim(),role,codeHash});
  setInvite({email:email.trim(),code});setEmail("");await onReload();onMessage("Convite criado. Compartilhe o código em particular.");
 }
 return <section aria-label="Membros da comissão"><h2>Comissão eleitoral</h2><p className="fine">Autorize um membro por e-mail. Ele cria a própria senha, confirma seu e-mail e usa o código de convite recebido em particular. O convite expira em 7 dias.</p>
 <form onSubmit={e=>{e.preventDefault();run(create);}}>
 <label>E-mail do membro<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/></label>
 <label>Função<select value={role} onChange={e=>setRole(e.target.value)} disabled={busy}><option value="reviewer">Revisor de documentos</option><option value="tally">Apurador</option></select></label>
 <button className="primary" disabled={busy||!email.trim()}>Cadastrar membro</button></form>
 {invite&&<section><p className="fine">Código de uso único para {invite.email}. Não publique este código.</p><input aria-label="Código de convite" readOnly value={invite.code}/><button className="secondary" disabled={busy} onClick={()=>run(async()=>{await navigator.clipboard.writeText(invite.code);onMessage("Código copiado.");})}>Copiar código</button><button className="link" onClick={()=>setInvite(null)}>Ocultar código</button></section>}
 {members.map(m=><article className="elector" key={m.email}><b>{m.email}</b><small>{roles[m.role]} | {m.state==="active"?"Ativo":"Convite pendente"}</small>{m.role!=="coordinator"&&<button className="link" disabled={busy} onClick={()=>{if(window.confirm("Revogar o acesso ou convite deste membro?"))run(async()=>{await call("adminRevoke",{email:m.email});await onReload();});}}>Revogar acesso</button>}</article>)}
 </section>;
}
