import React, { useEffect, useRef, useState } from "react";
import { call } from "../api";
import { readPortrait, cropPortrait, uploadPortrait, removePortraits } from "../services/photos";
import MemberPortrait from "./MemberPortrait";
const newMember = (m = {}) => ({ id: crypto.randomUUID(), name: m.name || "", role: m.role || "", photo: m.photo || "", blob: null, preview: "" });
function Crop({ file, onApply, onCancel }) {
  const [image, setImage] = useState(null), [error, setError] = useState("");
  const [zoom, setZoom] = useState(1), [x, setX] = useState(50), [y, setY] = useState(50);
  const [working, setWorking] = useState(false);
  const canvas = useRef(null);
  useEffect(() => {
    let live = true, bitmap;
    readPortrait(file).then((i) => { bitmap = i; if (live) setImage(i); else i.close(); }).catch((e) => { if (live) setError(e.message); });
    return () => { live = false; bitmap?.close(); };
  }, [file]);
  useEffect(() => {
    if (!image || !canvas.current) return;
    const ctx = canvas.current.getContext("2d"), side = Math.min(image.width, image.height) / zoom;
    ctx.fillStyle = "white"; ctx.fillRect(0, 0, 240, 240);
    ctx.drawImage(image, (image.width-side)*x/100, (image.height-side)*y/100, side, side, 0, 0, 240, 240);
  }, [image, zoom, x, y]);
  return <section className="crop-editor" aria-label="Ajustar fotografia">
    <h3>Ajustar fotografia</h3>
    {error && <p role="alert" className="member-error">{error}</p>}
    <canvas ref={canvas} width="240" height="240" aria-label="Prévia do recorte" />
    <label>Zoom<input type="range" min="1" max="3" step="0.05" value={zoom} onChange={e=>setZoom(+e.target.value)} /></label>
    <label>Posição horizontal<input type="range" min="0" max="100" value={x} onChange={e=>setX(+e.target.value)} /></label>
    <label>Posição vertical<input type="range" min="0" max="100" value={y} onChange={e=>setY(+e.target.value)} /></label>
    <div className="editor-actions"><button type="button" className="secondary" disabled={working} onClick={onCancel}>Cancelar</button><button type="button" className="primary" disabled={!image || working || !!error} onClick={async()=>{setWorking(true);try{onApply(await cropPortrait(image,zoom,x,y));}catch(e){setError(e.message);setWorking(false);}}}>Usar fotografia</button></div>
  </section>;
}
export default function MemberEditor({ members, busy, run, onReload, onMessage, onDirty, persist = true, slateName = "Emílio Baugart", onPublish }) {
  const [list, setList] = useState(()=>members.map(newMember)), [base, setBase] = useState(members);
  const [errors,setErrors] = useState({}), [crop,setCrop] = useState(null), [preview,setPreview] = useState(false), [consent,setConsent] = useState(false), [dirty,setDirty] = useState(false);
  const drag = useRef(null), urls = useRef(new Set());
  useEffect(()=>{const collected=urls.current;return ()=>{for(const u of collected) URL.revokeObjectURL(u);};},[]);
  function changed(next) { setList(next); setDirty(true); onDirty(true); }
  function patch(id, data) { changed(list.map(m=>m.id===id?{...m,...data}:m)); setErrors(old=>({...old,[id]:undefined})); }
  function move(from,to) { if(!Number.isInteger(from) || from<0 || to<0 || from===to || to>=list.length) return; const next=[...list]; next.splice(to,0,next.splice(from,1)[0]); changed(next); }
  function reset() {setList(members.map(newMember)); setBase(members);setErrors({});setDirty(false);onDirty(false);setConsent(false);setCrop(null);}
  function publish() {
    const invalid={};
    for(const m of list){const e={};if(!m.name.trim())e.name="Informe o nome completo.";if(!m.role.trim())e.role="Informe o cargo.";if(Object.keys(e).length)invalid[m.id]=e;}
    setErrors(invalid);
    if(!list.length || Object.keys(invalid).length || (list.some(m=>m.blob)&&!consent))return;
    run(async()=>{
      const photos=[];
        for(const m of list){const photo=m.blob&&persist?await uploadPortrait(m.blob):m.photo;photos.push({name:m.name.trim(),role:m.role.trim(),photo});}
        // Do not delete uploads if RPC response is lost; publication may have committed.
        if(persist) { if(onPublish) await onPublish(photos,base); else await call("adminSaveMembers",{members:photos,expectedMembers:base}); }
      const removed=base.map(m=>m.photo).filter(p=>p&&!photos.some(m=>m.photo===p));
      setBase(photos);setList(photos.map(newMember));setDirty(false);onDirty(false);setConsent(false);setErrors({});
      let warning="";
      if(persist){try{await removePortraits(removed);}catch{warning=" Algumas imagens antigas precisam ser removidas no Storage.";}await onReload();}
      onMessage("Composição publicada com sucesso."+warning);
    });
  }
  const pendingPhoto=list.some(m=>m.blob);
  const comparable = (items) => JSON.stringify(items.map(({name,role,photo})=>[name,role,photo||""]));
  const conflicts=comparable(base)!==comparable(members)&&persist;
  return <section className="member-editor" aria-label="Editor de integrantes">
    <div className="member-heading"><div><h2>Integrantes da chapa</h2><p className="fine">{slateName} <span className="member-count">{list.length} {list.length===1?"integrante":"integrantes"}</span></p></div><button type="button" className="link" onClick={()=>setPreview(!preview)}>{preview?"Fechar prévia":"Prévia da chapa"}</button></div>
    <p className="fine">Nome e cargo são obrigatórios. A fotografia é opcional. Defina a ordem usando as setas ou arraste os integrantes.</p>
    {!list.length&&<p className="member-empty">Nenhum integrante cadastrado. Adicione o primeiro integrante para publicar a composição.</p>}
    {list.map((m,i)=><article key={m.id} className="member-row" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)move(drag.current,i);drag.current=null;}}>
      <div className="member-order"><button type="button" className="drag-grip" draggable={!busy} onDragStart={e=>{drag.current=i;e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",String(i));}} aria-label={`Arrastar integrante ${i+1}`}>⠿</button><span>{String(i+1).padStart(2,"0")}</span></div>
      <div className="member-image"><div className="portrait"><MemberPortrait member={m} preview={m.preview}/></div><label className="photo-picker">{m.photo||m.blob?"Trocar foto":"Adicionar foto"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)setCrop({id:m.id,file:f});}}/></label>{(m.photo||m.blob)&&<button type="button" className="link" disabled={busy} onClick={()=>patch(m.id,{photo:"",blob:null,preview:""})}>Retirar foto</button>}</div>
      <div className="member-fields"><label>Nome completo<input maxLength={120} value={m.name} disabled={busy} onChange={e=>patch(m.id,{name:e.target.value})} aria-invalid={!!errors[m.id]?.name} placeholder="Nome do integrante"/></label>{errors[m.id]?.name&&<small className="member-error" role="alert">{errors[m.id].name}</small>}<label>Cargo<input maxLength={100} value={m.role} disabled={busy} onChange={e=>patch(m.id,{role:e.target.value})} aria-invalid={!!errors[m.id]?.role} placeholder="Cargo na chapa"/></label>{errors[m.id]?.role&&<small className="member-error" role="alert">{errors[m.id].role}</small>}
      <div className="member-tools"><button type="button" disabled={busy||i===0} onClick={()=>move(i,i-1)} aria-label={`Subir integrante ${i+1}`}>↑</button><button type="button" disabled={busy||i===list.length-1} onClick={()=>move(i,i+1)} aria-label={`Descer integrante ${i+1}`}>↓</button><button type="button" className="remove-member" disabled={busy} onClick={()=>changed(list.filter(x=>x.id!==m.id))}>Remover</button></div></div>
    </article>)}
    <button type="button" className="secondary add-member" disabled={busy||list.length>=100} onClick={()=>changed([...list,newMember()])}>＋ Adicionar integrante</button>
    {crop&&<Crop key={crop.id} file={crop.file} onCancel={()=>setCrop(null)} onApply={blob=>{const url=URL.createObjectURL(blob);urls.current.add(url);patch(crop.id,{blob,preview:url});setConsent(false);setCrop(null);}}/>}
    {preview&&<div className="member-preview"><span className="meta">Prévia da chapa</span><h3>{slateName}</h3><div className="members">{list.map(m=><article key={m.id}><div className="portrait"><MemberPortrait member={m} preview={m.preview}/></div><b>{m.name||"Nome do integrante"}</b><small>{m.role||"Cargo"}</small></article>)}</div></div>}
    {pendingPhoto&&<label className="check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />Confirmo que tenho autorização para publicar as fotografias. Elas ficarão públicas após o envio.</label>}
    {conflicts&&<p role="alert" className="member-error">A composição foi alterada em outra sessão. Recarregue os dados antes de publicar.</p>}
    <div className="editor-actions"><button type="button" className="secondary" disabled={busy||(!dirty&&!conflicts)} onClick={reset}>Descartar alterações</button><button type="button" className="primary" disabled={busy||!list.length||conflicts||!!crop||(pendingPhoto&&!consent)||!dirty} onClick={publish}>Publicar composição</button></div>
    <p className="fine">{dirty?"Alterações ainda não publicadas.":"Nenhuma alteração pendente."} Publicar a composição não abre a votação.</p>
  </section>;
}
