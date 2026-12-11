import { createClient } from "@supabase/supabase-js";
export const demo = import.meta.env.VITE_MODE !== "production";
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
if (!demo && (!url || !key))
  throw Error("Configure o Supabase no arquivo .env");
export const supabase = demo
  ? null
  : createClient(url, key, {
      auth: {
        flowType: "pkce",
        persistSession: true,
        detectSessionInUrl: true,
        autoRefreshToken: true,
      },
    });
export const login = () =>
  supabase.auth
    .signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname },
    })
    .then(check);
function check(r) {
  if (r.error) throw r.error;
  return r.data;
}
export const logout = () => supabase.auth.signOut().then(check);
export const watch = (fn) => {
  let active = true;
  supabase.auth.getSession().then((r) => {
    if (active) fn(r.data.session?.user || null);
  });
  const { data } = supabase.auth.onAuthStateChange((_e, s) => {
    queueMicrotask(() => {
      if (active) fn(s?.user || null);
    });
  });
  return () => {
    active = false;
    data.subscription.unsubscribe();
  };
};
export async function enrollTotp() {
  const factors = check(await supabase.auth.mfa.listFactors());
  let factor = factors.totp.find((f) => f.status === "verified");
  if (!factor) {
    // Remove abandoned enrollment so retry does not exhaust factor quota.
    for (const f of factors.totp.filter((f) => f.status === "unverified"))
      check(await supabase.auth.mfa.unenroll({ factorId: f.id }));
    factor = check(
      await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "CAEC",
      }),
    );
  }
  const code = window.prompt(
    factor.totp
      ? "Adicione esta chave TOTP ao autenticador. Não compartilhe.\n" +
          factor.totp.secret +
          "\nInforme o código de seis dígitos:"
      : "Informe o código de seis dígitos do autenticador:",
  );
  if (!/^\d{6}$/.test(code || ""))
    throw Error("Código inválido ou operação cancelada.");
  check(
    await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code }),
  );
}
export async function call(name, data = {}) {
  if (demo) throw Error("Operação indisponível na demonstração.");
  if (name === "castVote" || name === "submitDocument")
    return check(
      await supabase.functions.invoke("electoral", {
        body: { action: name, ...data },
      }),
    );
  return check(
    await supabase.rpc("caec_api", { p_action: name, p_data: data }),
  );
}
export function readPdf(file) {
  return new Promise((resolve, reject) => {
    if (
      !file ||
      file.size > 5 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith(".pdf")
    )
      return reject(Error("Selecione um PDF de até 5 MB."));
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(Error("Falha ao ler o arquivo."));
    r.readAsDataURL(file);
  });
}
