import { expect, test } from "@playwright/test";

test("role areas redirect anonymous visitors to sign in", async ({ page }) => {
  for (const path of ["/account", "/workspace", "/admin", "/status"]) { await page.goto(path); await expect(page).toHaveURL(/\/login/); }
});
test("public pages open", async ({ page }) => {
  for (const path of ["/", "/explore", "/login", "/register"]) { const r = await page.goto(path); expect(r?.status()).toBe(200); await expect(page.locator("h1").first()).toBeVisible(); }
});
