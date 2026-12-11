// Local owner consent only. Drive tokens never enter frontend or the repository.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { randomBytes, createHash } = require("node:crypto");
async function main() {
  const [clientFile, destination] = process.argv.slice(2);
  if (!clientFile || !destination)
    throw Error(
      "Uso: node scripts/setup-drive.cjs C:/seguro/client.json C:/seguro/nova-pasta-drive",
    );
  const out = path.resolve(destination),
    repo = path.resolve(__dirname, "..");
  const relative = path.relative(repo, out);
  if (!relative.startsWith("..") && !path.isAbsolute(relative))
    throw Error("Escolha pasta fora do projeto.");
  if (fs.existsSync(out))
    throw Error("Use uma pasta nova; nenhum segredo será sobrescrito.");
  const raw = JSON.parse(fs.readFileSync(clientFile, "utf8"));
  const client = raw.installed || raw.web || raw;
  if (!client.client_id || !client.client_secret)
    throw Error("Cliente OAuth inválido.");
  const redirect = "http://127.0.0.1:8765/callback";
  const state = randomBytes(32).toString("hex"),
    verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: client.client_id,
    redirect_uri: redirect,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const callback = new URL(req.url, redirect);
      if (
        callback.pathname !== "/callback" ||
        callback.searchParams.get("state") !== state
      ) {
        res.writeHead(400);
        res.end("Solicitação inválida.");
        return;
      }
      const code = callback.searchParams.get("code");
      res.writeHead(code ? 200 : 400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end("Pode fechar esta janela. Consulte o terminal.");
      clearTimeout(timer);
      server.close();
      if (code) resolve(code);
      else reject(Error("Consentimento cancelado."));
    });
    const timer = setTimeout(() => {
      server.close();
      reject(Error("Tempo de autorização esgotado."));
    }, 300000);
    server.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    server.listen(8765, "127.0.0.1", () =>
      console.log(
        "Abra no navegador e autorize com a conta proprietária:\n" + url.href,
      ),
    );
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.client_id,
      client_secret: client.client_secret,
      code,
      code_verifier: verifier,
      redirect_uri: redirect,
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw Error("Troca OAuth falhou.");
  const tokens = await res.json();
  if (!tokens.refresh_token)
    throw Error(
      "Google não retornou refresh token. Revogue o consentimento anterior e repita.",
    );
  const drive = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "CAEC — documentos privados",
        mimeType: "application/vnd.google-apps.folder",
      }),
    },
  );
  if (!drive.ok) throw Error("Não foi possível criar pasta privada.");
  const folder = await drive.json();
  fs.mkdirSync(out, { mode: 0o700 });
  fs.writeFileSync(
    path.join(out, "drive.env"),
    [
      "GOOGLE_CLIENT_ID=" + client.client_id,
      "GOOGLE_CLIENT_SECRET=" + client.client_secret,
      "GOOGLE_REFRESH_TOKEN=" + tokens.refresh_token,
      "DRIVE_FOLDER_ID=" + folder.id,
      "DRIVE_ALLOWED_EMAILS=REPLACE_WITH_OWNER_AND_REVIEWER_EMAILS",
    ].join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Pasta privada criada. Segredos salvos fora do projeto em drive.env. Configure DRIVE_ALLOWED_EMAILS e as permissões específicas.",
  );
}
main().catch(() => {
  console.error(
    "Configuração não concluída. Confira argumentos, cliente OAuth, porta local e consentimento. Nenhum token é exibido.",
  );
  process.exitCode = 1;
});
