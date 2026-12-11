// Private key is read only into browser memory. No network, persistence or logging.
const algo={name:"RSA-OAEP",hash:"SHA-256"};
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
export async function localTally(data,pem) {
  if(!data||!Array.isArray(data.choices)||!Array.isArray(data.ciphertexts)||data.total!==data.ciphertexts.length||data.total>5000||new Set(data.choices).size!==data.choices.length) throw Error("Urna inválida.");
  const counts=Object.fromEntries(data.choices.map(c=>[c,0]));
  if(!/^-----BEGIN PRIVATE KEY-----\s+[\s\S]+-----END PRIVATE KEY-----\s*$/.test(pem)) throw Error("Selecione o arquivo urna-private.pem original.");
  let key;
  try {
    const raw=bytes(pem.replace(/-----[^-]+-----|\s/g,""));
    try {
      const temporary=await crypto.subtle.importKey("pkcs8",raw,algo,true,["decrypt"]);
      const jwk=await crypto.subtle.exportKey("jwk",temporary);
      const pub=await crypto.subtle.importKey("jwk",{kty:"RSA",n:jwk.n,e:jwk.e,ext:true,alg:"RSA-OAEP-256"},algo,true,["encrypt"]);
      if(pub.algorithm.modulusLength!==3072||hex(await crypto.subtle.digest("SHA-256",await crypto.subtle.exportKey("spki",pub)))!==data.keyFingerprint) throw Error("Chave de outra eleição.");
      key=await crypto.subtle.importKey("pkcs8",raw,algo,false,["decrypt"]);
    } finally { raw.fill(0); }
  } catch(e) { throw Error(e.message==="Chave de outra eleição."?e.message:"Chave privada inválida."); }
  try {
    for(const c of data.ciphertexts) {
      if(typeof c!=="string"||c.length!==512) throw Error();
      const item=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:"RSA-OAEP"},key,bytes(c))));
      if(item.v!==2||!Object.hasOwn(counts,item.choice)) throw Error();
      counts[item.choice]++;
    }
  } catch { throw Error("Cédula inválida. Apuração interrompida."); }
  if(data.summary&&data.summary.approved!==data.total) throw Error("Total de cédulas diverge dos votos aprovados.");
  return {counts,total:data.total,summary:data.summary,slates:data.slates||[],keyFingerprint:data.keyFingerprint};
}
export const choiceLabel=(id,slates=[])=>slates.find(s=>s.id===id)?.name||({chapa:"Emílio Baugart",branco:"Voto em branco",nulo:"Voto nulo"})[id]||id;
export function percentage(value,total){return (total?100*value/total:0).toLocaleString("pt-BR",{minimumFractionDigits:1,maximumFractionDigits:1})+"%";}
