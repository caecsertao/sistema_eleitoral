const fs = require("node:fs");
const { fingerprint } = require("./ballot-crypto.cjs");
const input = process.argv[2];
if (!input)
  throw Error("Uso: node scripts/fingerprint.cjs C:/seguro/urna-public.b64");
console.log(
  fingerprint(
    Buffer.from(fs.readFileSync(input, "utf8").trim(), "base64").toString(
      "utf8",
    ),
  ),
);
