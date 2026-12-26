import { useEffect, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { CalendarDays, Pencil, Plus, Trash2, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Field, PageHeader, ScrollScreen, uiStyles } from "@/components/ui";
import { MultiSelectField, SelectField } from "@/components/SelectField";
import type { Business, SpecialWorkingHourItem } from "@/domain/models";
import { dateOnly } from "@/domain/filters";
import { useBusiness } from "@/providers/BusinessProvider";
import { colors, radii, spacing } from "@/theme/tokens";

const days = [
  ["pazartesi", "Pazartesi"],
  ["sali", "Salı"],
  ["carsamba", "Çarşamba"],
  ["persembe", "Perşembe"],
  ["cuma", "Cuma"],
  ["cumartesi", "Cumartesi"],
  ["pazar", "Pazar"],
] as const;

type DayValue = { status: "Açık" | "Kapalı"; start: string; end: string };
type Draft = SpecialWorkingHourItem & { title: string };

export function SpecialWorkingHoursManager({ business }: { business: Business }) {
  const { save } = useBusiness();
  const [editing, setEditing] = useState<Draft | null>(null);
  const rows = useMemo(() => normalizeRows(business.promotions.specialWorkingHours), [business.promotions.specialWorkingHours]);
  const staffOptions = business.staff.map((staff) => ({ value: staff.id, label: staff.name, subtitle: staff.role }));

  async function persist(next: Draft[]) {
    await save({ promotions: { ...business.promotions, specialWorkingHours: next } });
    setEditing(null);
  }

  function remove(row: Draft) {
    Alert.alert("Dönemsel saat silinsin mi?", row.title || `${row.valid_from} – ${row.valid_until}`, [
      { text: "Vazgeç", style: "cancel" },
      { text: "Sil", style: "destructive", onPress: () => void persist(rows.filter((item) => item.id !== row.id)).catch(showSaveError) },
    ]);
  }

  return <ScrollScreen><PageHeader title="Dönemsel çalışma saatleri" subtitle={`${rows.length} kayıt`} /><Button icon={Plus} onPress={() => setEditing(emptyDraft(business))}>Yeni dönem</Button>{rows.length ? <Card style={styles.tableCard}><ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}><View style={styles.table}><View style={styles.headerRow}><Text style={[styles.headerCell, styles.titleColumn]}>Dönem</Text><Text style={styles.headerCell}>Çalışma saatleri</Text><Text style={styles.headerCell}>Personel</Text><Text style={styles.actionColumn} /></View>{rows.map((row) => <View key={row.id} style={styles.row}><View style={styles.titleColumn}><Text style={styles.title}>{row.title || "Dönemsel çalışma"}</Text><Text style={styles.subtitle}>{displayDate(row.valid_from)} – {displayDate(row.valid_until)}</Text></View><Text style={styles.cell} numberOfLines={2}>{summarizeHours(row.working_hours)}</Text><Text style={styles.cell} numberOfLines={2}>{row.staffIds.length ? row.staffIds.map((id) => business.staff.find((staff) => staff.id === id)?.name).filter(Boolean).join(", ") : "Tüm personel"}</Text><View style={styles.actions}><Pressable accessibilityRole="button" accessibilityLabel="Düzenle" onPress={() => setEditing({ ...row, title: row.title || "" })} style={styles.iconButton}><Pencil color={colors.primary} size={17} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Sil" onPress={() => remove(row)} style={styles.iconButton}><Trash2 color={colors.danger} size={17} /></Pressable></View></View>)}</View></ScrollView></Card> : <Card><Text style={uiStyles.body}>Kayıt bulunamadı.</Text></Card>}<SpecialHoursModal draft={editing} staffOptions={staffOptions} onClose={() => setEditing(null)} onSave={(next) => void persist(rows.some((row) => row.id === next.id) ? rows.map((row) => row.id === next.id ? next : row) : [next, ...rows]).catch(showSaveError)} /></ScrollScreen>;
}

function SpecialHoursModal({ draft, staffOptions, onClose, onSave }: { draft: Draft | null; staffOptions: Array<{ value: string; label: string; subtitle?: string }>; onClose: () => void; onSave: (draft: Draft) => void }) {
  const [form, setForm] = useState<Draft | null>(draft);
  useEffect(() => {
    setForm(draft);
  }, [draft]);
  if (!draft || !form) return null;
  const patch = (fields: Partial<Draft>) => setForm((current) => current ? { ...current, ...fields } : current);
  const updateDay = (key: string, next: Partial<DayValue>) => patch({ working_hours: { ...form.working_hours, [key]: formatDay({ ...parseDay(form.working_hours[key]), ...next }) } });
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={styles.modal}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.modalHeader}><Text style={styles.modalTitle}>Dönemsel çalışma saatleri</Text><Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.closeButton}><X color={colors.text} size={22} /></Pressable></View><ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled"><Field label="Başlık" value={form.title} onChangeText={(value) => patch({ title: value })} placeholder="Özel dönem" /><View style={styles.twoColumns}><View style={styles.flex}><Field label="Başlangıç tarihi" value={form.valid_from} onChangeText={(value) => patch({ valid_from: value })} placeholder="YYYY-AA-GG" /></View><View style={styles.flex}><Field label="Bitiş tarihi" value={form.valid_until} onChangeText={(value) => patch({ valid_until: value })} placeholder="YYYY-AA-GG" /></View></View><MultiSelectField label="Personeller" values={form.staffIds} options={staffOptions} onChange={(values) => patch({ staffIds: values })} placeholder="Tüm personel" /><Text style={uiStyles.sectionTitle}>Günlük çalışma saatleri</Text>{days.map(([key, label]) => { const value = parseDay(form.working_hours[key]); return <Card key={key} style={styles.dayCard}><Text style={styles.dayLabel}>{label}</Text><SelectField label="Durum" value={value.status} options={[{ value: "Açık", label: "Açık" }, { value: "Kapalı", label: "Kapalı" }]} onChange={(status) => updateDay(key, { status: status as DayValue["status"] })} /><View style={styles.twoColumns}><View style={styles.flex}><SelectField label="Başlangıç" value={value.start} options={timeOptions()} disabled={value.status === "Kapalı"} onChange={(start) => updateDay(key, { start })} /></View><View style={styles.flex}><SelectField label="Bitiş" value={value.end} options={timeOptions()} disabled={value.status === "Kapalı"} onChange={(end) => updateDay(key, { end })} /></View></View></Card>; })}<Button icon={CalendarDays} loading={false} onPress={() => onSave(form)}>Kaydet</Button></ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>;
}

function normalizeRows(value: unknown): Draft[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)).map((item) => ({
    ...item,
    id: String(item.id || createId()),
    title: String(item.title || ""),
    valid_from: String(item.valid_from || item.date || today()),
    valid_until: String(item.valid_until || item.valid_from || item.date || today()),
    working_hours: normalizeHours(item.working_hours),
    staffIds: Array.isArray(item.staffIds) ? item.staffIds.map(String) : [],
  } as Draft));
}

