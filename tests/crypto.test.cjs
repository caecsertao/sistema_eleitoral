const { test } = require("node:test");
const assert = require("node:assert/strict");
const { generateKeyPairSync, createHash } = require("node:crypto");
const {
  seal,
  fingerprint,
  parsePublicKey,
} = require("../scripts/ballot-crypto.cjs");
const { tally } = require("../scripts/tally.cjs");
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
test("RSA-OAEP randomized ballots decrypt offline; receipt contains no choice", () => {
  const a = seal("chapa", publicKey),
    b = seal("chapa", publicKey);
  assert.notEqual(a, b);
  assert.equal(a.length, 512);
  const payload = {
    choices: ["chapa", "branco"],
    total: 2,
    keyFingerprint: fingerprint(publicKey),
    ciphertexts: [a, seal("branco", publicKey)],
  };
  assert.deepEqual(tally(payload, privateKey).counts, { chapa: 1, branco: 1 });
  assert.throws(() => tally({ ...payload, total: 3 }, privateKey));
  assert.throws(() =>
    tally(
      { ...payload, ciphertexts: [a, seal("nulo", publicKey)] },
      privateKey,
    ),
  );
  assert.throws(() =>
    tally({ ...payload, ciphertexts: ["A".repeat(512), a] }, privateKey),
  );
  assert.throws(() => parsePublicKey("invalid"));
});
test("WebCrypto Edge and Node offline tally are interoperable", async () => {
  const { ballotKey, seal: edgeSeal } =
    await import("../supabase/functions/_shared/validation.ts");
  const { key, fingerprint: fp } = await ballotKey(
    Buffer.from(publicKey).toString("base64"),
  );
  assert.equal(fp, fingerprint(publicKey));
  assert.deepEqual(
    tally(
      {
        choices: ["chapa"],
        total: 1,
        keyFingerprint: fp,
        ciphertexts: [await edgeSeal("chapa", key)],
      },
      privateKey,
    ).counts,
    { chapa: 1 },
  );
});
test("PDF validation rejects noncanonical base64, spoofed header, missing EOF and oversize", async () => {
  const { pdfBytes } =
    await import("../supabase/functions/_shared/validation.ts");
  const good = Buffer.from("%PDF-1.7\nexample\n%%EOF\n");
  assert.deepEqual(Buffer.from(pdfBytes(good.toString("base64"))), good);
  for (const bad of [
    "bad",
    good.toString("base64") + "=",
    Buffer.from("malicious\n%%EOF").toString("base64"),
    Buffer.from("%PDF-1.7\nno trailer").toString("base64"),
    Buffer.alloc(5 * 1024 * 1024 + 1).toString("base64"),
  ])
    assert.throws(() => pdfBytes(bad));
});
test("logo matches original source SHA-256", () => {
  const fs = require("node:fs");
  const hash = createHash("sha256")
    .update(
      fs.readFileSync(
        require("node:path").join(__dirname, "../public/logo-caec.webp"),
      ),
    )
    .digest("hex");
  const provenance = JSON.parse(
    fs.readFileSync(
      require("node:path").join(__dirname, "../docs/origem.json"),
      "utf8",
    ),
  );
  assert.equal(hash, provenance.logoSHA256);
});
