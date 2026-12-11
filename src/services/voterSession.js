// The browser token is a private capability, never a user account or ballot choice.
const storageKey = "caec-voter-session-v1";
export const hasVoterSession = () => !!localStorage.getItem(storageKey);
export const clearVoterSession = () => localStorage.removeItem(storageKey);
function token() {
  let value = localStorage.getItem(storageKey);
  if (!/^[a-f0-9]{64}$/.test(value || "")) {
    value = Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(storageKey,value);
  }
  return value;
}
export async function voterCall(action, data = {}) {
  const base = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const res = await fetch(base+"/functions/v1/electoral-voter", {
    method:"POST", headers:{"Content-Type":"application/json",apikey:key},
    body:JSON.stringify({...data,action,token:token()}), cache:"no-store"
  });
  let result;
  try { result=await res.json(); } catch { throw Error("Serviço indisponível. Tente novamente."); }
  if (!res.ok) throw Error(result?.error || "Não foi possível concluir.");
  return result;
}
