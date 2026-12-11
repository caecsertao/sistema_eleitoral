import { test, expect } from "@playwright/test";
test("visual editor publishes names and roles without photographs", async ({ page }) => {
  await page.route("**/editor-test", r=>r.fulfill({contentType:"text/html",body:'<!doctype html><html lang="pt-BR"><body><div id="fixture"></div><script type="module" src="/tests/ui/editor-fixture.jsx"></script></body></html>'}));
  await page.goto("/editor-test");
  await expect(page.getByText("Nenhum integrante cadastrado",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:/Adicionar integrante/}).click();
  await page.getByRole("button",{name:"Publicar composição"}).click();
  await expect(page.getByText("Informe o nome completo.")).toBeVisible();
  await page.getByLabel("Nome completo").fill("Pessoa Teste");
  await page.getByLabel("Cargo",{exact:true}).fill("Secretaria");
  await page.getByRole("button",{name:"Prévia da chapa"}).click();
  await expect(page.locator(".member-preview").getByText("Pessoa Teste")).toBeVisible();
  await expect(page.locator(".member-preview .portrait-initials")).toHaveText("PT");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button",{name:"Publicar composição"}).click();
  await expect(page.getByRole("status")).toHaveText("Composição publicada com sucesso.");
});
