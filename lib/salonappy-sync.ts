/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma JSON and Salonappy payloads are dynamic */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  fetchAllPackageSalesPage,
  fetchAllPackageSales,
  fetchBookingDetails,
  fetchRecentPackageSalesPage,
  fetchRecentPackageSales,
  fetchCurrentBookingsPage,
  fetchCurrentBookings,
  checkBookingCancellation,
  fetchPackagePayments,
  type SalonappyBookingDetail,
  type SalonappyPackageSale,
  type SalonappyPayment,
} from "@/lib/salonappy-api";
import { lockBusinessJson, incrementBusinessJsonRevision } from "@/lib/business-json-revision";
import {
  SALONAPPY_SYNC_BUSINESS_ID as BUSINESS_ID,
  initialSalonappySyncCursor,
  parseSalonappySyncCursor,
  validateStableSyncPage,
  uniqueSourceIds,
  mergePackageGroup,
  parseSafeSummary,
  nextCancellationAttempts,
  cancellationStagePayload,
  appointmentLineId,
  packageGroupAmountValid,
  restartScan,
  restartForPageError,
  stageKindsToClear,
  shouldFetchComparisonPayment,
  type SalonappySyncCursor,
} from "@/lib/salonappy-sync-jobs";
import { Prisma } from "@prisma/client";


const SERVICE_TRANSLATIONS: Record<string, string> = {
  Manicure: "Manikür",
  Pedicure: "Pedikür",
  "Fake Nails": "Protez Tırnak",
  "Permanent Nail Polish (Foot)": "Kalıcı Oje (Ayak)",
  "Permanent Nail Removal": "Kalıcı Oje Çıkarma",
  "Permanent Nail Polish (Hand)": "Kalıcı Oje (El)",
  "Eyebrow Shaping": "Kaş Alımı",
  "False Eyelashes": "Takma Kirpik",
  Nails: "Tırnak",
  "Eyelash Lifting": "Kirpik Lifting",
  "Permanent Eyeliner": "Kalıcı Eyeliner",
  "Golden Ratio Eyebrow Shaping": "Altın Oran Kaş Şekillendirme",
  "Skin Tightening": "Cilt Sıkılaştırma",
  "Laser Hair Removal (Legs)": "Lazer Epilasyon (Bacak)",
  "Laser Hair Removal (Genital)": "Lazer Epilasyon (Genital)",
  "Laser Hair Removal (Neck)": "Lazer Epilasyon (Boyun)",
  "Laser Hair Removal (Chin)": "Lazer Epilasyon (Çene)",
  "Laser Hair Removal (Upper Lips)": "Lazer Epilasyon (Üst Dudak)",
  "Laser Hair Removal (Nape)": "Lazer Epilasyon (Ense)",
  "Laser Hair Removal (Chest)": "Lazer Epilasyon (Göğüs)",
  "Laser Hair Removal (Arms)": "Lazer Epilasyon (Kol)",
  "Laser Hair Removal (Armpit)": "Lazer Epilasyon (Koltuk Altı)",
  "Laser Hair Removal (Back)": "Lazer Epilasyon (Sırt)",
  "Laser Hair Removal (Whole Body)": "Lazer Epilasyon (Tüm Vücut)",
  "Laser Hair Removal (Face)": "Lazer Epilasyon (Yüz)",
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const normalize = (value: unknown) =>
  String(value || "")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replace(/\s+/g, " ");

function normalizePhone(value: unknown) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(-10);
}

function translate(value: unknown) {
  let text = String(value || "").trim();
  for (const [from, to] of Object.entries(SERVICE_TRANSLATIONS).sort(
    (a, b) => b[0].length - a[0].length,
  )) {
    text = text.split(from).join(to);
  }
  return text;
}

function mapMethod(value: unknown, text: unknown) {
  const raw = String(value || "").toLocaleLowerCase("tr-TR");
  const label = String(text || "").toLocaleLowerCase("tr-TR");
  if (raw === "nakit" || label.includes("cash")) return "Nakit";
  if (
    raw.includes("havale") ||
    raw.includes("eft") ||
    raw.includes("transfer") ||
    label.includes("transfer")
  ) {
    return "EFT";
  }
  if (
    raw.includes("kart") ||
    raw.includes("kredi") ||
    raw.includes("card") ||
    label.includes("card")
  ) {
    return "Kredi Kartı";
  }
  if (raw.includes("online")) return "Kredi Kartı";
  return String(text || value || "Diğer").trim() || "Diğer";
}

