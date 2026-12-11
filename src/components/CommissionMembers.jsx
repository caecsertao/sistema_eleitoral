import React,{useState} from "react";
import {call,supabase} from "../api";
const roles={coordinator:"Coordenador",reviewer:"Revisor de documentos",tally:"Apurador"};
export default function CommissionMembers({members,busy,run,onReload,onMessage}) {
 const [email,setEmail]=useState(""),[role,setRole]=useState("reviewer"),[password,setPassword]=useState("");
 async function create(){
  if(!window.confirm("Confirma que este e-mail pertence ao membro autorizado? A conta será criada com acesso imediato."))return;
  const {data,error}=await supabase.functions.invoke("commission-create",{body:{email:email.trim(),password,role}});
  if(error){
   let message="Não foi possível cadastrar o membro.";
   try {const detail=await error.context.json();if(typeof detail.error==="string")message=detail.error;}catch{}
   throw Error(message);
  }
  if(!data?.ok)throw Error("Cadastro não confirmado.");
  setEmail("");setPassword("");await onReload();onMessage("Membro cadastrado. Repasse o e-mail e a senha inicial em particular.");
 }
 return <section aria-label="Membros da comissão"><h2>Comissão eleitoral</h2><p className="fine">Cadastre uma conta individual. O acesso é imediato, sem convite ou confirmação por e-mail. Confira a identidade do membro e repasse a senha inicial em particular.</p>
 <form onSubmit={e=>{e.preventDefault();run(create);}}>
 <label>E-mail do membro<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/></label>
 <label>Senha inicial<input type="password" minLength={12} maxLength={72} autoComplete="new-password" required value={password} onChange={e=>setPassword(e.target.value)} disabled={busy}/></label>
 <p className="fine">Use uma senha exclusiva de pelo menos 12 caracteres. O membro pode alterá-la ao entrar.</p>
 <label>Função<select value={role} onChange={e=>setRole(e.target.value)} disabled={busy}><option value="reviewer">Revisor de documentos</option><option value="tally">Apurador</option></select></label>
 <button className="primary" disabled={busy||!email.trim()||password.length<12}>Cadastrar membro</button></form>
 {members.map(m=><article className="elector" key={m.email}><b>{m.email}</b><small>{roles[m.role]} | {m.state==="active"?"Ativo":"Convite anterior pendente"}</small>{m.role!=="coordinator"&&<button className="link" disabled={busy} onClick={()=>{if(window.confirm("Revogar o acesso ou convite deste membro?"))run(async()=>{await call("adminRevoke",{email:m.email});await onReload();});}}>Revogar acesso</button>}</article>)}
 </section>;
}
