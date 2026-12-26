import { useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Share2 } from "lucide-react-native";
import { EntityManager, type EntityField } from "@/components/EntityManager";
import { Button, Card, Field, PageHeader, ScrollScreen, StatusPill, uiStyles } from "@/components/ui";
import { SelectField } from "@/components/SelectField";
import type { Business, CallLogItem, CustomerProfile, ReviewItem } from "@/domain/models";
import { dateOnly, financePeriods, isInPeriod, type DashboardPeriod } from "@/domain/filters";
import { useBusiness } from "@/providers/BusinessProvider";
import { shareCsv } from "@/services/exportService";
import { colors, spacing } from "@/theme/tokens";

type FinanceKind = "commissions" | "expenses" | "payments" | "receivables" | "debts" | "reviews" | "calls";

export function FinanceManager({ view, business }: { view: string; business: Business }) {
  const { save } = useBusiness();
  const kind = kindFromView(view);
  const [period, setPeriod] = useState<DashboardPeriod>("Bu ay");
  const [latestFirst, setLatestFirst] = useState(true);
  const rows = useMemo(() => financeRows(kind, business).filter((row) => period === "Tüm zamanlar" || isInPeriod(String(row.date || ""), period)).sort((a, b) => latestFirst ? String(b.date || "").localeCompare(String(a.date || "")) : String(a.date || "").localeCompare(String(b.date || ""))), [business, kind, latestFirst, period]);
  const title = kind === "reviews" ? "Değerlendirmeler" : kind === "calls" ? "Arama kayıtları" : viewLabel(kind);
  const exportRows = rows.map((row) => Object.values(row).map((value) => typeof value === "object" ? JSON.stringify(value) : String(value ?? "")));
  const controls = <Card><View style={styles.filters}><SelectField label="Tarih aralığı" value={period} options={financePeriods.map((value) => ({ value, label: value }))} onChange={(value) => setPeriod(value as DashboardPeriod)} /><SelectField label="Sıralama" value={latestFirst ? "latest" : "oldest"} options={[{ value: "latest", label: "En yeni önce" }, { value: "oldest", label: "En eski önce" }]} onChange={(value) => setLatestFirst(value === "latest")} /></View><Button variant="secondary" icon={Share2} onPress={() => void exportFinance(title, rows)}>CSV paylaş</Button></Card>;
  if (kind === "reviews" || kind === "calls") return <ReadOnlyFinance title={title} rows={rows} controls={controls} kind={kind} />;
  const config = managerConfig(kind, business);
  if (!config) return null;
  const customerFieldKeys = kind === "payments" ? ["customerName"] : kind === "receivables" || kind === "debts" ? ["personName"] : [];
  async function createCustomer(input: { name: string; phone: string; email: string }) {
    const customer: CustomerProfile = { id: createId(), name: input.name, countryCode: "+90", phone: input.phone, email: input.email, birthDate: "", gender: "", notes: "", fileNumber: "", instagramUsername: "", discountEnabled: false, discountRate: 0, tags: [] };
    await save({ customers: [customer, ...business.customers] });
    return customer.name;
  }
  return <ScrollScreen><PageHeader title={title} subtitle={`${rows.length} kayıt`} />{controls}<FinanceTotals kind={kind} rows={rows} /><EntityManager records={rows} fields={config.fields} createLabel={config.createLabel} getTitle={(row) => String(row[config.titleKey] || row.title || row.personName || "Kayıt")} getSubtitle={(row) => `${String(row.date || "")} · ${money(Number(row.amount || row.total || 0))}`} createDefaults={config.defaults} customerFieldKeys={customerFieldKeys} {...(customerFieldKeys.length ? { onCreateCustomer: createCustomer } : {})} onChange={async (next) => { await save({ promotions: { ...business.promotions, [config.field]: next } }); }} /></ScrollScreen>;
}

function ReadOnlyFinance({ title, rows, controls, kind }: { title: string; rows: Record<string, unknown>[]; controls: React.ReactNode; kind: "reviews" | "calls" }) {
  return <ScrollScreen><PageHeader title={title} subtitle={`${rows.length} kayıt`} />{controls}<FinanceTotals kind={kind} rows={rows} />{rows.map((row, index) => <Card key={String(row.id || index)}><View style={uiStyles.between}><Text style={styles.rowTitle}>{String(row.customerName || row.phone || "Kayıt")}</Text>{row.status ? <StatusPill label={String(row.status)} /> : null}</View><Text style={uiStyles.body}>{String(row.date || "")} · {String(row.comment || row.notes || row.result || "")}</Text>{row.rating ? <Text style={styles.rating}>{"★".repeat(Math.max(0, Math.min(5, Number(row.rating))))}</Text> : null}</Card>)}</ScrollScreen>;
}