function parseCreatedAt(value: unknown, fallbackDate: string) {
  const raw = String(value || "").trim();
  if (raw) {
    const parsed = new Date(`${raw.replace(" ", "T")}+03:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const fallback = new Date(`${fallbackDate}T00:00:00+03:00`);
  return Number.isNaN(fallback.getTime())
    ? new Date().toISOString()
    : fallback.toISOString();
}

function turkeyDate(offsetDays = 0) {
  const shifted = Date.now() + (3 * 60 + offsetDays * 1440) * 60 * 1000;
  return new Date(shifted).toISOString().slice(0, 10);
}

function sessionFromEvent(eventId: string) {
  const match = String(eventId).match(
    /^salonappy:(\d+):(?:(?:calendar|summary):)?([^:]+)/,
  );
  return match ? match[2] : null;
}

function groupIdOf(sale: any) {
  const match = String(sale.id).match(/^(\d+)(?:-|$)/);
  return match ? match[1] : null;
}

function minutes(value: unknown) {
  const match = String(value || "").match(/(\d{1,2}):(\d{2})/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

function clock(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function models(row: SalonappyPackageSale): any[] {
  if (Array.isArray(row.group_items) && row.group_items.length > 0) {
    return row.group_items;
  }
  return [row];
}

function allocatePayments(payments: SalonappyPayment[], weights: number[]) {
  const perRow: Array<Array<{ id: string; date: string; amount: number; method: string }>> =
    weights.map(() => []);
  if (weights.length === 0) return perRow;
  const weightSum = weights.reduce((sum, value) => sum + value, 0);
  for (const payment of payments) {
    const amount = Number(payment.amount) || 0;
    if (amount <= 0 || !payment.date) continue;
    let remaining = round2(amount);
    for (let index = 0; index < weights.length - 1; index += 1) {
      const weight = weightSum > 0 ? weights[index] / weightSum : 1 / weights.length;
      let part = round2(amount * weight);
      if (part > remaining) part = remaining;
      if (part > 0) {
        perRow[index].push({
          id: String(payment.id),
          date: String(payment.date),
          amount: part,
          method: mapMethod(payment.payment_method, payment.payment_method_text),
        });
      }
      remaining = round2(remaining - part);
    }
    if (remaining > 0) {
      perRow[weights.length - 1].push({
        id: String(payment.id),
        date: String(payment.date),
        amount: remaining,
        method: mapMethod(payment.payment_method, payment.payment_method_text),
      });
    }
  }
  const paymentTotal = round2(
    payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
  );
  const targetTotal = round2(weights.reduce((sum, value) => sum + value, 0));
  if (Math.abs(paymentTotal - targetTotal) < 0.01) {
    perRow.forEach((rowPayments, index) => {
      const current = round2(rowPayments.reduce((sum, payment) => sum + payment.amount, 0));
      const diff = round2(weights[index] - current);
      if (Math.abs(diff) < 0.005) return;
      const adjustable = rowPayments
        .filter((payment) => payment.amount + diff >= 0)
        .sort((left, right) => right.amount - left.amount)[0];
      if (adjustable) adjustable.amount = round2(adjustable.amount + diff);
    });
  }
  return perRow;
}

type BuiltState = {
  appointments: any[];
  cancelIds: string[];
  newlyCanceledRows: number;
  promotions: any;
  customers: any[];
  changed: boolean;
  summary: SyncSummary;
};

export type SyncSummary = {
  currentBookings: number;
  newSessions: number;
  newAppointmentLines: number;
  newlyCanceledSessions: number;
  newlyCanceledRows: number;
  retainedEarlierToday: number;
  packageWindowStart: string;
  packageWindowEnd: string;
  sourcePackageGroups: number;
  newPackageGroups: number;
  newPackageRows: number;
  newPackageTotal: number;
  newPackagePaid: number;
  newCustomers: number;
  updatedPackageGroups: number;
  updatedPackageAmount: number;
  totalPackageSales: number;
};

function buildState(args: {
  business: any;
  appointments: any[];
  currentSessions: Set<string>;
  details: Record<string, SalonappyBookingDetail>;
  tomorrow: string;
  sourceGroups: Map<string, SalonappyPackageSale>;
  payments: Record<string, { totalPayment: number; payments: SalonappyPayment[] }>;
  today: string;
  packageWindowStart: string;
  currentBookings: number;
}): BuiltState {
  const { business, appointments, currentSessions, details, tomorrow } = args;
  const promotions = business.promotions && typeof business.promotions === "object" ? business.promotions : {};
  const sales: any[] = Array.isArray(promotions.packageSales) ? promotions.packageSales : [];
  const customers: any[] = Array.isArray(business.customers) ? business.customers : [];
  const services: any[] = Array.isArray(business.services) ? business.services : [];
  const staff: any[] = Array.isArray(business.staff) ? business.staff : [];

  const serviceByName = new Map(services.map((item) => [normalize(item.name), item]));
  const staffByName = new Map(staff.map((item) => [normalize(item.name), item]));
  const customerByPhone = new Map<string, any>();
  const customerByName = new Map<string, any>();
  for (const customer of customers) {
    const phone = normalizePhone(customer.phone);
    if (phone) customerByPhone.set(phone, customer);
    customerByName.set(normalize(customer.name), customer);
  }

  const dbGroups = new Map<string, any[]>();
  for (const sale of sales) {
    const groupId = groupIdOf(sale);
    if (!groupId) continue;
    const rows = dbGroups.get(groupId) || [];
    rows.push(sale);
    dbGroups.set(groupId, rows);
  }

  const appointmentsToCreate: any[] = [];
  for (const [session, detail] of Object.entries(details)) {
    if (!detail?.details || detail.details.is_cancelled) continue;
    const header = detail.details;
    const lines = Array.isArray(detail.services) ? detail.services : [];
    const groups = new Map<string, any[]>();
    for (const line of lines) {
      const key = String(line.staff_id || "unassigned");
      const group = groups.get(key) || [];
      group.push(line);
      groups.set(key, group);
    }
    for (const groupLines of groups.values()) {
      let cursor = minutes(header.time_text_24 || header.time_text);
      for (const line of groupLines) {
        const serviceName = translate(line.service_text);
        const service = serviceByName.get(normalize(serviceName));
        const member = staffByName.get(normalize(line.staff_name));
        const time = clock(cursor);
        cursor += Math.max(5, Number(line.duration) || 30);
        appointmentsToCreate.push({
          businessId: BUSINESS_ID,
          eventId: `salonappy:146599:${session}:${appointmentLineId(line)}`,
          customerName: String(header.client_name || ""),
          phone: normalizePhone(header.client_phone_number),
          date: String(header.date || ""),
          time,
          serviceId: service?.id || null,
          staffId: member?.id || null,
          description: [
            serviceName,
            line.staff_name,
            header.notes,
            `Salonappy #${session}`,
          ]
            .filter(Boolean)
            .join(" · "),
          status: "CONFIRMED",
          source: "salonappy",
          createdAt: parseCreatedAt(header.created_at, String(header.date || "")),
        });
      }
    }
  }

  const missingSessionRows = new Map<string, any[]>();
  for (const appointment of appointments) {
    const session = sessionFromEvent(String(appointment.eventId));
    if (!session || currentSessions.has(session)) continue;
    const rows = missingSessionRows.get(session) || [];
    rows.push(appointment);
    missingSessionRows.set(session, rows);
  }
  let newlyCanceledRows = 0;
  const cancelIds: string[] = [];
  let newlyCanceledSessions = 0;
  for (const [, rows] of missingSessionRows) {
    if (!rows.length || rows[0].date < tomorrow) continue;
    const fresh = rows.filter((row) => row.status !== "CANCELED");
    if (fresh.length === 0) continue;
    newlyCanceledSessions += 1;
    newlyCanceledRows += fresh.length;
    cancelIds.push(...fresh.map((row) => row.id));
  }
  const retainedEarlierToday = [...missingSessionRows.values()].reduce(
    (sum, rows) =>
      sum +
      (rows.length && rows[0].date < tomorrow
        ? rows.filter((row) => row.status !== "CANCELED").length
        : 0),
    0,
  );

  const nextSales: any[] = [];
  let newPackageGroups = 0;
  let newPackageRows = 0;
  let newPackageTotal = 0;
  let newPackagePaid = 0;
  let newCustomers = 0;

  for (const [groupId, row] of args.sourceGroups) {
    if (dbGroups.has(groupId)) continue;
    const data = args.payments[groupId];
    if (!data) continue;
    const items = models(row);
    const amounts = items.map((item) => Number(item.total_amount) || 0);
    const sourceTotal = round2(amounts.reduce((sum, amount) => sum + amount, 0));
    if (!packageGroupAmountValid(items, sourceTotal)) throw new Error("invalid-package-group-amount");
    const phone = normalizePhone(row.client_phone_number_local || row.client_phone_number);
    let customer = phone
      ? customerByPhone.get(phone) || null
      : customerByName.get(normalize(row.client_name)) || null;
    if (!customer) {
      customer = {
        id: randomUUID(),
        name: String(row.client_name || "").trim(),
        tags: [],
        email: "",
        notes: "",
        phone,
        gender: "Belirtilmemiş",
        birthDate: "",
        fileNumber: "",
        countryCode: "+90",
        discountRate: 0,
        discountEnabled: false,
        instagramUsername: "",
      };
      customers.push(customer);
      if (phone) customerByPhone.set(phone, customer);
      customerByName.set(normalize(customer.name), customer);
      newCustomers += 1;
    }
    const sellerText = String(row.seller_text || "").trim();
    const seller =
      sellerText && sellerText.toLocaleLowerCase("tr-TR") !== "salon"
        ? staffByName.get(normalize(sellerText)) || null
        : null;
    const perRow = allocatePayments(data.payments, amounts);
    items.forEach((item, index) => {
      const sourceName = translate(item.service_text).trim();
      const service = serviceByName.get(normalize(sourceName));
      const quantity = Math.max(0, Number(item.quantity) || 0);
      const rawRemaining = Number(item.remaining_usage);
      const remaining = Number.isFinite(rawRemaining)
        ? Math.min(quantity, Math.max(0, rawRemaining))
        : quantity;
      const used = Math.max(0, quantity - remaining);
      const rowPayments = perRow[index];
      const rowPaid = round2(rowPayments.reduce((sum, payment) => sum + payment.amount, 0));
      const saleId = items.length === 1 ? groupId : `${groupId}-${item.id}`;
      nextSales.push({
        id: saleId,
        date: String(row.date || ""),
        lines: [
          {
            id: String(item.id),
            name: service?.name || sourceName,
            used,
            amount: Number(item.total_amount) || 0,
            quantity,
            packageId: "",
            remaining,
            serviceId: service?.id || "",
            packageType: "Seans",
            usedCheckoutIds: [],
          },
        ],
        notes: String(row.notes || ""),
        total: Number(item.total_amount) || 0,
        payments: rowPayments,
        sellerId: seller?.id || "",
        createdAt: parseCreatedAt(row.created_at, String(row.date || "")),
        createdBy: String(row.created_by || "Salonappy"),
        hasExpiry: false,
        customerId: customer.id,
        paidAmount: rowPaid,
        customerName: String(row.client_name || ""),
        paymentMethod: rowPayments.length > 0 ? rowPayments[rowPayments.length - 1].method : "",
        createReceivable: false,
        openPaymentWindow: false,
      });
    });
    newPackageGroups += 1;
    newPackageRows += items.length;
    newPackageTotal = round2(newPackageTotal + sourceTotal);
    newPackagePaid = round2(newPackagePaid + data.totalPayment);
  }

  let updatedPackageGroups = 0;
  let updatedPackageAmount = 0;
  for (const [groupId, rows] of dbGroups) {
    const data = args.payments[groupId];
    if (!data) continue;
    const currentPaid = round2(
      rows.reduce((sum, sale) => sum + (Number(sale.paidAmount) || 0), 0),
    );
    const sourcePaid = round2(data.totalPayment);
    if (sourcePaid <= currentPaid + 0.01) continue;
    const weights = rows.map((sale) => Math.max(0, Number(sale.total) || 0));
    const perRow = allocatePayments(data.payments, weights);
    rows.forEach((sale, index) => {
      const rowPayments = perRow[index];
      sale.payments = rowPayments;
      sale.paidAmount = round2(rowPayments.reduce((sum, payment) => sum + payment.amount, 0));
      sale.paymentMethod =
        rowPayments.length > 0 ? rowPayments[rowPayments.length - 1].method : "";
    });
    updatedPackageGroups += 1;
    updatedPackageAmount = round2(updatedPackageAmount + sourcePaid - currentPaid);
  }

  promotions.packageSales = [...nextSales, ...sales];
  business.customers = customers;
  business.promotions = promotions;

  const summary: SyncSummary = {
    currentBookings: args.currentBookings,
    newSessions: Object.keys(details).length,
    newAppointmentLines: appointmentsToCreate.length,
    newlyCanceledSessions,
    newlyCanceledRows,
    retainedEarlierToday,
    packageWindowStart: args.packageWindowStart,
    packageWindowEnd: args.today,
    sourcePackageGroups: args.sourceGroups.size,
    newPackageGroups,
    newPackageRows,
    newPackageTotal,
    newPackagePaid,
    newCustomers,
    updatedPackageGroups,
    updatedPackageAmount,
    totalPackageSales: promotions.packageSales.length,
  };

  const changed =
    appointmentsToCreate.length > 0 ||
    cancelIds.length > 0 ||
    nextSales.length > 0 ||
    updatedPackageGroups > 0 ||
    newCustomers > 0;

  return {
    appointments: appointmentsToCreate,
    cancelIds,
    newlyCanceledRows,
    promotions,
    customers,
    changed,
    summary,
  };
}

