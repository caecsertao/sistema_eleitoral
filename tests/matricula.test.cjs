const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { stripTypeScriptTypes } = require("node:module");

for (const route of ["electoral-voter", "electoral"]) {
  test(route + " valida matrícula antes do PDF e do captcha", async () => {
    const src = readFileSync("supabase/functions/" + route + "/index.ts", "utf8");
    let handler;
    const origin = "https://example.org";
    const deno = { env: { get: () => origin }, serve: fn => { handler = fn; } };
    const auth = async url => {
      assert.equal(url, origin + "/auth/v1/user");
      return Response.json({ id: "mock", is_anonymous: true, email_confirmed_at: "mock" });
    };
    let pdfCalled;
    const pdf = () => { pdfCalled = true; throw Error("mock"); };
    new Function("Deno", "fetch", "pdfBytes", stripTypeScriptTypes(src.replace(/^import .*;/m, "")))(deno, auth, pdf);
    for (const matricula of ["", "1234567", "123456789012", "12345678a", " 12345678", "12345678 ", "1234-5678", "12345678\n", null, 12345678, ["12345678"], undefined, "00123456", "123456789", "1234567890", "12345678901"]) {
      pdfCalled = false;
      const req = new Request(origin, {
        method: "POST", headers: { origin, authorization: "Bearer mock" },
        body: JSON.stringify({ action: "submitDocument", token: "a".repeat(64), matricula }),
      });
      const res = await handler(req);
      const { error } = await res.json();
      assert.equal(res.status, 400);
      if (["00123456", "123456789", "1234567890", "12345678901"].includes(matricula)) {
        if (route === "electoral") assert.ok(pdfCalled);
        else assert.match(error, /robô/);
      } else {
        assert.match(error, /matrícula.*8 a 11/);
        assert.equal(pdfCalled, false);
      }
    }
  });
}
