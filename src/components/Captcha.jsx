import React, { useEffect, useRef, useState } from "react";
import { demo } from "../api";
let loader;
function loadCaptcha() {
  if (window.grecaptcha?.render) return Promise.resolve(window.grecaptcha);
  if (!loader) loader = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://www.google.com/recaptcha/api.js?render=explicit&hl=pt-BR";
    script.async = true;
    script.onload = () => window.grecaptcha.ready(() => resolve(window.grecaptcha));
    script.onerror = () => { loader = undefined; script.remove(); reject(Error("Não foi possível carregar a verificação.")); };
    document.head.appendChild(script);
  });
  return loader;
}
export default function Captcha({ onToken, reset }) {
  const host = useRef(null), widget = useRef(null);
  const [error,setError] = useState("");
  const [checked,setChecked] = useState(false);
  const sitekey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
  useEffect(() => {
    if (demo || !sitekey) return;
    let live = true;
    const element = host.current;
    loadCaptcha().then(api => {
      if (!live || !element) return;
      widget.current = api.render(element, {
        sitekey, size: "normal", callback: t => onToken(t),
        "expired-callback": () => onToken(""),
        "error-callback": () => { onToken(""); setError("Verificação indisponível. Recarregue a página."); }
      });
    }).catch(e => { if(live) setError(e.message); });
    return () => { live = false; widget.current = null; };
  }, [sitekey,onToken]);
  useEffect(() => {
    if (widget.current !== null) window.grecaptcha?.reset(widget.current);
    onToken("");
    setChecked(false);
  }, [reset,onToken]);
  if (demo) return <label className="check"><input type="checkbox" checked={checked} onChange={e=>{setChecked(e.target.checked);onToken(e.target.checked?"demo":"");}} />Não sou um robô (demonstração)</label>;
  return <div className="captcha" style={{margin:"18px 0",overflowX:"auto"}}>
    {!sitekey ? <p role="alert">Verificação de segurança ainda não configurada.</p> : <div ref={host} />}
    {error && <p role="alert">{error}</p>}
  </div>;
}
