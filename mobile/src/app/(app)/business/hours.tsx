import { useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";
import { Plus, Save, Trash2 } from "lucide-react-native";
import { BusinessGate } from "@/components/BusinessGate";
import { Button, Card, Field, MessageState, PageHeader, ScrollScreen, uiStyles } from "@/components/ui";
import { SelectField } from "@/components/SelectField";
import { useBusiness } from "@/providers/BusinessProvider";

const days = [
  ["pazartesi", "Pazartesi"],
  ["sali", "Salı"],
  ["carsamba", "Çarşamba"],
  ["persembe", "Perşembe"],
  ["cuma", "Cuma"],
  ["cumartesi", "Cumartesi"],
  ["pazar", "Pazar"],
] as const;

export default function HoursScreen() {
  return <BusinessGate><HoursForm /></BusinessGate>;
}

function HoursForm() {
  const { business, save } = useBusiness();
  const [hours, setHours] = useState<Record<string, string>>({});
  const [breakHours, setBreakHours] = useState<Array<{ id: string; label: string; start: string; end: string; days: string[] }>>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (business) { setHours({ ...business.hours }); setBreakHours(Array.isArray(business.bookingSettings.breakHours) ? business.bookingSettings.breakHours as typeof breakHours : []); }
  }, [business]);

  if (business && business.currentMembershipRole !== "owner") {
    return <MessageState title="Bu bölüme erişilemiyor" message="Çalışma saatlerini yalnızca işletme sahibi değiştirebilir." />;
  }

  async function submit() {
    setSaving(true);
    try {
      await save({ hours, bookingSettings: { ...business?.bookingSettings, breakHours } });
      Alert.alert("Kaydedildi", "Çalışma saatleri güncellendi.");
    } catch (caught) {
      Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title="Çalışma saatleri" subtitle="Web dashboard ile aynı açık/kapalı ve başlangıç/bitiş seçenekleri." />
      {days.map(([key, label]) => (
        <Card key={key}>
          <Text style={uiStyles.sectionTitle}>{label}</Text>
          {(() => { const parsed = parseHour(hours[key]); return <View style={{ gap: 8 }}><SelectField label="Durum" value={parsed.status} options={[{ value: "Açık", label: "Açık" }, { value: "Kapalı", label: "Kapalı" }]} onChange={(value) => setHours((current) => ({ ...current, [key]: formatHour(value, parsed.start, parsed.end) }))} /><View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><SelectField label="Başlangıç" value={parsed.start} options={timeOptions()} onChange={(value) => setHours((current) => ({ ...current, [key]: formatHour(parsed.status, value, parsed.end) }))} disabled={parsed.status === "Kapalı"} /></View><View style={{ flex: 1 }}><SelectField label="Bitiş" value={parsed.end} options={timeOptions()} onChange={(value) => setHours((current) => ({ ...current, [key]: formatHour(parsed.status, parsed.start, value) }))} disabled={parsed.status === "Kapalı"} /></View></View></View>; })()}
        </Card>
      ))}
      <Card><Text style={uiStyles.sectionTitle}>Öğle arası mola saatleri</Text>{breakHours.map((item) => <View key={item.id} style={{ gap: 8, paddingVertical: 8 }}><Field label="Etiket" value={item.label} onChangeText={(value) => setBreakHours((current) => current.map((entry) => entry.id === item.id ? { ...entry, label: value } : entry))} /><View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><SelectField label="Başlangıç" value={item.start} options={timeOptions()} onChange={(value) => setBreakHours((current) => current.map((entry) => entry.id === item.id ? { ...entry, start: value } : entry))} /></View><View style={{ flex: 1 }}><SelectField label="Bitiş" value={item.end} options={timeOptions()} onChange={(value) => setBreakHours((current) => current.map((entry) => entry.id === item.id ? { ...entry, end: value } : entry))} /></View></View><Button variant="secondary" icon={Trash2} onPress={() => setBreakHours((current) => current.filter((entry) => entry.id !== item.id))}>Molayı sil</Button></View>)}<Button variant="secondary" icon={Plus} onPress={() => setBreakHours((current) => [...current, { id: createId(), label: "Öğle arası", start: "12:00", end: "13:00", days: days.map(([value]) => value) }])}>Mola saati ekle</Button></Card>
      <Button icon={Save} loading={saving} onPress={() => void submit()}>Kaydet</Button>
    </ScrollScreen>
  );
}

function parseHour(value: string | undefined) { const raw = value || ""; if (raw.toLocaleLowerCase("tr-TR").includes("kapalı")) return { status: "Kapalı", start: "09:00", end: "18:00" }; const match = raw.match(/(\d{2}:\d{2}).*?(\d{2}:\d{2})/); return { status: "Açık", start: match?.[1] || "09:00", end: match?.[2] || "18:00" }; }
function formatHour(status: string, start: string, end: string) { return status === "Kapalı" ? "Kapalı" : `${start} - ${end}`; }
function timeOptions() { return Array.from({ length: 49 }, (_, index) => { const hour = String(Math.floor(index / 2)).padStart(2, "0"); const minute = index % 2 ? "30" : "00"; return { value: `${hour}:${minute}`, label: `${hour}:${minute}` }; }); }
function createId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; }
