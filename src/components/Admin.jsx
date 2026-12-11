import React, { useState } from "react";
import { demo, call, supabase } from "../api";
import SlateEditor from "./SlateEditor";
import { downloadEncryptedBallots } from "../services/export";
const labels = {
  chapa: "Emílio Baugart",
  branco: "Voto em branco",
  nulo: "Voto nulo",
};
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
    [enable, setEnable] = useState(false);
  const action = (name, data, refresh = true) =>
    run(async () => {
      if (demo) {
        onMessage("Operação apenas demonstrativa");
        return;
      }
      await call(name, data);
      if (refresh) await onReload();
    });
  return (
    <>
      <h1>Painel eleitoral</h1>
      <div className="stats">
        <div>
          <b>{panel.electors.length}</b>
          <small>Eleitores cadastrados</small>
        </div>
        <div>
          <b>{panel.electors.filter((v) => v.voted).length}</b>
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
      {role === "coordinator" && !c.enabled && !c.closed && (
        <>
          <SlateEditor config={c} busy={busy} run={run} onReload={onReload} onMessage={onMessage} onDirty={setMemberDirty} />
          <h2>Configuração eleitoral</h2>
          <label className="check"><input type="checkbox" checked={requireRoster} onChange={e=>setRequireRoster(e.target.checked)}/> Exigir lista prévia de eleitores (opcional)</label>
          {requireRoster && <section><p className="fine">Uma matrícula e e-mail por linha, separados por vírgula. A comissão continua verificando o documento.</p><textarea rows="4" value={rows} onChange={e=>setRows(e.target.value)} placeholder="2026000000,estudante@exemplo.com"/><button className="secondary" disabled={busy||!rows.trim()} onClick={()=>action("adminImport",{rows:rows.trim().split(/\r?\n/).filter(Boolean).map(l=>{const [matricula,email]=l.split(",");return {matricula,email};})})}>Importar lista</button></section>}
          {!requireRoster&&<p className="fine">Sem cadastro prévio: a comissão confere o vínculo e a identidade antes de liberar o voto.</p>}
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
          {v.fileId && (
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://drive.google.com/open?id=" +
                encodeURIComponent(v.fileId)
              }
            >
              Abrir PDF no Drive
            </a>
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
      <h2>Apuração</h2>
      <p className="fine">
        Apenas o responsável pela apuração pode consultar as cédulas
        criptografadas depois do encerramento definitivo pela coordenação.
      </p>
      {role === "coordinator" && c.enabled && !c.closed && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            if (window.confirm("Encerrar definitivamente a votação?"))
              action("adminClose", {});
          }}
        >
          Encerrar eleição
        </button>
      )}
      {(role === "tally" || demo) && (
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              if (demo) {
                onResult({
                  counts: { chapa: 0, branco: 0, nulo: 0 },
                  total: 0,
                });
                return;
              }
              downloadEncryptedBallots(await call("adminResults"));
              onMessage(
                "Cédulas criptografadas exportadas. Faça a apuração offline conforme o manual.",
              );
            })
          }
        >
          Exportar cédulas para apuração
        </button>
      )}
      {result && (
        <div className="results">
          {Object.entries(result.counts).map(([k, v]) => (
            <div key={k}>
              <span>{labels[k]}</span>
              <b>{v}</b>
            </div>
          ))}
          <div>
            <b>Total</b>
            <b>{result.total}</b>
          </div>
        </div>
      )}
    </>
  );
}
