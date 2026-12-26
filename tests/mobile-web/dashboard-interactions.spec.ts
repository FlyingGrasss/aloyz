import { expect, test, type Page } from "@playwright/test";

test("staff setup exposes service inspection and break-hour editing", async ({ page }) => {
  await mockMobileApi(page);
  await signIn(page);
  await page.goto("/feature/setup--staff");

  await page.getByRole("button", { name: "Verdiği hizmetler" }).click();
  await expect(page.getByText("Saç kesimi", { exact: true })).toBeVisible();
  await expect(page.getByText("Çalışan hizmetleri", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Kapat" }).click();

  await page.getByRole("button", { name: "Düzenle" }).click();
  await expect(page.getByText("Öğle arası mola saatleri", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ekle" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Sil" })).toBeVisible();
});

test("service duration and price screens use dedicated editors", async ({ page }) => {
  await mockMobileApi(page);
  await signIn(page);

  await page.goto("/feature/setup--service_durations");
  await expect(page.getByText("Süreler", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Saç kesimi düzenle/ }).click();
  await expect(page.getByRole("dialog").getByText("Hizmet süresi", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Kapat" }).click();

  await page.goto("/feature/setup--service_prices");
  await expect(page.getByText("Fiyatlar", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Saç kesimi düzenle/ }).click();
  await expect(page.getByRole("dialog").getByText("Hizmet fiyatı", { exact: true })).toBeVisible();
});

test("special working hours screen exposes day-by-day editing", async ({ page }) => {
  await mockMobileApi(page);
  await signIn(page);
  await page.goto("/feature/setup--special-working-hours");

  await expect(page.getByText("Dönemsel çalışma saatleri", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Yeni dönem" }).click();
  await expect(page.getByRole("dialog").getByText("Günlük çalışma saatleri", { exact: true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Pazartesi", { exact: true })).toBeVisible();
});

test("booking settings keep the web interval and time-format choices", async ({ page }) => {
  await mockMobileApi(page);
  await signIn(page);
  await page.goto("/feature/setup--booking_settings");

  await expect(page.getByText("Online randevu ayarları", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Randevu aralığı" }).click();
  await expect(page.getByRole("button", { name: "15 dakikada bir" })).toBeVisible();
  await page.getByRole("button", { name: "15 dakikada bir" }).click();

  await page.getByRole("button", { name: "Saat formatı" }).click();
  await expect(page.getByRole("button", { name: "14:30" })).toBeVisible();
  await page.getByRole("button", { name: "14:30" }).click();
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
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ accessToken: "interaction-test-token", expiresAt: "2099-01-01T00:00:00.000Z", user: { id: "user-1", email: "owner@example.com", name: "Owner", image: null, role: "business", approvalStatus: "APPROVED" } }) });
      return;
    }
    if (url.includes("/api/business")) {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
        id: "business-1", name: "Demo işletme", slug: "demo-isletme", type: "Salon", phone: null, email: null, city: null, district: null, address: null, website: null, calendarId: null, welcome_message: null, hours: {}, menu_or_services: "", faqs: [], staff: [{ id: "staff-1", name: "Ayşe Personel", email: "ayse@example.com", phone: "", role: "Personel", accessRole: "employee", onlineBooking: true, calendarVisible: true, workingHours: {}, breakHours: [] }], services: [{ id: "service-1", name: "Saç kesimi", gender: "Unisex", duration: 45, priceType: "single", price: 500, minPrice: 0, maxPrice: 0, staffIds: ["staff-1"] }], customers: [], checkouts: [], promotions: { specialWorkingHours: [] }, bookingSettings: {}, botSettings: {}, special_instructions: null, is_active: false, test_mode: false, instagram_page_id: null, currentMembershipRole: "owner", conversations: [], appointments: [],
      }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  });
}
