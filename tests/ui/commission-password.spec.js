import { test, expect } from "@playwright/test";

// Simulated auth responses only. No real account or credential is used.
test("commission uses password login and opens the panel without MFA and retains role checks", async ({ page }) => {
  await page.route(/\/src\/api\.js(?:\?.*)?$/, route => route.fulfill({
    contentType: "application/javascript",
    body: `
      export const demo = false;
      let user = null, listener, authorized = false;
      export const watch = fn => {
        listener = fn;
        queueMicrotask(() => fn(user));
        return () => { listener = null; };
      };
      export const supabase = { auth: { signInWithPassword: async ({email,password}) => {
        if (password !== "fixture-only-password") return {error: {message: "invalid"}};
        authorized = email === "coordinator@example.test";
        user = {id: "fixture",email};
        listener?.(user);
        return {error: null};
      } } };
      export const call = async name => {
        if (name === "adminAccess") return {authorized,mfa:false};
        if (name === "adminList" && authorized) return {role:"coordinator",config:{enabled:false,closed:false,members:[],choices:["chapa"]},electors:[]};
        throw Error("Unauthorized operation");
      };
      export const logout = async () => { user = null; listener?.(null); };
      export const enrollTotp = async () => {};
      export const login = async () => { throw Error("Unexpected Google login"); };
      export const readPdf = async () => {};
    `
  }));
  await page.goto("/comissao");
  await expect(page.getByRole("heading", {name:"Acesso da comissão"})).toBeVisible();
  await expect(page.getByRole("button", {name:"Entrar com Google"})).toHaveCount(0);
  await page.getByLabel("E-mail").fill("visitor@example.test");
  await page.getByLabel("Senha").fill("wrong-password");
  await page.getByRole("button", {name:"Entrar",exact:true}).click();
  await expect(page.getByRole("alert")).toContainText("Confira o e-mail e a senha");
  await page.getByLabel("E-mail").fill("visitor@example.test");
  await page.getByLabel("Senha").fill("fixture-only-password");
  await page.getByRole("button", {name:"Entrar",exact:true}).click();
  await expect(page.getByRole("heading", {name:"Acesso não autorizado"})).toBeVisible();
  await page.getByRole("button", {name:"Sair da conta"}).click();
  await page.getByLabel("E-mail").fill("coordinator@example.test");
  await page.getByLabel("Senha").fill("fixture-only-password");
  await page.getByRole("button", {name:"Entrar",exact:true}).click();
  await expect(page.getByRole("heading", {name:"Painel eleitoral"})).toBeVisible();
  await expect(page.getByRole("heading", {name:"Verificação de segurança"})).toHaveCount(0);
});
