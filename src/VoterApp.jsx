import React, { useEffect, useState } from "react";
import { demo, call, readPdf } from "./api";
import { voterCall, hasVoterSession, clearVoterSession } from "./services/voterSession";
import Captcha from "./components/Captcha";
import { downloadReceipt } from "./receipt";
import "./style.css";
import MemberPortrait from "./components/MemberPortrait";
const labels = {
  chapa: "Emílio Baugart",
  branco: "Voto em branco",
  nulo: "Voto nulo",
};
const mockMembers = [
  "Presidência",
  "Vice-presidência",
  "Secretaria",
  "Tesouraria",
  "Diretoria",
].map((role) => ({ name: "Nome do integrante", role }));
const mockInfo = {
  phase: "aberta",
  choices: ["chapa", "branco", "nulo"],
  members: mockMembers,
};
function availability(info) {
  if (!info) return "Consultando a disponibilidade da votação.";
  if (info.phase === "aguardando") return "A votação ainda não começou. Horário oficial: 17/12, das 12h às 18h (horário de Brasília).";
  if (info.phase === "fechada") return "A votação está encerrada ou temporariamente indisponível. Horário oficial: 17/12, das 12h às 18h (horário de Brasília).";
  return "";
}
const verifyCode = new URLSearchParams(location.search).get("verificar");
export default function App({ preview = null }) {
  const simulated = demo || !!preview;
  const [page, setPage] = useState(preview?.page || (verifyCode ? "verify" : "identity")),
    [captcha, setCaptcha] = useState(""),
    [captchaReset, setCaptchaReset] = useState(0),
    [info, setInfo] = useState(preview?.info || (demo ? mockInfo : null)),
    [voter, setVoter] = useState(preview ? {name:"Eleitor de exemplo",matricula:"0000000000",receipt:"PRÉVIA SEM VALIDADE"} : null),
    [name, setName] = useState(""),
    [mat, setMat] = useState(""),
    [file, setFile] = useState(null),
    [open, setOpen] = useState({}),
    [choice, setChoice] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [verified, setVerified] = useState(null),
    [confirm, setConfirm] = useState(false);
  const slates=info?.slates || [{id:"chapa",name:"Emílio Baugart",members:info?.members||[]}];
  const run = async (fn) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e.message || "Não foi possível concluir. Tente novamente em alguns instantes.");
    } finally {
      setBusy(false);
    }
  };
  const refresh = async () => {
    if (simulated) return;
    const [i, v] = await Promise.all([call("publicInfo"), voterCall("me")]);
    setInfo(i);
    setVoter(v);
    if (v?.voted) setPage("receipt");
    else if (v?.status === "approved" || (i.conditionalVoting && v?.status === "pending")) setPage("ballot");
    else if (v?.status === "uploading") {
      setName(v.name || ""); setMat(v.matricula || ""); setPage("identity");
      setError("O envio anterior do PDF não foi confirmado. Anexe o documento novamente e tente após cinco minutos do último envio.");
    } else if (v?.status === "pending") setPage("pending");
    else setPage("identity");
  };
  useEffect(() => {
    if (simulated) {
      if (!preview && verifyCode) setVerified({valid:false});
      return;
    }
    call("publicInfo")
      .then(setInfo)
      .catch((e) => setError(e.message));
    if (verifyCode) {
      call("verifyReceipt", { code: verifyCode })
        .then(setVerified)
        .catch((e) => setError(e.message));
      return;
    }
    if (hasVoterSession()) refresh().catch(e => setError(e.message));
  }, []);
  const go = (p) => {
    setError("");
    setMessage("");
    setPage(p);
    setConfirm(false);
  };
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      if (!/^\d{8,11}$/.test(mat) || name.trim().length < 3)
        throw Error("Informe o nome completo e uma matrícula de 8 a 11 dígitos numéricos.");
      const current = preview ? preview.info : demo ? mockInfo : await call("publicInfo");
      setInfo(current);
      if (current.phase !== "aberta") throw Error(availability(current));
      if (!captcha) throw Error("Confirme que você não é um robô.");
      const pdf = await readPdf(file);
      if (simulated) {
        setVoter({ name, matricula: mat, status: "approved" });
        go("ballot");
        return;
      }
      try {
        const res = await voterCall("submitDocument", { name: name.trim(), matricula: mat, pdf, captcha });
        setVoter({name:name.trim(),matricula:mat,status:"pending",verificationCode:res.verificationCode});
        setFile(null);
        const currentInfo = await call("publicInfo");
        setInfo(currentInfo);
        go(currentInfo.conditionalVoting ? "ballot" : "pending");
      } finally { setCaptchaReset(n=>n+1); }
    });
  };
  const vote = () =>
    run(async () => {
      const current = preview ? preview.info : demo ? mockInfo : await call("publicInfo");
      setInfo(current);
      if (current.phase !== "aberta") throw Error(availability(current));
      if (!choice || !confirm) throw Error("Confirme a sua escolha.");
      if (simulated) {
        setVoter({ ...voter, voted: true, receipt: "DEMO SEM VALIDADE" });
      } else {
        const res = await voterCall("castVote", { choice });
        setVoter({ ...voter, voted: true, receipt: res.receipt });
      }
      setChoice("");
      go("receipt");
    });
  return (
    <>
      <header>
        <div className="headinner">
          <img src="/logo-caec.webp" alt="Logo CAEC" />
          <div className="brand">
            <b>ELEIÇÕES CAEC</b>
            <span>UFAL Campus do Sertão</span>
          </div>
          <div className="headright">
            <span>17 DEZ 2026</span>
          </div>
        </div>
      </header>
      {simulated && (
        <div className="demo">
          {preview ? "Prévia do coordenador — nenhuma operação real" : "Ambiente demonstrativo sem registro de votos reais"}
        </div>
      )}
      <main aria-busy={busy}>
        <div className="meta">Gestão 2027.1 a 2028.1</div>
        {error && (
          <div role="alert" className="alert">
            {error}
          </div>
        )}
        {message && (
          <p role="status" className="message">
            {message}
          </p>
        )}
        {page === "identity" && info?.phase !== "aberta" && (
          <><h1>Votação indisponível</h1><p role="status" className="muted">{availability(info)}</p><button className="secondary" disabled={busy} onClick={()=>run(refresh)}>Atualizar disponibilidade</button></>
        )}
        {page === "identity" && info?.phase === "aberta" && (
          <>
            <h1>Identificação do eleitor</h1>
            <p className="muted">
              Informe seus dados acadêmicos para participar da eleição
            </p>
              <form onSubmit={submit}>
                <label>
                  Nome completo
                  <input
                    required
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={160}
                  />
                </label>
                <label>
                  Matrícula
                  <input
                    required
                    inputMode="numeric"
                    pattern="[0-9]{8,11}"
                    minLength={8}
                    title="Informe de 8 a 11 dígitos numéricos"
                    value={mat}
                    onPaste={(e) => {
                      if (!/^[0-9]+$/.test(e.clipboardData.getData("text"))) {
                        e.preventDefault();
                        setMat("");
                        setError("Cole apenas os números da matrícula.");
                      }
                    }}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (/^[0-9]{0,11}$/.test(value)) {
                        setMat(value);
                        setError("");
                      } else {
                        if (e.nativeEvent.inputType === "insertFromPaste") setMat("");
                        setError("A matrícula deve conter de 8 a 11 dígitos numéricos.");
                      }
                    }}
                  />
                </label>
                <label>
                  Comprovante de vínculo acadêmico
                  <span className="upload">
                    <span className="uploadicon">↑</span>
                    <b>{file ? file.name : "Anexar documento"}</b>
                    <small>PDF de até 5 MB</small>
                    <input
                      type="file"
                      required
                      accept="application/pdf,.pdf"
                      onChange={(e) => setFile(e.target.files[0] || null)}
                    />
                  </span>
                </label>
                <p className="fine">
                  O documento será usado para verificar seu vínculo acadêmico. A
                  comissão deve restringir o acesso aos responsáveis
                  autorizados. A escolha do voto não constará no comprovante de
                  participação.
                </p>
                {preview ? <p className="fine">Verificação de segurança (apenas ilustrativa)</p> : <Captcha onToken={setCaptcha} reset={captchaReset} />}
                <button className="primary" disabled={busy || !!preview || !captcha}>
                  Continuar
                </button>
              </form>
              {!simulated && hasVoterSession() && <button className="link" disabled={busy} onClick={()=>run(refresh)}>Retomar participação</button>}
          </>
        )}
        {page === "pending" && (
          <>
            <h1>Retomar participação</h1>
            <p className="muted">Não foi possível confirmar a situação do documento. Consulte novamente para continuar. Não envie códigos à comissão.</p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => run(refresh)}
            >
              Retomar votação
            </button>
          </>
        )}
        {page === "ballot" && (
          <>
            <h1>Conheça as chapas</h1>
            <p className="muted">Confira a composição e registre sua escolha</p>
            {slates.map(slate=><React.Fragment key={slate.id}><button
              className="team"
              aria-expanded={!!open[slate.id]}
              onClick={() => setOpen(old=>({...old,[slate.id]:!old[slate.id]}))}
            >
              <span className="overline">CHAPA HOMOLOGADA</span>
              <strong>{slate.name}</strong>
              <div className="group">
                {(slate.members || []).map((m, i) => (
                  <span key={i}>
                    <MemberPortrait member={m} />
                  </span>
                ))}
              </div>
              <span className="expand">
                {open[slate.id] ? "Recolher integrantes" : "Conhecer integrantes"}
                <span className={open[slate.id] ? "up" : ""}>⌄</span>
              </span>
            </button>
            <div
              className={"reveal " + (open[slate.id] ? "open" : "")}
              inert={!open[slate.id] ? true : undefined}
            >
              <div>
                <div className="members">
                  {(slate.members || []).map((m, i) => (
                    <article key={i}>
                      <div className="portrait">
                        <MemberPortrait member={m} />
                      </div>
                      <b>{m.name}</b>
                      <small>{m.role}</small>
                    </article>
                  ))}
                </div>
              </div>
            </div>
            </React.Fragment>)}
            <h2>Registre sua escolha</h2>
            {info?.phase !== "aberta" ? (
              <>
                <p role="status">{availability(info)}</p>
                <button className="secondary" onClick={() => run(refresh)}>
                  Atualizar
                </button>
              </>
            ) : (
              <>
                <fieldset>
                  <legend className="sr">Opções de voto</legend>
                  {(info?.choices || []).map((x) => (
                    <label
                      className={"option " + (choice === x ? "selected" : "")}
                      key={x}
                    >
                      <span>{slates.find(s=>s.id===x)?.name || labels[x] || x}</span>
                      <input
                        type="radio"
                        name="choice"
                        checked={choice === x}
                        onChange={() => {
                          setChoice(x);
                          setConfirm(false);
                        }}
                      />
                    </label>
                  ))}
                </fieldset>
                {choice && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={confirm}
                      onChange={(e) => setConfirm(e.target.checked)}
                    />{" "}
                    Confirmo minha escolha e entendo que não poderei alterá-la
                  </label>
                )}
                <button
                  className="primary"
                  disabled={!!preview || !choice || !confirm || busy}
                  onClick={vote}
                >
                  Confirmar voto
                </button>
              </>
            )}
          </>
        )}
        {page === "receipt" && (
          <div className="center">
            
            <h1>Voto recebido</h1>
            {!simulated && info?.conditionalVoting && <p className="muted">Seu voto foi recebido. A contabilização depende da validação do vínculo acadêmico pela comissão.</p>}
            <button
              className="primary"
              disabled={!!preview || busy || !voter?.receipt}
              onClick={() => run(() => downloadReceipt({...voter,conditionalVoting:!!info?.conditionalVoting}))}
            >
              Baixar comprovante em PDF
            </button>
            <button
              className="secondary"
              onClick={() =>
                run(async () => {
                  if (!simulated) clearVoterSession();
                  setCaptchaReset(n=>n+1);
                  setVoter(null);
                  setName("");
                  setMat("");
                  setFile(null);
                  go("identity");
                })
              }
            >
              Encerrar sessão
            </button>
          </div>
        )}
        {page === "verify" && (
          <>
            <h1>Verificação de comprovante</h1>
            <p>
              {verified === null
                ? "Consultando código"
                : verified.valid
                  ? verified.status === "pending" ? "Participação recebida — aguardando validação" : verified.status === "rejected" ? "Participação recebida — não homologada" : "Código de participação válido"
                  : "Código não encontrado ou demonstrativo"}
            </p>
            <p className="fine">
              Esta consulta não revela a identidade nem a escolha do eleitor.
            </p>
          </>
        )}

      </main>
      <footer>Centro Acadêmico de Engenharia Civil</footer>
    </>
  );
}
