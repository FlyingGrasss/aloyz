import { useEffect, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Pencil, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Field, PageHeader, ScrollScreen, uiStyles } from "@/components/ui";
import type { Business, ServiceItem } from "@/domain/models";
import { useBusiness } from "@/providers/BusinessProvider";
import { colors, radii, spacing } from "@/theme/tokens";

export function ServiceAttributeManager({ business, mode }: { business: Business; mode: "duration" | "price" }) {
  const { save } = useBusiness();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const needle = query.trim().toLocaleLowerCase("tr-TR");
  const services = useMemo(() => business.services.filter((service) => !needle || `${service.name} ${service.gender}`.toLocaleLowerCase("tr-TR").includes(needle)), [business.services, needle]);

  async function submit(service: ServiceItem) {
    try {
      await save({ services: business.services.map((item) => item.id === service.id ? service : item) });
      setEditing(null);
    } catch (caught) {
      Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    }
  }

  return <ScrollScreen><PageHeader title={mode === "duration" ? "Süreler" : "Fiyatlar"} subtitle={`${services.length} hizmet`} /><Card style={styles.searchCard}><Field label="Ara" value={query} onChangeText={setQuery} placeholder="Hizmet veya cinsiyet ara" /></Card>{services.length ? <Card style={styles.tableCard}><ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}><View style={styles.table}><View style={styles.headerRow}><Text style={styles.headerCell}>Hizmet</Text><Text style={styles.headerCell}>Cinsiyet</Text><Text style={styles.headerCell}>{mode === "duration" ? "Hizmet süresi" : "Hizmet fiyatı"}</Text><Text style={styles.actionCell} /></View>{services.map((service) => <View key={service.id} style={styles.row}><Text style={styles.cell} numberOfLines={1}>{service.name}</Text><Text style={styles.cell}>{service.gender || "-"}</Text><Text style={styles.cell}>{mode === "duration" ? `${service.duration || 0} dakika` : `${service.priceType === "range" ? `${service.minPrice || 0} - ${service.maxPrice || 0}` : service.price || 0} TL`}</Text><Pressable accessibilityRole="button" accessibilityLabel={`${service.name} düzenle`} onPress={() => setEditing(service)} style={styles.editButton}><Pencil color={colors.primary} size={16} /><Text style={styles.editText}>{mode === "duration" ? "Tüm personel sürelerini düzenle" : "Tüm personel fiyatlarını düzenle"}</Text></Pressable></View>)}</View></ScrollView></Card> : <Card><Text style={uiStyles.body}>Hizmet bulunamadı.</Text></Card>}<ServiceAttributeModal service={editing} mode={mode} onClose={() => setEditing(null)} onSave={(next) => void submit(next)} /></ScrollScreen>;
}

function ServiceAttributeModal({ service, mode, onClose, onSave }: { service: ServiceItem | null; mode: "duration" | "price"; onClose: () => void; onSave: (service: ServiceItem) => void }) {
  const [value, setValue] = useState("");
  useEffect(() => {
    if (!service) {
      setValue("");
      return;
    }
    setValue(mode === "duration" ? String(service.duration || 0) : String(service.priceType === "range" ? service.minPrice || 0 : service.price || 0));
  }, [mode, service]);
  if (!service) return null;
  const currentService = service;
  function save() {
    const parsed = Number(value.replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) { Alert.alert("Geçersiz değer", "Sıfır veya daha büyük bir değer girin."); return; }
    onSave(mode === "duration" ? { ...currentService, duration: parsed } : { ...currentService, priceType: "single", price: parsed, minPrice: 0, maxPrice: 0 });
  }
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={styles.modal}><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.modalHeader}><Text style={styles.modalTitle}>{mode === "duration" ? "Hizmet süresi" : "Hizmet fiyatı"}</Text><Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.closeButton}><X color={colors.text} size={22} /></Pressable></View><ScrollView contentContainerStyle={styles.form}><Text style={styles.serviceName}>{service.name}</Text><Text style={uiStyles.body}>{service.gender || "Cinsiyet belirtilmemiş"}</Text><Field label={mode === "duration" ? "Dakika" : "TL"} value={value} onChangeText={setValue} keyboardType="decimal-pad" /><Button onPress={save}>Kaydet</Button></ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, searchCard: { paddingBottom: spacing.md }, tableCard: { padding: 0, gap: 0, overflow: "hidden" }, tableScroll: { minWidth: "100%" }, table: { minWidth: 800 }, headerRow: { minHeight: 36, flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderBottomWidth: 1, borderBottomColor: colors.border }, row: { minHeight: 56, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border }, headerCell: { width: 160, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 10, fontWeight: "800", textTransform: "uppercase" }, cell: { width: 160, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 12 }, actionCell: { width: 260 }, editButton: { width: 260, minHeight: 38, flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.sm }, editText: { color: colors.primary, fontSize: 12, fontWeight: "700" }, modal: { flex: 1, backgroundColor: colors.background }, modalHeader: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, modalTitle: { color: colors.text, fontSize: 20, fontWeight: "900" }, closeButton: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radii.sm, backgroundColor: colors.surfaceMuted }, form: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxl }, serviceName: { color: colors.text, fontSize: 18, fontWeight: "900" } });
