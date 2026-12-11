import React, {useState} from "react";
import {call} from "../api";
import MemberEditor from "./MemberEditor";
export default function SlateEditor({config,busy,run,onReload,onMessage,onDirty}) {
  const slates=config.slates || [{id:"chapa",name:"Emílio Baugart",members:config.members||[]}];
  const [selected,setSelected]=useState("chapa"), [name,setName]=useState(""),[editing,setEditing]=useState(false),[dirty,setDirty]=useState(false);
  const current=slates.find(s=>s.id===selected)||slates[0];
  function changeDirty(value){setDirty(value);onDirty(value||editing);}
  async function save(next){await call("adminSaveSlates",{expectedSlates:config.slates||null,slates:next});await onReload();}
  function startEdit(){setName(current.name);setEditing(true);onDirty(true);}
  function cancel(){setEditing(false);onDirty(dirty);}
  function rename(){run(async()=>{await save(slates.map(s=>s.id===current.id?{...s,name:name.trim()}:s));cancel();onMessage("Nome atualizado.");});}
  function add(){run(async()=>{const id="chapa-"+crypto.randomUUID();let n=slates.length+1;while(slates.some(s=>s.name==="Chapa "+n))n++;await save([...slates,{id,name:"Chapa "+n,members:[]}]);setSelected(id);setName("Chapa "+n);setEditing(true);onDirty(true);});}
  function remove(){if(!window.confirm("Remover esta chapa e sua composição?"))return;run(async()=>{const next=slates.filter(s=>s.id!==current.id);await save(next);setSelected(next[0].id);onMessage("Chapa removida. Fotos anteriormente públicas podem precisar de limpeza no Storage.");});}
  return <section aria-label="Cadastro de chapas">
    <h2>Chapas</h2>
    <p className="fine">Cadastre e altere os nomes e integrantes antes de habilitar a votação.</p>
    <label>Selecionar chapa<select value={current.id} disabled={busy||dirty||editing} onChange={e=>setSelected(e.target.value)}>{slates.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    {editing?<><label>Nome da chapa<input maxLength={100} value={name} onChange={e=>setName(e.target.value)} disabled={busy}/></label><div className="editor-actions"><button className="secondary" onClick={cancel} disabled={busy}>Cancelar</button><button className="primary" onClick={rename} disabled={busy||!name.trim()}>Salvar nome</button></div></>:<div className="editor-actions"><button className="secondary" disabled={busy||dirty} onClick={startEdit}>Alterar nome</button><button className="secondary" disabled={busy||dirty||slates.length>=20} onClick={add}>＋ Nova chapa</button></div>}
    {!editing&&slates.length>1&&<button className="link" disabled={busy||dirty} onClick={remove}>Remover chapa selecionada</button>}
    {!editing&&<MemberEditor key={current.id} members={current.members} slateName={current.name} busy={busy} run={run} onReload={()=>{}} onMessage={onMessage} onDirty={changeDirty} onPublish={async(photos,base)=>{const comparable=items=>JSON.stringify(items.map(m=>[m.name,m.role,m.photo||""]));if(comparable(base)!==comparable(current.members))throw Error("A composição mudou. Atualize o painel.");await save(slates.map(s=>s.id===current.id?{...s,members:photos}:s));}}/>}
  </section>;
}