export async function runSalonappySync(): Promise<SyncSummary> {
  const today = turkeyDate();
  const tomorrow = turkeyDate(1);

  const initial = await prisma.business.findUnique({
    where: { id: BUSINESS_ID },
    select: { promotions: true, customers: true, services: true, staff: true },
  });
  if (!initial) throw new Error("İşletme bulunamadı");
  const sales: any[] = Array.isArray((initial.promotions as any)?.packageSales)
    ? (initial.promotions as any).packageSales
    : [];
  const datedSales = sales
    .filter((sale) => groupIdOf(sale))
    .map((sale) => String(sale.date || ""))
    .filter(Boolean)
    .sort();
  const packageWindowStart = datedSales.length
    ? datedSales[datedSales.length - 1]
    : turkeyDate(-7);

  const initialAppointments = await prisma.appointmentTrack.findMany({
    where: {
      businessId: BUSINESS_ID,
      date: { gte: today },
      source: "salonappy",
    },
    select: { id: true, eventId: true, date: true, status: true },
  });
  const initialSessions = new Set<string>();
  for (const appointment of initialAppointments) {
    const session = sessionFromEvent(String(appointment.eventId));
    if (session) initialSessions.add(session);
  }

  const [currentBookings, windowRows] = await Promise.all([
    fetchCurrentBookings(today),
    fetchRecentPackageSales(packageWindowStart, today),
  ]);
  const currentSessions = new Set(
    currentBookings.map((row) => String(row.session)),
  );
  const extraSessions = [...new Set(
    currentBookings
      .map((row) => String(row.session))
      .filter((session) => !initialSessions.has(session)),
  )];
  const details: Record<string, SalonappyBookingDetail> = {};
  for (let offset = 0; offset < extraSessions.length; offset += 100) {
    Object.assign(details, await fetchBookingDetails(extraSessions.slice(offset, offset + 100)));
  }

  const groupedWindowRows: SalonappyPackageSale[] = [];
  const groupedById = new Map<string, SalonappyPackageSale>();
  for (const row of windowRows) {
    const groupId = String(row.group_id || row.id);
    const line = {
      id: row.id,
      service_id: row.service_id,
      service_text: row.service_text,
      quantity: row.quantity,
      total_amount: row.total_amount,
      remaining_usage: row.remaining_usage as string | number | undefined,
      type: row.type,
    };
    const existing = groupedById.get(groupId);
    if (existing) {
      const items = Array.isArray(existing.group_items) ? existing.group_items : [];
      existing.group_items = [...items, line];
    } else {
      const grouped = { ...row, group_items: [line] } as SalonappyPackageSale;
      groupedById.set(groupId, grouped);
      groupedWindowRows.push(grouped);
    }
  }

  const importGroups = new Map<string, SalonappyPackageSale>();
  for (const row of groupedWindowRows) {
    const groupId = String(row.group_id || row.id);
    const existing = importGroups.get(groupId);
    if (!existing || models(row).length > models(existing).length) {
      importGroups.set(groupId, row);
    }
  }
  let comparisonGroups = importGroups;
  try {
    const allRows = await fetchAllPackageSales(1);
    const fullGroups = new Map<string, SalonappyPackageSale>();
    for (const row of allRows) {
      const groupId = String(row.group_id || row.id);
      const existing = fullGroups.get(groupId);
      if (!existing || models(row).length > models(existing).length) {
        fullGroups.set(groupId, row);
      }
    }
    comparisonGroups = fullGroups;
  } catch (error) {
    console.warn(
      "package list comparison skipped:",
      error instanceof Error ? error.message : error,
    );
  }
  const initialDbGroups = new Map<string, any[]>();
  for (const sale of sales) {
    const groupId = groupIdOf(sale);
    if (!groupId) continue;
    const rows = initialDbGroups.get(groupId) || [];
    rows.push(sale);
    initialDbGroups.set(groupId, rows);
  }
  const paymentTargets = new Set<string>();
  for (const groupId of importGroups.keys()) paymentTargets.add(groupId);
  for (const [groupId, row] of comparisonGroups) {
    const dbRows = initialDbGroups.get(groupId) || [];
    if (dbRows.length === 0) continue;
    const sourcePaid = Number(row.paid_amount) || 0;
    const dbPaid = dbRows.reduce(
      (sum, sale) => sum + (Number(sale.paidAmount) || 0),
      0,
    );
    if (sourcePaid > dbPaid + 0.01) paymentTargets.add(groupId);
  }
  const payments = await fetchPackagePayments([...paymentTargets]);

  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Business" WHERE id = ${BUSINESS_ID} FOR UPDATE`;
      const business = await tx.business.findUnique({ where: { id: BUSINESS_ID } });
      if (!business) throw new Error("İşletme bulunamadı");
      const appointments = await tx.appointmentTrack.findMany({
        where: { businessId: BUSINESS_ID, date: { gte: today }, source: "salonappy" },
        select: { id: true, eventId: true, date: true, status: true },
      });
      const built = buildState({
        business,
        appointments,
        currentSessions,
        details,
        tomorrow,
        sourceGroups: importGroups,
        payments,
        today,
        packageWindowStart,
        currentBookings: currentBookings.length,
      });

      if (built.cancelIds.length > 0) {
        await tx.appointmentTrack.updateMany({
          where: { id: { in: built.cancelIds } },
          data: { status: "CANCELED" },
        });
      }
      if (built.appointments.length > 0) {
        await tx.appointmentTrack.createMany({
          data: built.appointments,
          skipDuplicates: true,
        });
      }
      if (built.changed) {
        await tx.business.update({
          where: { id: BUSINESS_ID },
          data: { promotions: built.promotions, customers: built.customers },
        });
      }
      return built.summary;
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

const LEASE_MS = 9_000;
const PAGE_SIZE = 100;
const RETRY_LIMIT = 5;
const utcDate = (days = 0) => new Date(Date.now() + (3 * 60 + days * 1440) * 60_000).toISOString().slice(0, 10);
type StageKind = "booking_page" | "booking_detail" | "booking_cancel_check" | "package_group" | "package_payment" | "appointment_input";
const stage = (tx: any, jobId: string, kind: StageKind, sourceId: string, payload: unknown) =>
  tx.salonappySyncStage.upsert({
    where: { jobId_kind_sourceId: { jobId, kind, sourceId } },
    create: { jobId, kind, sourceId, payload: payload as Prisma.InputJsonValue },
    update: { payload: payload as Prisma.InputJsonValue },
  });

async function fencedCheckpoint(jobId: string, token: string, cursor: SalonappySyncCursor, writes: Array<{ kind: StageKind; sourceId: string; payload: unknown }> = []) {
  await prisma.$transaction(async (tx) => {
    for (const item of writes) await stage(tx, jobId, item.kind, item.sourceId, item.payload);
    await ownedUpdate(jobId, token, {
      cursor, phase: cursor.phase,
      progress: Math.min(95, Math.floor((["booking_scan","booking_details","booking_cancel_check","recent_packages","package_comparison","package_payments","apply"].indexOf(cursor.phase) + 1) * 12)),
      retryCount: 0, lastErrorCode: null, lastErrorMessage: null, leaseToken: null, leaseExpiresAt: null,
    }, tx);
  }, { timeout: 8_000, maxWait: 2_000 });
}

async function restartOrFailScan(jobId: string, token: string, cursor: SalonappySyncCursor, kind: "booking" | "recentPackage" | "comparison") {
  const next = restartScan(cursor, kind, 2);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SalonappySyncJob" WHERE id = ${jobId} AND "businessId" = ${BUSINESS_ID} FOR UPDATE`;
    if (!next) {
      await tx.salonappySyncStage.deleteMany({ where: { jobId } });
      await ownedUpdate(jobId, token, {
        status: "failed", phase: "failed", progress: 100,
        lastErrorCode: "SOURCE_CHANGED",
        lastErrorMessage: "Source data changed during sync. Start again.",
        completedAt: new Date(), leaseToken: null, leaseExpiresAt: null,
      }, tx);
      return;
    }
    const kinds = stageKindsToClear(kind);
    await tx.salonappySyncStage.deleteMany({
      where: {
        jobId,
        kind: { in: kinds },
        ...(kind === "comparison" ? { sourceId: { startsWith: "comparison:" } } : {}),
      },
    });
    await ownedUpdate(jobId, token, {
      cursor: next, phase: next.phase, retryCount: 0, lastErrorCode: null, lastErrorMessage: null,
      leaseToken: null, leaseExpiresAt: null,
    }, tx);
  }, { timeout: 5_000, maxWait: 2_000 });
}

