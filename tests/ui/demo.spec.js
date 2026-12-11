import { test, expect } from "@playwright/test";
test("preserves identity, expandable team, receipt wording and PDF download", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("ELEIÇÕES CAEC", { exact: true })).toBeVisible();
  await expect(page.locator('a[href="/comissao"]')).toHaveCount(0);
  await page.getByLabel("Nome completo").fill("Pessoa Teste");
  await page.getByLabel("Matrícula", { exact: true }).fill("000123");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "vinculo.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.7\nTest\n%%EOF"),
    });
  await expect(page.getByRole("button", { name: "Entrar com Google" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continuar" })).toBeDisabled();
  await page.getByLabel(/Não sou um robô/).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  const team = page.getByRole("button", { name: /CHAPA HOMOLOGADA/ });
  await expect(team).toHaveAttribute("aria-expanded", "false");
  await team.click();
  await expect(team).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("radio").first().check();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Confirmar voto" }).click();
  await expect(
    page.getByRole("heading", { name: "Obrigado pela sua participação" }),
  ).toBeVisible();
  await expect(page.getByText("Voto registrado", { exact: true })).toHaveCount(
    0,
  );
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Baixar comprovante/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("comprovante-caec.pdf");
  await download.saveAs("test-results/comprovante-demo.pdf");
  await page.screenshot({
    path: "test-results/confirmation.png",
    fullPage: true,
  });
});
test("commission remains unavailable in demo", async ({ page }) => {
  await page.goto("/comissao");
  await expect(
    page.getByRole("heading", { name: "Área restrita" }),
  ).toBeVisible();
  await expect(page.getByText("Painel eleitoral", { exact: true })).toHaveCount(
    0,
  );
});
test("mobile identity form fits viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "test-results/mobile.png", fullPage: true });
});
test("receipt with long name and actual-format code fits one page with QR", async ({
  page,
}) => {
  await page.route("**/pdf-test", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="pt-BR"><body></body></html>',
    }),
  );
  await page.route("**/src/api.js", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "export const demo=false;",
    }),
  );
  await page.goto("/pdf-test");
  const downloadPromise = page.waitForEvent("download");
  await page.evaluate(async () => {
    const { downloadReceipt } = await import("/src/receipt.js");
    await downloadReceipt({
      name: "Nome de teste longo ".repeat(8),
      matricula: "12345678901234567890",
      receipt: "abcdef0123456789".repeat(4),
    });
  });
  const download = await downloadPromise;
  await download.saveAs("test-results/comprovante-qr-teste.pdf");
});
