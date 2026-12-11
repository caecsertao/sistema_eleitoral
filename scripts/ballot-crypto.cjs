const {
  createPublicKey,
  publicEncrypt,
  constants,
  createHash,
} = require("node:crypto");
function parsePublicKey(pem) {
  const key = createPublicKey(pem);
  if (
    key.asymmetricKeyType !== "rsa" ||
    key.asymmetricKeyDetails.modulusLength < 3072
  )
    throw Error("Chave RSA de pelo menos 3072 bits obrigatoria.");
  return key;
}
function fingerprint(pem) {
  return createHash("sha256")
    .update(parsePublicKey(pem).export({ type: "spki", format: "der" }))
    .digest("hex");
}
function seal(choice, pem) {
  return publicEncrypt(
    {
      key: parsePublicKey(pem),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(JSON.stringify({ v: 2, choice })),
  ).toString("base64");
}
module.exports = { parsePublicKey, fingerprint, seal };