export async function startOrResumeSalonappySyncJob() {
  const active = () => prisma.salonappySyncJob.findFirst({
    where: { businessId: BUSINESS_ID, status: { in: ["queued", "running"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, status: true, phase: true, progress: true },
  });
  const existing = await active();
  if (existing) return { jobId: existing.id, status: existing.status, phase: existing.phase, progress: existing.progress };
  try {
    const row = await prisma.salonappySyncJob.create({
      data: { businessId: BUSINESS_ID, cursor: initialSalonappySyncCursor() },
      select: { id: true, status: true, phase: true, progress: true },
    });
    return { jobId: row.id, status: row.status, phase: row.phase, progress: row.progress };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await active();
      if (raced) return { jobId: raced.id, status: raced.status, phase: raced.phase, progress: raced.progress };
    }
    throw error;
  }
}

export async function getSalonappySyncJobStatus(jobId: string) {
  const row = await prisma.salonappySyncJob.findFirst({
    where: { id: jobId, businessId: BUSINESS_ID },
    select: { id: true, status: true, phase: true, progress: true, completionSummary: true },
  });
  if (!row) throw new Error("sync-job-not-found");
  return { jobId: row.id, status: row.status, phase: row.phase, progress: row.progress, summary: parseSafeSummary(row.completionSummary) };
}

async function ownedUpdate(jobId: string, token: string, data: any, db: any = prisma) {
  const now = new Date();
  const result = await db.salonappySyncJob.updateMany({
    where: { id: jobId, businessId: BUSINESS_ID, status: "running", leaseToken: token, leaseExpiresAt: { gt: now } },
    data,
  });
  if (!result.count) throw new Error("sync-lease-lost");
}

/** One continuation claims one bounded phase unit and checkpoints it under its fencing token. */
export async function advanceSalonappySyncJob(jobId: string) {
  const token = randomUUID();
  const now = new Date();
  const claimed = await prisma.salonappySyncJob.updateMany({
    where: {
      id: jobId, businessId: BUSINESS_ID,
      OR: [{ status: "queued" }, { status: "running", leaseExpiresAt: { lt: now } }],
    },
    data: { status: "running", leaseToken: token, leaseExpiresAt: new Date(Date.now() + LEASE_MS), startedAt: now },
  });
  if (!claimed.count) return getSalonappySyncJobStatus(jobId);
  try {
    const job = await prisma.salonappySyncJob.findFirst({ where: { id: jobId, businessId: BUSINESS_ID, status: "running", leaseToken: token } });
    if (!job) throw new Error("sync-lease-lost");
    const cursor: SalonappySyncCursor = parseSalonappySyncCursor(job.cursor);
    if (job.leaseExpiresAt && job.leaseExpiresAt.getTime() <= Date.now()) throw new Error("sync-lease-expired");
    const today = utcDate();
    const b = await prisma.business.findUnique({ where: { id: BUSINESS_ID }, select: { promotions: true, customers: true } });
    if (!b) throw new Error("business-not-found");
    const sales: any[] = Array.isArray((b.promotions as any)?.packageSales) ? (b.promotions as any).packageSales : [];
    const dates = sales.filter((s) => groupIdOf(s)).map((s) => String(s.date || "")).filter(Boolean).sort();
    const packageStart = dates.at(-1) || utcDate(-7);
    let next = cursor;
    if (cursor.phase === "booking_scan") {
      const page = await fetchCurrentBookingsPage(today, cursor.bookingOffset, PAGE_SIZE, { attempts: 1, timeoutMs: 1800 });
      let progress;
      try { progress = validateStableSyncPage(page, cursor.bookingOffset, PAGE_SIZE, cursor.bookingTotal); }
      catch (error) {
        const restart = restartForPageError(cursor, "booking", error instanceof Error ? error.message : "");
        if (!restart) throw error;
        await restartOrFailScan(jobId, token, cursor, "booking");
        return getSalonappySyncJobStatus(jobId);
      }
      const writes = [];
        const ids = new Set<string>();
        const priorIds = new Set((await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_page" }, select: { sourceId: true } })).map((r) => r.sourceId));
      for (const row of page.rows) {
        const id = String(row.session);
        if (!id || id === "undefined" || ids.has(id) || priorIds.has(id)) throw new Error("invalid-booking-row");
        ids.add(id);
        writes.push({ kind: "booking_page" as const, sourceId: id, payload: { session: id, date: row.date } });
      }
      next = { ...cursor, bookingOffset: progress.nextOffset, bookingTotal: progress.total, phase: progress.done ? "booking_details" : cursor.phase };
      await fencedCheckpoint(jobId, token, next, writes);
      return getSalonappySyncJobStatus(jobId);
    } else if (cursor.phase === "booking_details") {
      const bookings = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_page" }, select: { sourceId: true } });
      const existingStages = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_detail" }, select: { sourceId: true } });
      const existing = await prisma.appointmentTrack.findMany({
        where: { businessId: BUSINESS_ID, source: "salonappy", date: { gte: today } },
        select: { eventId: true },
      });
      const have = new Set<string>(existing.map((a) => sessionFromEvent(a.eventId)).filter((x): x is string => Boolean(x)));
      const haveDetail = new Set(existingStages.map((x) => x.sourceId));
      const targets = uniqueSourceIds(bookings.map((x) => x.sourceId)).filter((x) => !have.has(x) && !haveDetail.has(x)).slice(0, 4);
        const details = await fetchBookingDetails(targets, { attempts: 1, timeoutMs: 1800 });
      const writes = [];
      for (const id of targets) {
        const detail = details[id];
        if (!detail?.details || !Array.isArray(detail.services)) throw new Error("invalid-booking-detail");
        writes.push({ kind: "booking_detail" as const, sourceId: id, payload: detail });
      }
      const all = uniqueSourceIds(bookings.map((x) => x.sourceId));
      const remaining = all.filter((x) => !have.has(x) && !haveDetail.has(x) && !targets.includes(x));
      next = { ...cursor, phase: remaining.length ? cursor.phase : "booking_cancel_check" };
      await fencedCheckpoint(jobId, token, next, writes);
      return getSalonappySyncJobStatus(jobId);
    } else if (cursor.phase === "booking_cancel_check") {
      const omissions = await prisma.appointmentTrack.findMany({ where: { businessId: BUSINESS_ID, source: "salonappy", date: { gte: today } }, select: { eventId: true, date: true } });
      const listed = new Set((await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_page" }, select: { sourceId: true } })).map((r) => r.sourceId));
      const candidates = uniqueSourceIds(omissions.filter((r) => r.date > today).map((r) => sessionFromEvent(r.eventId)).filter((s): s is string => typeof s === "string" && !listed.has(s)));
      const checkedRows = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_cancel_check" }, select: { sourceId: true, payload: true } });
      const cancelled = new Set(checkedRows.filter((r) => (r.payload as any).outcome === "cancelled").map((r) => r.sourceId));
      const states = checkedRows.map((r) => ({ sourceId: r.sourceId, outcome: String((r.payload as any).outcome), attempts: Number((r.payload as any).attempts) || 0 }));
      const ids = nextCancellationAttempts(candidates.filter((id) => !cancelled.has(id)), states, 4, 3);
      if (ids.length) {
        const outcomes = await checkBookingCancellation(ids, { attempts: 1, timeoutMs: 1800 });
        const writes = ids.map((id) => {
          const prior = checkedRows.find((row) => row.sourceId === id)?.payload;
          return { kind: "booking_cancel_check" as const, sourceId: id, payload: cancellationStagePayload(prior, outcomes[id] || "indeterminate") };
        });
        await fencedCheckpoint(jobId, token, cursor, writes);
        return getSalonappySyncJobStatus(jobId);
      } else next = { ...cursor, phase: "recent_packages" };
    } else if (cursor.phase === "recent_packages") {
      const page = await fetchRecentPackageSalesPage(packageStart, today, cursor.recentPackageOffset, PAGE_SIZE, { attempts: 1, timeoutMs: 1800 });
      let p;
      try { p = validateStableSyncPage(page, cursor.recentPackageOffset, PAGE_SIZE, cursor.recentPackageTotal); }
      catch (error) {
        const restart = restartForPageError(cursor, "recentPackage", error instanceof Error ? error.message : "");
        if (!restart) throw error;
        await restartOrFailScan(jobId, token, cursor, "recentPackage");
        return getSalonappySyncJobStatus(jobId);
      }
      const grouped = new Map<string, SalonappyPackageSale>();
      for (const row of page.rows) {
        if (row.is_valid === false || (row as any).deleted_at) continue;
        const id = String(row.group_id || row.id);
        if (!id) throw new Error("invalid-package-row");
        const previous = grouped.get(id);
        const line = { id: row.id, service_id: row.service_id, service_text: row.service_text, quantity: row.quantity, total_amount: row.total_amount, remaining_usage: row.remaining_usage as string | number | undefined, type: row.type };
        if (previous) grouped.set(id, mergePackageGroup(previous, { ...row, group_items: [line] }));
        else grouped.set(id, { ...row, group_items: [line] });
      }
      const writes = [];
      for (const [id, row] of grouped) {
        const old = await prisma.salonappySyncStage.findUnique({ where: { jobId_kind_sourceId: { jobId, kind: "package_group", sourceId: id } }, select: { payload: true } });
        writes.push({ kind: "package_group" as const, sourceId: id, payload: mergePackageGroup(old?.payload as SalonappyPackageSale | null, row) });
      }
      next = { ...cursor, recentPackageOffset: p.nextOffset, recentPackageTotal: p.total, phase: p.done ? "package_comparison" : cursor.phase };
      await fencedCheckpoint(jobId, token, next, writes);
      return getSalonappySyncJobStatus(jobId);
    } else if (cursor.phase === "package_comparison") {
      // Comparison is optional only after a complete scan; failures are resumed or terminal.
      try {
        const page = await fetchAllPackageSalesPage(cursor.comparisonOffset, PAGE_SIZE, { attempts: 1, timeoutMs: 2500 });
        let p;
        try { p = validateStableSyncPage(page, cursor.comparisonOffset, PAGE_SIZE, cursor.comparisonTotal); }
        catch (error) {
          const restart = restartForPageError(cursor, "comparison", error instanceof Error ? error.message : "");
          if (!restart) throw error;
          await restartOrFailScan(jobId, token, cursor, "comparison");
          return getSalonappySyncJobStatus(jobId);
        }
        const groups = new Map<string, SalonappyPackageSale>();
        for (const row of page.rows) {
          const id = String(row.group_id || row.id);
          const existing = groups.get(id);
          const line = { id: row.id, service_id: row.service_id, service_text: row.service_text, quantity: row.quantity, total_amount: row.total_amount, remaining_usage: row.remaining_usage as string | number | undefined, type: row.type };
          groups.set(id, mergePackageGroup(existing || null, { ...row, group_items: [line] }));
        }
        const writes = [];
        for (const [id, row] of groups) {
          const sourceId = `comparison:${id}`;
          const old = await prisma.salonappySyncStage.findUnique({ where: { jobId_kind_sourceId: { jobId, kind: "package_group", sourceId } }, select: { payload: true } });
          writes.push({ kind: "package_group" as const, sourceId, payload: mergePackageGroup(old?.payload as SalonappyPackageSale | null, row) });
        }
        next = { ...cursor, comparisonOffset: p.nextOffset, comparisonTotal: p.total, comparisonComplete: p.done, phase: p.done ? "package_payments" : cursor.phase };
        await fencedCheckpoint(jobId, token, next, writes);
        return getSalonappySyncJobStatus(jobId);
      } catch (error) {
        if (!(error instanceof Error) || (error.message !== "invalid-sync-page" && error.message !== "sync-page-total-changed")) throw error;
        const restart = restartForPageError(cursor, "comparison", error.message);
        if (!restart) throw error;
        await restartOrFailScan(jobId, token, cursor, "comparison");
        return getSalonappySyncJobStatus(jobId);
      }
    } else if (cursor.phase === "package_payments") {
      const staged = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "package_group" }, select: { sourceId: true, payload: true } });
      const recentIds = new Set(staged.filter((s) => !s.sourceId.startsWith("comparison:")).map((s) => s.sourceId));
      if (cursor.comparisonComplete) {
        const businessNow = await prisma.business.findUnique({ where: { id: BUSINESS_ID }, select: { promotions: true } });
        const dbSales: any[] = Array.isArray((businessNow?.promotions as any)?.packageSales) ? (businessNow!.promotions as any).packageSales : [];
        const currentPaid = new Map<string, number>();
        for (const sale of dbSales) {
          const id = groupIdOf(sale);
          if (id) currentPaid.set(id, (currentPaid.get(id) || 0) + (Number(sale.paidAmount) || 0));
        }
        for (const row of staged.filter((x) => x.sourceId.startsWith("comparison:"))) {
          const id = row.sourceId.slice("comparison:".length);
          if (shouldFetchComparisonPayment(cursor.comparisonComplete, Number((row.payload as SalonappyPackageSale).paid_amount) || 0, currentPaid.get(id) || 0)) recentIds.add(id);
        }
      }
      const idSet = recentIds;
      const paidRows = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "package_payment" }, select: { sourceId: true } });
      const alreadyPaid = new Set(paidRows.map((s) => s.sourceId));
      const targets = uniqueSourceIds([...idSet]).filter((id) => !alreadyPaid.has(id)).slice(0, 4);
      if (targets.length) {
        const payments = await fetchPackagePayments(targets, { attempts: 1, timeoutMs: 1800 });
        for (const id of targets) {
          const result = payments[id];
          if (!result || !Number.isFinite(result.totalPayment) || !Array.isArray(result.payments)) throw new Error("invalid-package-payment");
          // Missing responses fail the step; no zero payment is staged.
        }
        const done = await prisma.salonappySyncStage.findMany({ where: { jobId, kind: "package_payment" }, select: { sourceId: true } });
        const have = new Set(done.map((x) => x.sourceId));
        const writes = targets.map((id) => ({ kind: "package_payment" as const, sourceId: id, payload: payments[id] }));
        next = { ...cursor, phase: [...idSet].every((id) => have.has(id) || targets.includes(id)) ? "apply" : cursor.phase };
        await fencedCheckpoint(jobId, token, next, writes);
        return getSalonappySyncJobStatus(jobId);
      } else next = { ...cursor, phase: "apply" };
    } else if (cursor.phase === "apply") {
      const [pages, detailRows, cancellationRows, groups, paymentRows] = await Promise.all([
        prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_page" }, select: { sourceId: true } }),
        prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_detail" }, select: { sourceId: true, payload: true } }),
        prisma.salonappySyncStage.findMany({ where: { jobId, kind: "booking_cancel_check" }, select: { sourceId: true, payload: true } }),
        prisma.salonappySyncStage.findMany({ where: { jobId, kind: "package_group" }, select: { sourceId: true, payload: true } }),
        prisma.salonappySyncStage.findMany({ where: { jobId, kind: "package_payment" }, select: { sourceId: true, payload: true } }),
      ]);
      const activeSessions = new Set(pages.map((r) => r.sourceId));
      const details: Record<string, SalonappyBookingDetail> = {};
      for (const r of detailRows) details[r.sourceId] = r.payload as SalonappyBookingDetail;
      const outcomes = new Map(cancellationRows.map((r) => [r.sourceId, (r.payload as any).outcome]));
      const sourceGroups = new Map(groups.filter((r) => !r.sourceId.startsWith("comparison:")).map((r) => [r.sourceId, r.payload as SalonappyPackageSale]));
      const paymentMap: Record<string, { totalPayment: number; payments: SalonappyPayment[] }> = {};
      for (const r of paymentRows) paymentMap[r.sourceId] = r.payload as any;
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SalonappySyncJob" WHERE id = ${jobId} AND "businessId" = ${BUSINESS_ID} FOR UPDATE`;
        await ownedUpdate(jobId, token, { updatedAt: new Date() }, tx);
        const business = await lockBusinessJson(tx, BUSINESS_ID);
        if (!business) throw new Error("business-not-found");
        const appointments = await tx.appointmentTrack.findMany({ where: { businessId: BUSINESS_ID, date: { gte: today }, source: "salonappy" }, select: { id: true, eventId: true, date: true, status: true } });
        const confirmed = buildState({
          business, appointments, currentSessions: activeSessions, details, tomorrow: utcDate(1),
          sourceGroups, payments: paymentMap, today, packageWindowStart: packageStart, currentBookings: activeSessions.size,
        });
        const explicitCancelledIds = appointments.filter((a) => {
          const session = sessionFromEvent(a.eventId);
          return session && outcomes.get(session) === "cancelled" && a.date > today && a.status !== "CANCELED";
        }).map((a) => a.id);
        const legacyCancelledIds = confirmed.cancelIds.filter((id) => explicitCancelledIds.includes(id));
        const changed = confirmed.changed || legacyCancelledIds.length > 0;
        if (legacyCancelledIds.length) await tx.appointmentTrack.updateMany({ where: { businessId: BUSINESS_ID, id: { in: legacyCancelledIds } }, data: { status: "CANCELED" } });
        if (confirmed.appointments.length) await tx.appointmentTrack.createMany({ data: confirmed.appointments, skipDuplicates: true });
        if (changed) await tx.business.update({ where: { id: BUSINESS_ID }, data: { promotions: confirmed.promotions, customers: confirmed.customers, jsonRevision: incrementBusinessJsonRevision(business.jsonRevision) } });
        const completionSummary = JSON.stringify({
          newAppointmentLines: confirmed.summary.newAppointmentLines,
          newPackageRows: confirmed.summary.newPackageRows,
          newCustomers: confirmed.summary.newCustomers,
        });
        await ownedUpdate(jobId, token, {
          cursor: { ...cursor, phase: "cleanup" }, phase: "cleanup", progress: 95,
          completionSummary, leaseToken: null, leaseExpiresAt: null, retryCount: 0,
        }, tx);
        return confirmed.summary;
      }, { timeout: 8_000, maxWait: 2_000 });
      return getSalonappySyncJobStatus(jobId);
    } else {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SalonappySyncJob" WHERE id = ${jobId} AND "businessId" = ${BUSINESS_ID} FOR UPDATE`;
        await ownedUpdate(jobId, token, { updatedAt: new Date() }, tx);
        await tx.salonappySyncStage.deleteMany({ where: { jobId } });
        await ownedUpdate(jobId, token, { status: "succeeded", phase: "complete", progress: 100, completedAt: new Date(), leaseToken: null, leaseExpiresAt: null, lastErrorCode: null, lastErrorMessage: null }, tx);
      }, { timeout: 5_000, maxWait: 2_000 });
      return getSalonappySyncJobStatus(jobId);
    }
    const progress = Math.min(95, Math.floor((["booking_scan","booking_details","booking_cancel_check","recent_packages","package_comparison","package_payments","apply"].indexOf(next.phase) + 1) * 12));
    await ownedUpdate(jobId, token, { cursor: next, phase: next.phase, progress, retryCount: 0, lastErrorCode: null, lastErrorMessage: null, leaseToken: null, leaseExpiresAt: null });
    return getSalonappySyncJobStatus(jobId);
  } catch (error) {
    const row = await prisma.salonappySyncJob.findFirst({ where: { id: jobId, businessId: BUSINESS_ID, status: "running", leaseToken: token }, select: { retryCount: true, phase: true } });
    if (row) {
      const terminal = row.retryCount + 1 >= RETRY_LIMIT || error instanceof Error && error.message === "invalid-package-group-amount";
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SalonappySyncJob" WHERE id = ${jobId} AND "businessId" = ${BUSINESS_ID} FOR UPDATE`;
        const updated = await tx.salonappySyncJob.updateMany({
          where: { id: jobId, businessId: BUSINESS_ID, status: "running", leaseToken: token, leaseExpiresAt: { gt: new Date() } },
          data: {
            status: terminal ? "failed" : "queued",
            phase: terminal ? "failed" : row.phase,
            retryCount: { increment: 1 },
            lastErrorCode: error instanceof Error && error.message === "invalid-package-group-amount" ? "INVALID_SOURCE_DATA" : "SYNC_STEP_FAILED",
            lastErrorMessage: error instanceof Error && error.message === "invalid-package-group-amount" ? "Source package data is invalid. Sync stopped safely." : "A sync step could not be completed.",
            leaseToken: null, leaseExpiresAt: null,
            ...(terminal ? { completedAt: new Date() } : {}),
          },
        });
        if (updated.count && terminal) await tx.salonappySyncStage.deleteMany({ where: { jobId } });
      }, { timeout: 5_000, maxWait: 2_000 });
    }
    throw error;
  }
}
