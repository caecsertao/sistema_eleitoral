import React, { useEffect, useState } from "react";
import { demo, call, supabase, logout, watch, enrollTotp } from "../api";
import Admin from "./Admin";

export default function Commission() {
  const [stage, setStage] = useState(demo ? "demo" : "loading");
  const [panel, setPanel] = useState(null),
    [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const run = async (fn) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
    } catch (e) {
      setError(e.message || "Não foi possível concluir");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (demo) return;
    let active = true,
      generation = 0;
    const unsubscribe = watch(async (u) => {
      const id = ++generation;
      const current = () => active && id === generation;
      setPanel(null);
      setResult(null);
      setError("");
      setMessage("");
      if (!u) {
        setStage("login");
        return;
      }
      setStage("loading");
      try {
        const access = await call("adminAccess");
        if (!current()) return;
        if (!access.authorized) {
          setStage("denied");
          return;
        }
        if (!access.mfa) {
          setStage("mfa");
          return;
        }
        const data = await call("adminList");
        if (current()) {
          setPanel(data);
          setStage("authorized");
        }
      } catch (e) {
        if (current()) {
          setPanel(null);
          setStage("denied");
          setError(e.message || "Acesso não autorizado");
        }
      }
    });
    return () => {
      active = false;
      generation++;
      unsubscribe();
    };
  }, []);
  const reload = async () => {
    try {
      setPanel(await call("adminList"));
    } catch (e) {
      setPanel(null);
      setResult(null);
      setStage("denied");
      throw e;
    }
  };
  return (
    <>
      <header>
        <div className="headinner">
          <img src="/logo-caec.webp" alt="Logo CAEC" />
          <div className="brand">
            <b>ELEIÇÕES CAEC</b>
            <span>UFAL Campus do Sertão</span>
          </div>
          <div className="headright">ACESSO RESTRITO</div>
        </div>
      </header>
      <main aria-busy={busy}>
        <div className="meta">Comissão Eleitoral</div>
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
        {stage === "demo" && (
          <>
            <h1>Área restrita</h1>
            <p className="muted">
              O painel administrativo não está disponível no modo demonstrativo.
              Configure a autenticação do Supabase para acessar.
            </p>
          </>
        )}
        {stage === "loading" && <p role="status">Verificando autorização</p>}
        {stage === "login" && (
          <>
            <h1>Acesso da comissão</h1>
            <p className="muted">
              Informe o e-mail e a senha da sua conta administrativa.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (busy) return;
                const form = event.currentTarget;
                const credentials = new FormData(form);
                const email = String(credentials.get("email") || "").trim();
                const password = String(credentials.get("password") || "");
                form.reset();
                run(async () => {
                  const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
                  if (authError) throw Error("Não foi possível entrar. Confira o e-mail e a senha e tente novamente.");
                });
              }}
            >
              <label>
                E-mail
                <input name="email" type="email" autoComplete="username" required disabled={busy} />
              </label>
              <label>
                Senha
                <input name="password" type="password" autoComplete="current-password" required disabled={busy} />
              </label>
              <button className="primary" type="submit" disabled={busy}>
                {busy ? "Entrando..." : "Entrar"}
              </button>
            </form>
          </>
        )}
        {stage === "denied" && (
          <>
            <h1>Acesso não autorizado</h1>
            <p className="muted">
              Esta conta não possui autorização administrativa válida.
            </p>
          </>
        )}
        {stage === "mfa" && (
          <>
            <h1>Verificação de segurança</h1>
            <p className="muted">
              A autenticação por aplicativo TOTP é obrigatória para acessar o
              painel.
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await enrollTotp();
                  await reload();
                  setStage("authorized");
                })
              }
            >
              Configurar ou verificar MFA
            </button>
            <p className="fine">
              Use o código do seu aplicativo autenticador para elevar esta
              sessão.
            </p>
          </>
        )}
        {stage === "authorized" && panel && (
          <Admin
            panel={panel}
            result={result}
            busy={busy}
            run={run}
            onReload={() => run(reload)}
            onResult={setResult}
            onMessage={setMessage}
          />
        )}
        {!demo && !["loading", "login"].includes(stage) && (
          <button
            className="link exit"
            disabled={busy}
            onClick={() => {
              setPanel(null);
              setResult(null);
              setStage("loading");
              run(logout);
            }}
          >
            Sair da conta
          </button>
        )}
        <p>
          <a className="link" href="/">
            Voltar ao site eleitoral
          </a>
        </p>
      </main>
      <footer>Centro Acadêmico de Engenharia Civil</footer>
    </>
  );
}
