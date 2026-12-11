const { generateKeyPairSync } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const out = process.argv[2];
if (!out)
  throw Error(
    "Informe uma pasta NOVA fora do repositorio para guardar as chaves.",
  );
const relative = path.relative(
  path.resolve(__dirname, ".."),
  path.resolve(out),
);
if (!relative.startsWith("..") && !path.isAbsolute(relative))
  throw Error("Guarde as chaves fora do projeto.");
fs.mkdirSync(out, { mode: 0o700 });
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
fs.writeFileSync(path.join(out, "urna-private.pem"), privateKey, {
  mode: 0o600,
  flag: "wx",
});
fs.writeFileSync(
  path.join(out, "urna-public.b64"),
  Buffer.from(publicKey).toString("base64"),
  { flag: "wx" },
);
console.log(
  "Chaves geradas. Guarde a privada offline e configure apenas o conteudo de urna-public.b64 no servidor.",
);
