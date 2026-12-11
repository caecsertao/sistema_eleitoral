const { readFileSync, writeFileSync } = require("node:fs");
const {
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  constants,
  createHash,
} = require("node:crypto");
const { fingerprint } = require("./ballot-crypto.cjs");
function tally(payload, privateKey) {
  if (
    !payload ||
    !Array.isArray(payload.ciphertexts) ||
    !Array.isArray(payload.choices) ||
    !payload.choices.some(x=>typeof x==="string" && /^chapa(?:-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?$/.test(x)) ||
    payload.choices.some(x=>typeof x!=="string" || !/^(branco|nulo|chapa(?:-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})?)$/.test(x)) ||
    new Set(payload.choices).size !== payload.choices.length ||
    payload.total !== payload.ciphertexts.length ||
    payload.total > 5000
  )
    throw Error("Exportacao invalida.");
  const priv = createPrivateKey(privateKey);
  if (
    fingerprint(
      createPublicKey(priv).export({ type: "spki", format: "pem" }),
    ) !== payload.keyFingerprint
  )
    throw Error("Chave de outra eleicao.");
  const counts = Object.fromEntries(payload.choices.map((c) => [c, 0]));
  for (const c of payload.ciphertexts) {
    if (typeof c !== "string" || c.length > 1024)
      throw Error("Cedula invalida.");
    const item = JSON.parse(
      privateDecrypt(
        {
          key: priv,
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: "sha256",
        },
        Buffer.from(c, "base64"),
      ).toString("utf8"),
    );
    if (item.v !== 2 || !Object.hasOwn(counts, item.choice))
      throw Error("Cedula invalida. Apuracao interrompida.");
    counts[item.choice]++;
  }
  return {
    counts,
    ...(Array.isArray(payload.slates)?{slates:payload.slates}:{}),
    total: payload.total,
    keyFingerprint: payload.keyFingerprint,
  };
}
if (require.main === module) {
  try {
    const [exportPath, keyPath, outPath] = process.argv.slice(2);
    if (!exportPath || !keyPath || !outPath)
      throw Error(
        "Uso: node scripts/tally.cjs urna-criptografada.json /pasta-segura/urna-private.pem resultado.json",
      );
    const raw = readFileSync(exportPath);
    const result = tally(JSON.parse(raw), readFileSync(keyPath));
    result.exportSHA256 = createHash("sha256").update(raw).digest("hex");
    writeFileSync(outPath, JSON.stringify(result, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    console.log(
      "Apuracao concluida. Confira o total com a lista de participacao.",
    );
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
module.exports = { tally };
