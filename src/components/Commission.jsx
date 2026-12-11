import React, { useEffect, useState } from "react";
import { demo, call, supabase, logout, watch } from "../api";
import Admin from "./Admin";

export default function Commission() {
  const [stage, setStage] = useState(demo ? "demo" : "loading");
  const [panel, setPanel] = useState(null),
    [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [register, setRegister] = useState(false);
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
            <h1>{register?"Primeiro acesso":"Acesso da comissão"}</h1>
            <p className="muted">
              {register?"Crie sua conta com o e-mail autorizado pela coordenação.":"Informe o e-mail e a senha da sua conta administrativa."}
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
                  if(register){
                    if(password.length<12)throw Error("Use uma senha de pelo menos 12 caracteres.");
                    const {error}=await supabase.auth.signUp({email,password,options:{emailRedirectTo:location.origin+"/comissao"}});
                    if(error)throw Error("Não foi possível criar a conta. Confira o e-mail e a configuração de envio da confirmação.");
                    setRegister(false);setMessage("Confirme seu e-mail e entre com sua senha. Depois informe o código do convite.");
                    return;
                  }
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
                <input name="password" type="password" autoComplete={register?"new-password":"current-password"} minLength={register?12:undefined} required disabled={busy} />
              </label>
              <button className="primary" type="submit" disabled={busy}>
                {busy ? "Aguarde..." : register?"Criar conta":"Entrar"}
              </button>
            </form>
            <button type="button" className="link" disabled={busy} onClick={()=>{setRegister(!register);setError("");setMessage("");}}>{register?"Já tenho conta":"Primeiro acesso / criar conta"}</button>
          </>
        )}
        {stage === "denied" && (
          <>
            <h1>Acesso não autorizado</h1>
            <p className="muted">
              Esta conta ainda não possui autorização administrativa válida. Se recebeu um convite da coordenação, informe o código abaixo.
            </p>
            <form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const code=String(new FormData(form).get("code")||"").trim().toLowerCase();form.reset();run(async()=>{await call("acceptCommission",{code});setPanel(await call("adminList"));setStage("authorized");setMessage("Convite aceito.");});}}>
              <label>Código de convite<input name="code" type="password" required pattern="[a-fA-F0-9]{64}" autoComplete="off" disabled={busy}/></label>
              <button className="primary" disabled={busy}>Aceitar convite</button>
            </form>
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
