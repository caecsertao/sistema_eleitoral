import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { demo } from "./api";
async function logo() {
  const img = new Image();
  img.src = "/logo-caec.webp";
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  c.getContext("2d").drawImage(img, 0, 0);
  return c.toDataURL("image/png");
}
export async function downloadReceipt(v) {
  const pdf = new jsPDF();
  const blue = [18, 34, 145];
  pdf.setFillColor(...blue);
  pdf.rect(0, 0, 210, 47, "F");
  pdf.addImage(await logo(), "PNG", 16, 8, 31, 31, undefined, "FAST");
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(16);
  pdf.text("ELEIÇÕES CAEC", 54, 20);
  pdf.setFontSize(10);
  pdf.text("UFAL Campus do Sertão", 54, 29);
  pdf.setTextColor(18, 34, 145);
  pdf.setFontSize(20);
  pdf.text("Comprovante de participação eleitoral", 16, 65);
  pdf.setFontSize(12);
  pdf.setTextColor(35);
  pdf.text("Gestão 2027.1 a 2028.1", 16, 77);
  pdf.text(
    pdf.splitTextToSize(
      v.conditionalVoting ? "Este documento confirma o recebimento da participação. A contabilização depende da validação acadêmica. A escolha não consta neste comprovante." : "Este documento comprova a participação no processo eleitoral. A escolha do eleitor não é registrada neste comprovante.",
      178,
    ),
    16,
    94,
  );
  let y = 122;
  for (const [label, value] of [
    ["Nome", v.name],
    ["Matrícula", v.matricula],
    ["Código de autenticação", v.receipt],
  ]) {
    pdf.setFontSize(10);
    pdf.setTextColor(100);
    pdf.text(label, 16, y);
    pdf.setFontSize(13);
    pdf.setTextColor(20);
    const lines = pdf.splitTextToSize(String(value), 178);
    pdf.text(lines, 16, y + 7);
    y += 17 + lines.length * 6;
  }
  if (demo) {
    pdf.setTextColor(170, 20, 20);
    pdf.setFontSize(17);
    pdf.text("DEMONSTRAÇÃO SEM VALIDADE", 16, 235);
  } else {
    const qrY = Math.max(199, y + 2);
    const url = new URL(location.origin);
    url.searchParams.set("verificar", v.receipt);
    pdf.addImage(
      await QRCode.toDataURL(url.href, { margin: 1, width: 300 }),
      "PNG",
      16,
      qrY,
      35,
      35,
    );
    pdf.setFontSize(10);
    pdf.text("Consulte o código pelo QR Code", 56, qrY + 15);
    pdf.text(v.conditionalVoting ? "Consulte a situação da validação." : "O código valida somente a participação.", 56, qrY + 22);
  }
  pdf.setTextColor(90);
  pdf.setFontSize(10);
  pdf.text("Comissão Eleitoral CAEC", 16, 270);
  pdf.save("comprovante-caec.pdf");
}
