import React, { useState } from "react";
import { demo, call, supabase } from "../api";
import SlateEditor from "./SlateEditor";
import TallyPanel from "./TallyPanel";
import ParticipationList from "./ParticipationList";
import CommissionMembers from "./CommissionMembers";
import VoterApp from "../VoterApp";
export default function Admin({
  panel,
  result,
  busy,
  run,
  onReload,
  onResult,
  onMessage,
}) {
  const c = panel.config;
  const role = demo ? "coordinator" : panel.role;
  const localTime = (value, fallback) => value ? new Date(Date.parse(value) - 3*3600000).toISOString().slice(0,16) : fallback;
  const [fingerprint, setFingerprint] = useState(c.keyFingerprint || ""),
    [rows, setRows] = useState(""),
    [requireRoster, setRequireRoster] = useState(!!c.requireRoster),
    [memberDirty, setMemberDirty] = useState(false),
    [start, setStart] = useState(localTime(c.opensAt,"2026-12-17T08:00")),
    [end, setEnd] = useState(localTime(c.closesAt,"2026-12-17T21:00")),
    [blank, setBlank] = useState((c.choices||[]).includes("branco")),
    [nullVote, setNull] = useState((c.choices||[]).includes("nulo")),
    [reviewed, setReviewed] = useState(!!c.reviewed),
    [enable, setEnable] = useState(false),
    [testMode,setTestMode]=useState(!!c.testMode),
    [reopenEnd,setReopenEnd]=useState(localTime(c.closesAt,"")),
    [reason,setReason]=useState(""),
    [preview,setPreview]=useState("");
  const action = (name, data, refresh = true) =>
    run(async () => {
      if (demo) {
        onMessage("Operação apenas demonstrativa");
        return;
      }
      await call(name, data);
      if (refresh) await onReload();
    });
  if(role==="coordinator" && preview) {
    const phase=preview==="before"?"aguardando":preview==="after"?"fechada":"aberta";
    const page=preview==="ballot"?"ballot":preview==="receipt"?"receipt":"identity";
    return <><section aria-label="Controles da prévia"><h2>Prévia da eleição</h2><p className="fine">Configuração salva. Nenhum voto ou documento será enviado.</p><label>Tela<select value={preview} onChange={e=>setPreview(e.target.value)}><option value="before">Antes da votação</option><option value="identity">Identificação</option><option value="ballot">Votação</option><option value="receipt">Confirmação</option><option value="after">Após o encerramento</option></select></label><button className="secondary" onClick={()=>setPreview("")}>Voltar ao painel</button></section><div style={{border:"1px solid #ddd",marginTop:20}}><VoterApp key={preview} preview={{page,info:{...c,phase}}}/></div></>;
  }
  return (
    <>
      <h1>Painel eleitoral</h1>
      <div className="stats">
        <div>
          <b>{panel.electors.length}</b>
          <small>Eleitores cadastrados</small>
        </div>
        <div>
          <b>{panel.summary?.received ?? panel.electors.filter((v) => v.voted).length}</b>
          <small>Participações recebidas</small>
        </div>
        <div>
          <b>{panel.electors.filter((v) => v.status === "pending").length}</b>
          <small>Documentos pendentes</small>
        </div>
      </div>
      <button className="secondary" disabled={busy} onClick={onReload}>
        Atualizar painel
      </button>
      <section aria-label="Situação da eleição">
        <h2>Situação da eleição</h2>
        {role==="coordinator" && <button className="secondary" onClick={()=>setPreview("before")}>Visualizar como eleitor</button>}
        <p className="fine">{c.testMode?"Ambiente de teste":"Eleição oficial"} · {c.closed?c.finalized?"Apurada":"Encerrada":c.enabled?"Habilitada":"Em preparação"}</p>
        {role==="coordinator"&&c.closed&&!c.finalized&&c.conditionalVoting&&<>
          <p className="fine">Reabra apenas se permitido pelo edital. Os votos existentes serão preservados e o motivo ficará registrado.</p>
          <label>Novo encerramento<input type="datetime-local" value={reopenEnd} onChange={e=>setReopenEnd(e.target.value)} disabled={busy}/></label>
          <label>Motivo da reabertura<input value={reason} maxLength={500} onChange={e=>setReason(e.target.value)} disabled={busy}/></label>
          <button className="secondary" disabled={busy||reason.trim().length<5||!reopenEnd} onClick={()=>{if(window.confirm("Reabrir a votação, preservando os votos?"))action("adminReopen",{closesAt:Date.parse(reopenEnd+"-03:00"),reason:reason.trim()});}}>Reabrir eleição</button>
        </>}
        {role==="coordinator"&&!c.testMode&&c.closed&&c.finalized&&panel.electors.length===0&&(panel.summary?.received??0)===0&&<>
          <p className="fine">A eleição encerrada não possui participações. Arquive sua configuração e prepare uma nova eleição, mantendo chapas e comissão.</p>
          <button className="primary" disabled={busy} onClick={()=>{if(window.prompt("Digite CRIAR NOVA ELEICAO para arquivar a configuração anterior e preparar outra.")!=="CRIAR NOVA ELEICAO")return;run(async()=>{await call("adminNewElection",{confirmation:"CRIAR NOVA ELEICAO"});setReviewed(false);setEnable(false);setTestMode(false);setStart("2026-12-17T12:00");setEnd("2026-12-17T18:00");onResult(null);await onReload();onMessage("Nova eleição em preparação. Confira as datas e salve a configuração.");});}}>Criar nova eleição</button>
        </>}
        {role==="coordinator"&&c.testMode&&c.closed&&<>
          <p className="fine">Arquive os registros do teste e volte à preparação. A comissão, as chapas e a impressão digital atual serão mantidas. Os documentos do Drive não serão apagados.</p>
          <button className="secondary" disabled={busy||(!c.finalized&&((panel.summary?.received??0)>0))} onClick={()=>{if(window.prompt("Os registros do teste serão arquivados e removidos da urna ativa. Digite REINICIAR TESTE para continuar.")!=="REINICIAR TESTE")return;run(async()=>{await call("adminResetTest",{confirmation:"REINICIAR TESTE"});setReviewed(false);setEnable(false);setTestMode(false);setStart("2026-12-17T08:00");setEnd("2026-12-17T21:00");onResult(null);await onReload();onMessage("Teste arquivado. Confira o edital e configure a próxima eleição.");});}}>Arquivar teste e preparar nova eleição</button>
          {!c.finalized&&(panel.summary?.received??0)>0&&<p className="fine">Conclua a apuração do teste antes de arquivar.</p>}
        </>}
      </section>
      {role === "coordinator" && !c.enabled && !c.closed && (
        <>
          <SlateEditor config={c} busy={busy} run={run} onReload={onReload} onMessage={onMessage} onDirty={setMemberDirty} />
          <h2>Configuração eleitoral</h2>
          <label className="check"><input type="checkbox" checked={testMode} onChange={e=>setTestMode(e.target.checked)} disabled={busy}/> Modo de teste (não integra a eleição oficial)</label>
          <label className="check"><input type="checkbox" checked={requireRoster} onChange={e=>setRequireRoster(e.target.checked)}/> Exigir lista prévia de eleitores (opcional)</label>
          {requireRoster && <section><p className="fine">Uma matrícula e e-mail por linha, separados por vírgula. A comissão continua verificando o documento.</p><textarea rows="4" value={rows} onChange={e=>setRows(e.target.value)} placeholder="2026000000,estudante@exemplo.com"/><button className="secondary" disabled={busy||!rows.trim()} onClick={()=>action("adminImport",{rows:rows.trim().split(/\r?\n/).filter(Boolean).map(l=>{const [matricula,email]=l.split(",");return {matricula,email};})})}>Importar lista</button></section>}
          {!requireRoster&&<p className="fine">Sem cadastro prévio: a comissão confere o vínculo e a identidade conforme o fluxo eleitoral.</p>}
          <p className="fine">
            Horários sugeridos apenas para preenchimento. Confirme com o edital.
            Fuso de Alagoas (UTC−03:00).
          </p>
          <label>
            Impressão digital SHA-256 da chave pública
            <input
              required
              pattern="[a-f0-9]{64}"
              value={fingerprint}
              onChange={(e) => setFingerprint(e.target.value.trim())}
            />
          </label>
          <label>
            Abertura
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
          </label>
          <label>
            Encerramento
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={blank}
              onChange={(e) => setBlank(e.target.checked)}
            />{" "}
            Permitir voto em branco
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={nullVote}
              onChange={(e) => setNull(e.target.checked)}
            />{" "}
            Permitir voto nulo
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />{" "}
            Edital, privacidade e testes de homologação revisados
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={enable}
              onChange={(e) => setEnable(e.target.checked)}
            />{" "}
            Habilitar eleição e congelar configuração
          </label>
          <button
            className="primary"
            disabled={busy || memberDirty || (enable && !(c.slates ? c.slates.every(s=>s.members.length) : (c.members || []).length))}
            onClick={() =>
              run(async () => {
                if (demo) {
                  onMessage("Configuração demonstrativa");
                  return;
                }
                await call("adminConfigure", {
                  opensAt: Date.parse(start + "-03:00"),
                  closesAt: Date.parse(end + "-03:00"),
                  choices: [
                    ...(c.slates?.map(s=>s.id) || ["chapa"]),
                    ...(blank ? ["branco"] : []),
                    ...(nullVote ? ["nulo"] : []),
                  ],
                  reviewed,
                  testMode,
                  requireRoster,
                  enabled: enable,
                  keyFingerprint: fingerprint,
                });
                await onReload();
              })
            }
          >
            Salvar configuração
          </button>
        </>
      )}
      <h2>Documentos dos eleitores</h2>
      {c.conditionalVoting && <p className="fine">Confira o vínculo e a identidade no registro acadêmico oficial. Aprove ou recuse cada participação recebida. A escolha permanece criptografada e não aparece aqui. A análise pode continuar depois do encerramento da votação.</p>}
      {panel.electors.length === 0 && (
        <p className="muted">Nenhum eleitor cadastrado</p>
      )}
      {panel.electors.map((v) => (
        <article className="elector" key={v.matricula}>
          <b>{v.name || v.email}</b>
          <small>
            {v.matricula} | {v.status} {v.voted ? c.conditionalVoting ? "| Voto recebido" : "| Participou" : ""}
          </small>
          {v.fileId && !demo && (role==="coordinator"||role==="reviewer") && (
            <button type="button" className="link" disabled={busy} onClick={()=>{
              const tab=window.open("about:blank","_blank");
              if(tab){tab.opener=null;tab.document.title="Comprovante acadêmico";tab.document.body.textContent="Carregando comprovante...";}
              run(async()=>{
                let url;
                try {
                  const {data,error}=await supabase.auth.getSession();
                  if(error||!data.session)throw Error("Entre novamente na conta da comissão.");
                  const response=await fetch(import.meta.env.VITE_SUPABASE_URL+"/functions/v1/commission-document",{
                    method:"POST",cache:"no-store",headers:{"Content-Type":"application/json",apikey:import.meta.env.VITE_SUPABASE_ANON_KEY,Authorization:"Bearer "+data.session.access_token},
                    body:JSON.stringify({matricula:v.matricula})
                  });
                  if(!response.ok){const detail=await response.json().catch(()=>({}));throw Error(detail.error||"Não foi possível abrir o comprovante.");}
                  if(!response.headers.get("content-type")?.startsWith("application/pdf"))throw Error("Resposta inválida.");
                  const blob=await response.blob();
                  if(blob.size>5*1024*1024)throw Error("Comprovante excede o limite.");
                  url=URL.createObjectURL(blob);
                  if(tab&&!tab.closed)tab.location.replace(url);
                  else {
                    const link=document.createElement("a");
                    link.href=url;link.download="comprovante.pdf";link.click();
                  }
                  setTimeout(()=>URL.revokeObjectURL(url),60000);
                } catch(e){if(url)URL.revokeObjectURL(url);if(tab&&!tab.closed)tab.close();throw e;}
              });
            }}>Visualizar PDF</button>
          )}
          {(role === "reviewer" || (c.conditionalVoting && role === "coordinator")) && v.status === "pending" && (!c.conditionalVoting || v.voted) && (
            <div className="actions">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if(c.conditionalVoting) {
                    if(window.confirm("Confirma que conferiu a identidade e o vínculo no registro acadêmico oficial?")) action("adminReview",{matricula:v.matricula,approve:true,identityConfirmed:true});
                    return;
                  }
                  const code = window.prompt("Confira matrícula e vínculo no registro acadêmico oficial e confirme a identidade pessoalmente ou por canal institucional independente. Digite o código apresentado pelo eleitor identificado.");
                  if (!code) return;
                  run(async () => {
                    const {error} = await supabase.rpc("caec_confirm_voter",{p_matricula:v.matricula,p_code:code});
                    if (error) throw Error(error.message);
                    await onReload();
                  });
                }}
              >
                Aprovar
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  action("adminReview", {
                    matricula: v.matricula,
                    approve: false,
                  })
                }
              >
                Recusar
              </button>
            </div>
          )}
        </article>
      ))}
      {role==="coordinator" && <CommissionMembers members={panel.commission||[]} busy={busy} run={run} onReload={onReload} onMessage={onMessage}/>}
      <TallyPanel panel={panel} result={result} busy={busy} run={run} onResult={onResult} onMessage={onMessage}>
        {!demo && role==="coordinator" && <ParticipationList panel={panel} busy={busy} run={run}/>}
      </TallyPanel>
      {role === "coordinator" && c.enabled && !c.closed && (
        <button className="secondary" disabled={busy} onClick={()=>{if(window.confirm("Encerrar definitivamente a votação?"))action("adminClose",{});}}>Encerrar eleição</button>
      )}
    </>
  );
}
