import { ballotKey, pdfBytes, seal } from "../_shared/validation.ts";

function env(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw Error("Configuração ausente.");
  return value;
}
// No request bodies, identity, OAuth tokens or ballot choices are logged.
const origin = env("ALLOWED_ORIGIN");
const base = env("SUPABASE_URL");
const anon = env("SUPABASE_ANON_KEY");
const service = env("SUPABASE_SERVICE_ROLE_KEY");
async function rpc(name: string, body: unknown, bearer: string, apiKey = anon) {
  const res = await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${bearer}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw Error(
      "Operação recusada pelo banco. Atualize a situação antes de tentar novamente.",
    );
  return await res.json();
}
async function driveToken() {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"),
      client_secret: env("GOOGLE_CLIENT_SECRET"),
      refresh_token: env("GOOGLE_REFRESH_TOKEN"),
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error("Drive indisponível.");
  const data = await res.json();
  if (typeof data.access_token !== "string") throw Error("Drive indisponível.");
  return data.access_token as string;
}
async function ensurePrivateFolder(token: string) {
  const folder = encodeURIComponent(env("DRIVE_FOLDER_ID"));
  const headers = { Authorization: `Bearer ${token}` };
  const get = async (path: string) => {
    const res = await fetch("https://www.googleapis.com/drive/v3/" + path, {
      headers, signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error("Pasta privada indisponível.");
    return await res.json();
  };
  const data = await get(`files/${folder}?fields=id,mimeType,trashed,ownedByMe,driveId,capabilities(canAddChildren)`);
  if (data.trashed || data.mimeType !== "application/vnd.google-apps.folder" ||
      data.driveId || data.ownedByMe !== true || data.capabilities?.canAddChildren !== true)
    throw Error("A pasta precisa pertencer à conta Google da integração e permitir arquivos.");
  const account = await get("about?fields=user(permissionId,emailAddress)");
  const ownerId = account.user?.permissionId;
  if (typeof ownerId !== "string" || !ownerId) throw Error("Pasta privada indisponível.");
  const reviewers = await rpc("caec_drive_reviewers", {}, service, service);
  if (!Array.isArray(reviewers) || reviewers.some((e: unknown) => typeof e !== "string"))
    throw Error("Não foi possível consultar os responsáveis autorizados.");
  const allowed = new Set(reviewers.map((e: string) => e.trim().toLowerCase()));
  // Check all actual permissions, including published views; never grant access here.
  let next = "", pages = 0, hasOwner = false;
  do {
    if (++pages > 20) throw Error("Não foi possível conferir todas as permissões da pasta.");
    const params = new URLSearchParams({fields:"nextPageToken,permissions(id,type,emailAddress,role,deleted,view,pendingOwner)",pageSize:"100",includePermissionsForView:"published"});
    if (next) params.set("pageToken", next);
    const acl = await get(`files/${folder}/permissions?${params}`);
    if (!Array.isArray(acl.permissions)) throw Error("Não foi possível conferir todas as permissões da pasta.");
    for (const p of acl.permissions) {
      if (p.type !== "user" || p.view || p.pendingOwner || p.deleted)
        throw Error("A pasta do Drive possui compartilhamento incompatível. A comissão deve mantê-la restrita.");
      if (p.role === "owner" && p.id === ownerId) { hasOwner = true; continue; }
      if (!["reader","commenter","writer"].includes(p.role) || typeof p.emailAddress !== "string" ||
          !allowed.has(p.emailAddress.trim().toLowerCase()))
        throw Error("A pasta do Drive está compartilhada com conta não autorizada a revisar documentos.");
    }
    next = acl.nextPageToken || "";
  } while (next);
  if (!hasOwner) throw Error("Não foi possível confirmar o proprietário da pasta.");
}
async function upload(token: string, attempt: string, bytes: Uint8Array) {
  const boundary = "caec" + crypto.randomUUID();
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify({
      name: `${attempt}.pdf`,
      parents: [env("DRIVE_FOLDER_ID")],
      mimeType: "application/pdf",
    }),
    `\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
    new Uint8Array(bytes),
    `\r\n--${boundary}--\r\n`,
  ]);
  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id&ignoreDefaultVisibility=true",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
      signal: AbortSignal.timeout(45000),
    },
  );
  if (!res.ok) throw Error("Falha no envio ao Drive.");
  const data = await res.json();
  if (typeof data.id !== "string") throw Error("Falha no envio ao Drive.");
  return data.id as string;
}
Deno.serve(async (req) => {
  const headers = {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    Vary: "Origin",
    "Content-Type": "application/json",
  };
  const response = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers });
  if (req.headers.get("origin") !== origin)
    return response({ error: "Origem não permitida." }, 403);
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (req.method !== "POST")
    return response({ error: "Método não permitido." }, 405);
  let attempt: string | undefined;
  try {
    if (Number(req.headers.get("content-length") || 0) > 7100000)
      return response({ error: "Corpo excede o limite." }, 413);
    // Also enforce length for chunked requests without Content-Length.
    const reader = req.body?.getReader();
    if (!reader) throw Error("Dados inválidos.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.length;
      if (size > 7100000) {
        await reader.cancel();
        return response({ error: "Corpo excede o limite." }, 413);
      }
      chunks.push(item.value);
    }
    const joined = new Uint8Array(size);
    let offset = 0;
    for (const c of chunks) {
      joined.set(c, offset);
      offset += c.length;
    }
    const data = JSON.parse(new TextDecoder().decode(joined));
    if (!data || typeof data.token !== "string" || !/^[a-f0-9]{64}$/.test(data.token))
      return response({ error: "Sessão inválida." }, 401);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data.token));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
    const session = (action: string, details: unknown = {}) => rpc(
      "caec_voter_session", { p_action: action, p_hash: hash, p_data: details }, service, service,
    );
    if (data.action === "me") return response(await session("me"));
    if (data.action === "castVote") {
      const info = await rpc("caec_api", { p_action: "publicInfo", p_data: {} }, anon);
      if (typeof data.choice !== "string" || !info.choices.includes(data.choice))
        throw Error("Opção inválida.");
      const key = await ballotKey(env("ELECTION_PUBLIC_KEY_B64"));
      if (key.fingerprint !== info.keyFingerprint) throw Error("Chave eleitoral divergente.");
      const ciphertext = await seal(data.choice, key.key);
      return response(await session("cast",{ ciphertext, fingerprint: key.fingerprint }));
    }
    if (data.action !== "submitDocument") throw Error("Operação inválida.");
    if (typeof data.matricula !== "string" || !/^[0-9]{8,11}$/.test(data.matricula))
      return response({ error: "A matrícula deve conter de 8 a 11 dígitos numéricos." }, 400);
    if (typeof data.captcha !== "string" || !data.captcha || data.captcha.length > 4096)
      return response({error:"Confirme que você não é um robô."},400);
    const captchaResponse = await fetch("https://www.google.com/recaptcha/api/siteverify", {
      method:"POST",
      body:new URLSearchParams({secret:env("RECAPTCHA_SECRET"),response:data.captcha}),
      signal:AbortSignal.timeout(10000)
    });
    if (!captchaResponse.ok) throw Error("Verificação indisponível.");
    const captcha = await captchaResponse.json();
    if (captcha.success !== true || captcha.hostname !== new URL(origin).hostname)
      return response({error:"Verificação expirada ou inválida. Tente novamente."},403);
    const bytes = pdfBytes(data.pdf);
    const token = await driveToken();
    await ensurePrivateFolder(token);
    const reserved = await session("begin",{name:data.name,matricula:data.matricula});
    attempt = reserved.attempt;
    const fileId = await upload(token, attempt!, bytes);
    return response(await session("finish",{attempt,fileId}));
  } catch (error) {
    // Only predetermined, non-sensitive errors can leave the function.
    const safe = new Set(["A pasta precisa pertencer à conta Google da integração e permitir arquivos.","Não foi possível consultar os responsáveis autorizados.","Não foi possível conferir todas as permissões da pasta.","A pasta do Drive possui compartilhamento incompatível. A comissão deve mantê-la restrita.","A pasta do Drive está compartilhada com conta não autorizada a revisar documentos.","Não foi possível confirmar o proprietário da pasta.","Drive indisponível.","Pasta privada indisponível.","Permissões da pasta precisam ser corrigidas.","Falha no envio ao Drive.","PDF inválido.","Verificação indisponível.","Chave eleitoral divergente.","Opção inválida.","Operação recusada pelo banco. Atualize a situação antes de tentar novamente."]);
    const message = error instanceof Error && safe.has(error.message) ? error.message : "Não foi possível concluir. Confira os dados e a disponibilidade da eleição.";
    console.warn("electoral-voter:", message);
    return response({error:attempt ? message+" O envio não foi confirmado. Retome no mesmo navegador após cinco minutos." : message},400);
  }
});
