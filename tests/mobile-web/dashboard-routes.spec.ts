import { expect, test, type Page } from "@playwright/test";

const dashboardRoutes = [
  "calendar",
  "booking/list",
  "visit/list",
  "client/list",
  "product_sale/list",
  "package_sale/list",
  "report/cashier",
  "report/staff",
  "report/sales",
  "messaging/whatsapp/sent-reminders",
  "messaging/whatsapp/register",
  "messaging/whatsapp/list",
  "messaging/instagram/setup",
  "messaging/instagram/list",
  "other/commissions",
  "other/expense/list",
  "other/payment/list",
  "other/receivable/list",
  "other/debt/list",
  "other/review/list",
  "other/call_log/list",
  "subscription",
  "invoice/list",
  "setup/general",
  "setup/working-hours",
  "setup/special-working-hours",
  "setup/staff",
  "setup/services",
  "setup/service_durations",
  "setup/service_prices",
  "setup/products",
  "setup/service_packages",
  "setup/booking_settings",
  "setup/tag_settings",
  "setup/salon-bot-settings",
  "setup/connections",
] as const;

test("every dashboard route renders a native screen without an error state", async ({ page }) => {
  test.setTimeout(240_000);
  await mockMobileApi(page);
  await signIn(page);
  await page.waitForTimeout(500);

  for (const route of dashboardRoutes) {
    await page.goto(`/feature/${route.replaceAll("/", "--")}`);
    await expect(page.locator("body")).not.toContainText("Cannot read properties of null");
    await expect(page.locator("body")).not.toContainText("Uncaught Error");
    await expect(page.locator("body")).not.toContainText("Bu görünüm için kayıt düzenleyicisi bulunamadı.");
  }
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.locator("input").nth(0).fill("owner@example.com");
  await page.locator("input").nth(1).fill("password");
  await page.getByRole("button", { name: "E-posta ile giriş yap" }).click();
  await expect(page.getByRole("button", { name: "Menüyü aç" })).toBeVisible();
}

async function mockMobileApi(page: Page) {
  await page.route("https://www.aloyz.co/api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/api/mobile/auth/session")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: { id: "user-1", email: "owner@example.com", name: "Owner", image: null, role: "business", approvalStatus: "APPROVED" } }) });
      return;
    }
    if (url.includes("/api/mobile/auth/password")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "route-test-token", expiresAt: "2099-01-01T00:00:00.000Z", user: { id: "user-1", email: "owner@example.com", name: "Owner", image: null, role: "business", approvalStatus: "APPROVED" } }) });
      return;
    }
    if (url.includes("/api/business")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        id: "business-1", name: "Demo işletme", slug: "demo-isletme", type: "Salon", phone: null, email: null, city: null, district: null, address: null, website: null, calendarId: null, welcome_message: null, hours: {}, menu_or_services: "", faqs: [], staff: [], services: [], customers: [], checkouts: [], promotions: { receivables: [] }, bookingSettings: {}, botSettings: {}, special_instructions: null, is_active: false, test_mode: false, instagram_page_id: null, currentMembershipRole: "owner", conversations: [], appointments: [],
      }) });
      return;
    }
    if (url.includes("/api/calendar/events") || url.includes("/api/instances/list")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(url.includes("instances") ? { instances: [] } : { events: [] }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  });
}
