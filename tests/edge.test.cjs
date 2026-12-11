// Execute the actual Edge handler with isolated fake Auth/Drive/REST responses.
// This is a contract test, not a claim of testing live Google or Supabase.
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const {
  generateKeyPairSync,
  privateDecrypt,
  constants,
  createPublicKey,
  createHash,
} = require("node:crypto");
let handler;
let calls;
let mode = "vote";
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 3072,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const fp = createHash("sha256")
  .update(createPublicKey(publicKey).export({ type: "spki", format: "der" }))
  .digest("hex");
const values = {
  ALLOWED_ORIGIN: "https://test.invalid",
  SUPABASE_URL: "https://supabase.invalid",
  SUPABASE_ANON_KEY: "fake-anon",
  SUPABASE_SERVICE_ROLE_KEY: "fake-service",
  ELECTION_PUBLIC_KEY_B64: Buffer.from(publicKey).toString("base64"),
  GOOGLE_CLIENT_ID: "fake-client",
  GOOGLE_CLIENT_SECRET: "fake-secret",
  GOOGLE_REFRESH_TOKEN: "fake-refresh",
  DRIVE_FOLDER_ID: "fake-folder",
  DRIVE_ALLOWED_EMAILS: "owner@example.org",
};
before(async () => {
  global.Deno = {
    env: { get: (n) => values[n] },
    serve: (fn) => {
      handler = fn;
    },
  };
  global.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const json = (v, status = 200) =>
      new Response(JSON.stringify(v), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    if (String(url).endsWith("/auth/v1/user"))
      return mode === "badAuth"
        ? json({}, 401)
        : json({
            id: "00000000-0000-4000-8000-000000000001",
            email_confirmed_at: "2026-12-11T00:00:00Z",
          });
    if (String(url).endsWith("/caec_api")) {
      const data = JSON.parse(opts.body);
      if (data.p_action === "publicInfo")
        return json({ choices: ["chapa"], keyFingerprint: fp });
      if (data.p_action === "beginUpload")
        return json({ attempt: "00000000-0000-4000-8000-000000000002" });
    }
    if (String(url).endsWith("/caec_cast"))
      return json({ receipt: "fake-receipt", already: false });
    if (String(url).endsWith("/token"))
      return json({ access_token: "fake-drive-token" });
    if (String(url).includes("/drive/v3/files/"))
      return json({
        mimeType: "application/vnd.google-apps.folder",
        trashed: false,
        permissions:
          mode === "publicFolder"
            ? [{ type: "anyone", role: "reader" }]
            : [
                {
                  type: "user",
                  emailAddress: "owner@example.org",
                  role: "owner",
                },
              ],
      });
    if (String(url).includes("/upload/")) return json({ id: "fake-file" });
    if (String(url).endsWith("/caec_finish_upload")) return json({ ok: true });
    throw Error("Unexpected external call in contract test.");
  };
  await import("../supabase/functions/electoral/index.ts");
});
function request(body, extra = {}) {
  return new Request("https://edge.invalid/electoral", {
    method: "POST",
    headers: {
      Origin: "https://test.invalid",
      Authorization: "Bearer fake-jwt",
      "Content-Type": "application/json",
      ...extra,
    },
    body: JSON.stringify(body),
  });
}
test("Edge rejects missing JWT and origin before mutation", async () => {
  calls = [];
  mode = "vote";
  assert.equal(
    (await handler(request({ action: "castVote" }, { Authorization: "" })))
      .status,
    401,
  );
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await handler(
        request({ action: "castVote" }, { Origin: "https://evil.invalid" }),
      )
    ).status,
    403,
  );
  assert.equal(calls.length, 0);
});
test("Edge verifies JWT at Auth server, not by decoding arbitrary payload", async () => {
  calls = [];
  mode = "badAuth";
  assert.equal(
    (await handler(request({ action: "castVote", choice: "chapa" }))).status,
    401,
  );
  assert.equal(calls.length, 1);
});
test("Edge ignores body UID, encrypts choice and restricts commit to service credential", async () => {
  calls = [];
  mode = "vote";
  const response = await handler(
    request({
      action: "castVote",
      choice: "chapa",
      uid: "attacker-selected-id",
    }),
  );
  assert.equal(response.status, 200);
  const call = calls.find((c) => c.url.endsWith("/caec_cast"));
  const data = JSON.parse(call.opts.body);
  assert.equal(data.p_uid, "00000000-0000-4000-8000-000000000001");
  assert.equal(data.p_fingerprint, fp);
  assert.equal(call.opts.headers.Authorization, "Bearer fake-service");
  assert.equal(data.choice, undefined);
  const clear = JSON.parse(
    privateDecrypt(
      {
        key: privateKey,
        padding: constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha256",
      },
      Buffer.from(data.p_ciphertext, "base64"),
    ),
  );
  assert.deepEqual(clear, { v: 2, choice: "chapa" });
});
test("Edge rejects unavailable choice without writing ballot", async () => {
  calls = [];
  mode = "vote";
  assert.equal(
    (await handler(request({ action: "castVote", choice: "nulo" }))).status,
    400,
  );
  assert.ok(!calls.some((c) => c.url.endsWith("/caec_cast")));
});
test("Edge refuses public folder and never uploads PDF there", async () => {
  calls = [];
  mode = "publicFolder";
  const response = await handler(
    request({
      action: "submitDocument",
      name: "Pessoa",
      matricula: "000123",
      pdf: Buffer.from("%PDF-1.7\nTest\n%%EOF").toString("base64"),
    }),
  );
  assert.equal(response.status, 400);
  assert.ok(!calls.some((c) => c.url.includes("/upload/")));
});
test("Edge validates PDF before reserving elector", async () => {
  calls = [];
  mode = "vote";
  assert.equal(
    (await handler(request({ action: "submitDocument", pdf: "bad" }))).status,
    400,
  );
  assert.equal(calls.length, 1);
});
test("Edge uploads only after reservation and confirms same attempt using verified UID", async () => {
  calls = [];
  mode = "vote";
  assert.equal(
    (
      await handler(
        request({
          action: "submitDocument",
          name: "Pessoa",
          matricula: "000123",
          pdf: Buffer.from("%PDF-1.7\nTest\n%%EOF").toString("base64"),
        }),
      )
    ).status,
    200,
  );
  const call = calls.find((c) => c.url.endsWith("/caec_finish_upload"));
  assert.deepEqual(JSON.parse(call.opts.body), {
    p_uid: "00000000-0000-4000-8000-000000000001",
    p_attempt: "00000000-0000-4000-8000-000000000002",
    p_file_id: "fake-file",
  });
});
