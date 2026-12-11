export function downloadEncryptedBallots(data) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "urna-criptografada.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
