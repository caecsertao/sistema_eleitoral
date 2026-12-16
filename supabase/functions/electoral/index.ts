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
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(env("DRIVE_FOLDER_ID"))}?fields=id,mimeType,trashed,permissions(type,emailAddress,role)`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!res.ok) throw Error("Pasta privada indisponível.");
  const data = await res.json();
  const allowed = new Set(
    env("DRIVE_ALLOWED_EMAILS")
      .split(",")
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  );
  if (
    data.trashed ||
    data.mimeType !== "application/vnd.google-apps.folder" ||
    !Array.isArray(data.permissions) ||
    !data.permissions.length ||
    data.permissions.some(
      (p: { type: string; emailAddress?: string; role: string }) =>
        p.type !== "user" ||
        !p.emailAddress ||
        !allowed.has(p.emailAddress.toLowerCase()) ||
        !["owner", "reader", "writer"].includes(p.role),
    )
  )
    throw Error("Permissões da pasta precisam ser corrigidas.");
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
  let uid: string | undefined;
  try {
    // Gateway verification is off only to support current key formats; explicit Auth verification is mandatory.
    const auth = req.headers.get("authorization") || "";
    if (!/^Bearer [^ ]+$/.test(auth))
      return response({ error: "Autenticação obrigatória." }, 401);
    const bearer = auth.slice(7);
    const verified = await fetch(`${base}/auth/v1/user`, {
      headers: { apikey: anon, Authorization: auth },
      signal: AbortSignal.timeout(15000),
    });
    if (!verified.ok) return response({ error: "Sessão inválida." }, 401);
    const user = await verified.json();
    if (!user.id || !user.email_confirmed_at)
      return response({ error: "E-mail verificado obrigatório." }, 403);
    uid = user.id;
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
    if (data.action === "castVote") {
      const info = await rpc(
        "caec_api",
        { p_action: "publicInfo", p_data: {} },
        bearer,
      );
      if (
        typeof data.choice !== "string" ||
        !info.choices.includes(data.choice)
      )
        throw Error("Opção inválida.");
      const key = await ballotKey(env("ELECTION_PUBLIC_KEY_B64"));
      if (key.fingerprint !== info.keyFingerprint)
        throw Error("Chave eleitoral divergente.");
      const ciphertext = await seal(data.choice, key.key);
      return response(
        await rpc(
          "caec_cast",
          {
            p_uid: uid,
            p_ciphertext: ciphertext,
            p_fingerprint: key.fingerprint,
          },
          service,
          service,
        ),
      );
    }
    if (data.action !== "submitDocument") throw Error("Operação inválida.");
    if (typeof data.matricula !== "string" || !/^[0-9]{8,11}$/.test(data.matricula))
      return response({ error: "A matrícula deve conter de 8 a 11 dígitos numéricos." }, 400);
    const bytes = pdfBytes(data.pdf);
    const reserved = await rpc(
      "caec_api",
      {
        p_action: "beginUpload",
        p_data: { name: data.name, matricula: data.matricula },
      },
      bearer,
    );
    attempt = reserved.attempt;
    const token = await driveToken();
    await ensurePrivateFolder(token);
    const fileId = await upload(token, attempt!, bytes);
    // Do not delete automatically after an unknown commit outcome. Reconcile by attempt name.
    await rpc(
      "caec_finish_upload",
      { p_uid: uid, p_attempt: attempt, p_file_id: fileId },
      service,
      service,
    );
    return response({ status: "pending" });
  } catch {
    return response(
      {
        error: attempt
          ? "Envio não confirmado. Atualize sua situação. A comissão pode reconciliar o envio antes de uma nova tentativa."
          : "Não foi possível concluir. Confira sessão, opção, elegibilidade e configuração.",
      },
      400,
    );
  }
});