function FinanceTotals({ kind, rows }: { kind: FinanceKind; rows: Record<string, unknown>[] }) {
  if (kind === "reviews" || kind === "calls") return <Card><Text style={uiStyles.body}>{rows.length} kayıt</Text></Card>;
  const total = rows.reduce((sum, row) => sum + Number(row.amount || row.total || 0), 0);
  const paid = kind === "receivables" || kind === "debts" ? rows.reduce((sum, row) => sum + Number(row.paidAmount || 0), 0) : null;
  return <Card><View style={uiStyles.between}><Text style={uiStyles.body}>{rows.length} kayıt</Text><Text style={styles.total}>{money(total)}</Text></View>{paid !== null ? <Text style={uiStyles.body}>Ödenen: {money(paid)} · Kalan: {money(Math.max(0, total - paid))}</Text> : null}</Card>;
}

function kindFromView(view: string): FinanceKind {
  if (view.includes("review")) return "reviews";
  if (view.includes("call_log")) return "calls";
  if (view.includes("expense")) return "expenses";
  if (view.includes("payment")) return "payments";
  if (view.includes("receivable")) return "receivables";
  if (view.includes("debt")) return "debts";
  return "commissions";
}

function viewLabel(kind: FinanceKind) { return ({ commissions: "Randevu komisyonları", expenses: "Masraflar", payments: "Tahsilatlar", receivables: "Alacaklar", debts: "Borçlar" } as Record<string, string>)[kind] || "Finans"; }

function financeRows(kind: FinanceKind, business: Business): Record<string, unknown>[] {
  if (kind === "reviews") return (business.promotions.reviews || []) as unknown as Record<string, unknown>[];
  if (kind === "calls") return (business.promotions.callLogs || []) as unknown as Record<string, unknown>[];
  const field = ({ commissions: "commissions", expenses: "expenses", payments: "payments", receivables: "receivables", debts: "debts" } as Record<string, string>)[kind];
  const value = field ? business.promotions[field] : [];
  return Array.isArray(value) ? value as Record<string, unknown>[] : [];
}

function managerConfig(kind: FinanceKind, business: Business) {
  const customers = business.customers.map((item) => ({ value: item.name, label: item.name, subtitle: item.phone }));
  const staff = business.staff.map((item) => ({ value: item.id, label: item.name }));
  const text = (key: string, label: string, required = false, multiline = false): EntityField => ({ key, label, type: "text", required, multiline });
  const number = (key: string, label: string): EntityField => ({ key, label, type: "number" });
  const select = (key: string, label: string, options: { value: string; label: string }[], required = false): EntityField => ({ key, label, type: "select", options, required });
  const base = { date: dateOnly(), createdAt: new Date().toISOString() };
  if (kind === "expenses") return { field: "expenses", titleKey: "title", createLabel: "Yeni masraf", defaults: { ...base, status: "Ödendi", paymentMethod: "Nakit" }, fields: [text("date", "Tarih", true), text("category", "Kategori"), text("title", "Açıklama", true), number("amount", "Tutar"), text("paymentMethod", "Ödeme yöntemi"), text("status", "Durum"), text("notes", "Notlar", false, true)] };
  if (kind === "payments") return { field: "payments", titleKey: "customerName", createLabel: "Yeni tahsilat", defaults: { ...base, method: "Nakit", source: "Manuel" }, fields: [text("date", "Tarih", true), select("customerName", "Müşteri", customers, true), number("amount", "Tutar"), text("method", "Ödeme yöntemi"), text("source", "Kaynak"), text("notes", "Notlar", false, true)] };
  if (kind === "receivables" || kind === "debts") return { field: kind, titleKey: "personName", createLabel: kind === "receivables" ? "Yeni alacak" : "Yeni borç", defaults: { ...base, status: "Açık", paidAmount: 0 }, fields: [text("date", "Tarih", true), select("personName", "Müşteri", customers, true), number("amount", "Toplam tutar"), number("paidAmount", "Ödenen"), text("description", "Açıklama", false, true), text("status", "Durum")] };
  return { field: "commissions", titleKey: "staffId", createLabel: "Yeni komisyon", defaults: { ...base, source: "Randevu", status: "Bekliyor" }, fields: [text("date", "Tarih", true), select("staffId", "Personel", staff, true), text("source", "Kaynak"), number("amount", "Tutar"), text("status", "Durum")] };
}

async function exportFinance(title: string, rows: Record<string, unknown>[]) { try { await shareCsv(`aloyz-${title.toLocaleLowerCase("tr-TR").replace(/\s+/g, "-")}.csv`, [Object.keys(rows[0] || { kayıt: "" }), ...rows.map((row) => Object.values(row).map((value) => typeof value === "object" ? JSON.stringify(value) : String(value ?? "")))]); } catch (caught) { Alert.alert("Paylaşılamadı", caught instanceof Error ? caught.message : "CSV oluşturulamadı."); } }
function money(value: number) { return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(value); }
function createId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }

const styles = StyleSheet.create({ filters: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }, rowTitle: { color: colors.text, fontSize: 16, fontWeight: "800" }, total: { color: colors.primary, fontSize: 18, fontWeight: "900" }, rating: { color: "#D69E2E", fontSize: 20, letterSpacing: 2 } });
