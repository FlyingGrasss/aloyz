import { expect, test } from "@playwright/test";

test("mobile invite route keeps both login paths available", async ({ page }) => {
  await page.goto("/invite/accept?token=invite-token");

  await expect(page.getByText("Aloyz daveti", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Google ile devam et" })).toBeVisible();
  await expect(page.getByRole("button", { name: "E-posta ve şifre ile giriş yap" })).toBeVisible();
});