function normalizeHours(value: unknown): Record<string, string> { return days.reduce<Record<string, string>>((result, [key]) => { result[key] = typeof value === "object" && value && key in value ? String((value as Record<string, unknown>)[key]) : "open|09:00|18:00"; return result; }, {}); }
function parseDay(value: string | undefined): DayValue { const raw = value || ""; const parts = raw.split("|"); if (parts.length >= 3) return { status: parts[0] === "closed" ? "Kapalı" : "Açık", start: parts[1] || "09:00", end: parts[2] || "18:00" }; if (raw.toLocaleLowerCase("tr-TR").includes("kapalı")) return { status: "Kapalı", start: "09:00", end: "18:00" }; const match = raw.match(/(\d{2}:\d{2}).*?(\d{2}:\d{2})/); return { status: "Açık", start: match?.[1] || "09:00", end: match?.[2] || "18:00" }; }
function formatDay(value: DayValue) { return `${value.status === "Kapalı" ? "closed" : "open"}|${value.start}|${value.end}`; }
function summarizeHours(value: Record<string, string>) { const open = days.map(([key, label]) => parseDay(value[key]).status === "Açık" ? `${label.slice(0, 3)} ${parseDay(value[key]).start}–${parseDay(value[key]).end}` : null).filter(Boolean); return open.join(", ") || "Kapalı"; }
function displayDate(value: string) { return value || "–"; }
function emptyDraft(business: Business): Draft { return { id: createId(), title: "", valid_from: today(), valid_until: today(), working_hours: normalizeHours(null), staffIds: business.staff.length ? [] : [] }; }
function today() { return dateOnly(); }
function timeOptions() { return Array.from({ length: 49 }, (_, index) => { const hour = String(Math.floor(index / 2)).padStart(2, "0"); const minute = index % 2 ? "30" : "00"; return { value: index === 48 ? "24:00" : `${hour}:${minute}`, label: index === 48 ? "24:00" : `${hour}:${minute}` }; }); }
function createId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
function showSaveError(caught: unknown) { Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin."); }

const styles = StyleSheet.create({ flex: { flex: 1 }, tableCard: { padding: 0, gap: 0, overflow: "hidden" }, tableScroll: { minWidth: "100%" }, table: { minWidth: 760 }, headerRow: { minHeight: 36, flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderBottomWidth: 1, borderBottomColor: colors.border }, row: { minHeight: 62, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border }, headerCell: { width: 190, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 10, fontWeight: "800", textTransform: "uppercase" }, cell: { width: 190, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 12 }, titleColumn: { width: 220, paddingHorizontal: spacing.sm }, title: { color: colors.text, fontSize: 14, fontWeight: "800" }, subtitle: { color: colors.textMuted, fontSize: 11, marginTop: 2 }, actionColumn: { width: 92, paddingHorizontal: spacing.sm }, actions: { width: 92, flexDirection: "row", gap: spacing.xs, paddingHorizontal: spacing.sm }, iconButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: radii.sm, backgroundColor: colors.surfaceMuted }, modal: { flex: 1, backgroundColor: colors.background }, modalHeader: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, modalTitle: { color: colors.text, fontSize: 20, fontWeight: "900" }, closeButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radii.sm, backgroundColor: colors.surfaceMuted }, form: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl }, twoColumns: { flexDirection: "row", gap: spacing.md }, dayCard: { gap: spacing.md }, dayLabel: { color: colors.text, fontSize: 15, fontWeight: "800" } });
