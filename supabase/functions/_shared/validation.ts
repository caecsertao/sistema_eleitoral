export function pdfBytes(raw: unknown): Uint8Array {
  if (
    typeof raw !== "string" ||
    raw.length > 6990508 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      raw,
    )
  )
    throw Error("PDF inválido.");
  const binary = atob(raw);
  if (
    binary.length < 15 ||
    binary.length > 5 * 1024 * 1024 ||
    btoa(binary) !== raw ||
    !binary.startsWith("%PDF-") ||
    !/%%EOF\s*$/.test(binary.slice(-1024))
  )
    throw Error("PDF inválido.");
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
export async function ballotKey(base64: string) {
  const pem = atob(base64);
  const der = Uint8Array.from(
    atob(pem.replace(/-----[^-]+-----|\s/g, "")),
    (c) => c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "spki",
    der,
    { name: "RSA-OAEP", hash: "SHA-256" },
    false,
    ["encrypt"],
  );
  if ((key.algorithm as RsaHashedKeyAlgorithm).modulusLength !== 3072)
    throw Error("Use RSA de 3072 bits.");
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", der));
  return {
    key,
    fingerprint: Array.from(digest, (x) =>
      x.toString(16).padStart(2, "0"),
    ).join(""),
  };
}
export async function seal(choice: string, key: CryptoKey) {
  const bytes = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "RSA-OAEP" },
      key,
      new TextEncoder().encode(JSON.stringify({ v: 2, choice })),
    ),
  );
  return btoa(String.fromCharCode(...bytes));
}
