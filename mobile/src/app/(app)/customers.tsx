import { useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BusinessGate } from "@/components/BusinessGate";
import { EntityManager, type EntityField } from "@/components/EntityManager";
import { Button, Card, PageHeader, ScrollScreen, StatusPill, uiStyles } from "@/components/ui";
import { SelectField } from "@/components/SelectField";
import type { Business, CustomerProfile } from "@/domain/models";
import { getConversationMessages } from "@/domain/conversations";
import { useBusiness } from "@/providers/BusinessProvider";
import { useOptionalDashboardChrome } from "@/providers/DashboardChromeProvider";
import { colors, spacing } from "@/theme/tokens";

// Keep the first columns aligned with the web dashboard's customer table.
// The remaining fields are still available in the edit form.
const customerFields: EntityField[] = [
  { key: "name", label: "Ad soyad", type: "text", required: true },
  { key: "phone", label: "Telefon", type: "text" },
  { key: "email", label: "E-posta", type: "text" },
  { key: "instagramUsername", label: "Instagram", type: "text" },
  { key: "notes", label: "Notlar", type: "text", multiline: true },
  { key: "countryCode", label: "Ülke kodu", type: "text", placeholder: "+90" },
  { key: "birthDate", label: "Doğum tarihi", type: "text", placeholder: "YYYY-AA-GG" },
  { key: "gender", label: "Cinsiyet", type: "text" },
  { key: "fileNumber", label: "Dosya numarası", type: "text" },
  { key: "discountEnabled", label: "Özel indirim etkin", type: "boolean" },
  { key: "discountRate", label: "İndirim oranı", type: "number" },
];

export default function CustomersScreen() {
  return <BusinessGate><CustomersContent /></BusinessGate>;
}

function CustomersContent() {
  const { business, save } = useBusiness();
  const router = useRouter();
  const chrome = useOptionalDashboardChrome();
  const params = useLocalSearchParams<{ create?: string | string[] }>();
  const [messageFilter, setMessageFilter] = useState("all");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerProfile | null>(null);
  const [selectedConversation, setSelectedConversation] = useState<Business["conversations"][number] | null>(null);
  const query = chrome?.searchTerm || "";
  const allCustomers = business?.customers || [];
  const customers = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("tr-TR");
    if (!normalized) return allCustomers;
    return allCustomers.filter((item) =>
      [item.name, item.phone, item.email, item.instagramUsername, item.notes]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("tr-TR")
        .includes(normalized),
    );
  }, [allCustomers, query]);
  const messageContacts = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("tr-TR");
    return (business?.conversations || [])
      .filter((conversation) => messageFilter === "all" || conversation.channel === messageFilter)
      .filter((conversation) => {
        if (!normalized) return true;
        return [conversation.customerName, conversation.customerPhone, conversation.instagramUsername, conversation.customerJid]
          .filter(Boolean)
          .some((value) => String(value).toLocaleLowerCase("tr-TR").includes(normalized));
      })
      .sort((left, right) => String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")));
  }, [business?.conversations, messageFilter, query]);

  async function persist(nextVisible: Array<Record<string, unknown> & { id?: string }>) {
    const visibleIds = new Set(customers.map((item) => item.id));
    const untouched = allCustomers.filter((item) => !visibleIds.has(item.id));
    try {
      await save({ customers: [...nextVisible as unknown as CustomerProfile[], ...untouched] });
    } catch (caught) {
      Alert.alert("Müşteriler kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
      throw caught;
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title="Müşteriler" subtitle={`${customers.length} kayıt gösteriliyor`} />
      <EntityManager
        records={customers as unknown as Array<Record<string, unknown> & { id?: string }>}
        fields={customerFields}
        createLabel="Yeni müşteri"
        createDefaults={{ countryCode: "+90", tags: [], discountEnabled: false, discountRate: 0 }}
        getTitle={(item) => String(item.name || "İsimsiz müşteri")}
        getSubtitle={(item) => [item.countryCode, item.phone, item.email].filter(Boolean).join(" ")}
        columns={[
          { key: "name", label: "Müşteri", width: 190 },
          { key: "phone", label: "Telefon" },
          { key: "email", label: "E-posta" },
          { key: "instagramUsername", label: "Instagram" },
        ]}
        onRowPress={(item) => setSelectedCustomer(item as unknown as CustomerProfile)}
        onChange={persist}
        autoOpen={params.create === "1" || (Array.isArray(params.create) && params.create[0] === "1")}
      />
      <Card style={styles.messageCard}>
        <View style={styles.messageHeader}>
          <View style={styles.messageHeaderCopy}>
            <Text style={styles.messageTitle}>Mesaj Kişileri</Text>
            <Text style={uiStyles.body}>WhatsApp ve Instagram konuşmalarından gelen kişiler</Text>
          </View>
          <View style={styles.channelPicker}>
            <SelectField label="Kanal" value={messageFilter} options={[{ value: "all", label: "Tümü" }, { value: "whatsapp", label: "WhatsApp" }, { value: "instagram", label: "Instagram" }]} onChange={setMessageFilter} />
          </View>
        </View>
        {messageContacts.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.messageTableScroll}>
            <View style={styles.messageTable}>
              <View style={styles.messageTableHeader}>
                <Text style={[styles.messageHeaderCell, styles.contactColumn]}>Kişi</Text>
                <Text style={styles.messageHeaderCell}>Kanal</Text>
                <Text style={styles.messageHeaderCell}>İletişim</Text>
                <Text style={styles.messageHeaderCell}>Son güncelleme</Text>
                <Text style={styles.messageHeaderCell}>Mesaj</Text>
                <Text style={styles.messageHeaderCell}>Randevu</Text>
              </View>
              {messageContacts.map((contact) => {
                const name = String(contact.customerName || contact.instagramUsername || contact.customerPhone || contact.customerJid || "İsimsiz kişi");
                const messages = getConversationMessages(contact);
                const appointmentCount = (business?.appointments || []).filter((appointment) =>
                  appointment.customerName === name || (contact.customerPhone && appointment.phone === contact.customerPhone),
                ).length;
                const updatedAt = contact.updatedAt ? new Date(contact.updatedAt).toLocaleDateString("tr-TR") : "-";
                return (
                  <Pressable key={contact.id} accessibilityRole="button" onPress={() => setSelectedConversation(contact)} style={styles.messageTableRow}>
                    <View style={styles.contactColumn}>
                      <Text style={styles.messageName} numberOfLines={1}>{name}</Text>
                      <Text style={styles.messageSecondary} numberOfLines={1}>{messages.length} mesaj</Text>
                    </View>
                    <View style={styles.messageCell}><StatusPill label={contact.channel === "instagram" ? "Instagram" : "WhatsApp"} /></View>
                    <Text style={styles.messageCellText} numberOfLines={1}>{contact.customerPhone || contact.instagramUsername || "-"}</Text>
                    <Text style={styles.messageCellText}>{updatedAt}</Text>
                    <Text style={styles.messageCellText}>{messages.length}</Text>
                    <Text style={styles.messageCellText}>{appointmentCount}</Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        ) : <Text style={uiStyles.body}>Mesaj kişisi bulunamadı.</Text>}
      </Card>
      <CustomerDetailModal
        customer={selectedCustomer}
        business={business!}
        onClose={() => setSelectedCustomer(null)}
        onAppointments={() => {
          setSelectedCustomer(null);
          router.push("/(app)/appointments" as Href);
        }}
      />
      <CustomerConversationModal conversation={selectedConversation} onClose={() => setSelectedConversation(null)} />
    </ScrollScreen>
  );
}

function CustomerDetailModal({
  customer,
  business,
  onClose,
  onAppointments,
}: {
  customer: CustomerProfile | null;
  business: Business;
  onClose: () => void;
  onAppointments: () => void;
}) {
  const appointments = business.appointments.filter((item) =>
    item.customerName === customer?.name || item.phone === customer?.phone,
  );
  const conversations = business.conversations.filter((item) =>
    item.customerName === customer?.name || item.customerPhone === customer?.phone,
  );
  return (
    <Modal visible={Boolean(customer)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.modal} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.modalHeader}>
          <View style={styles.modalHeaderCopy}>
            <Text style={styles.modalTitle}>{customer?.name || "Müşteri"}</Text>
            <Text style={uiStyles.body}>{[customer?.countryCode, customer?.phone, customer?.email].filter(Boolean).join(" ") || "İletişim bilgisi yok"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.closeButton}>
            <X size={22} color={colors.text} />
          </Pressable>
        </View>
        {customer ? (
          <ScrollView contentContainerStyle={styles.detailContent}>
            <View style={styles.detailGrid}>
              <DetailItem label="Instagram" value={customer.instagramUsername || "-"} />
              <DetailItem label="Doğum tarihi" value={customer.birthDate || "-"} />
              <DetailItem label="Cinsiyet" value={customer.gender || "-"} />
              <DetailItem label="Dosya numarası" value={customer.fileNumber || "-"} />
              <DetailItem label="İndirim" value={customer.discountEnabled ? `%${customer.discountRate || 0}` : "Yok"} />
              <DetailItem label="Etiketler" value={customer.tags?.join(", ") || "-"} />
            </View>
            <Card>
              <Text style={uiStyles.sectionTitle}>Notlar</Text>
              <Text style={uiStyles.body}>{customer.notes || "Not eklenmemiş."}</Text>
            </Card>
            <View style={styles.detailStats}>
              <Card style={styles.statCard}><Text style={styles.statValue}>{appointments.length}</Text><Text style={uiStyles.body}>Randevu</Text></Card>
              <Card style={styles.statCard}><Text style={styles.statValue}>{conversations.reduce((sum, item) => sum + getConversationMessages(item).length, 0)}</Text><Text style={uiStyles.body}>Mesaj</Text></Card>
            </View>
            <Button variant="secondary" onPress={onAppointments}>Randevularını aç</Button>
          </ScrollView>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return <View style={styles.detailItem}><Text style={styles.detailLabel}>{label}</Text><Text style={styles.detailValue} numberOfLines={2}>{value}</Text></View>;
}

function CustomerConversationModal({ conversation, onClose }: { conversation: Business["conversations"][number] | null; onClose: () => void }) {
  const messages = conversation ? getConversationMessages(conversation) : [];
  return (
    <Modal visible={Boolean(conversation)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.modal} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.modalHeader}>
          <View style={styles.modalHeaderCopy}>
            <Text style={styles.modalTitle}>{conversation?.customerName || conversation?.customerPhone || "Mesajlaşma"}</Text>
            <Text style={uiStyles.body}>{conversation?.channel === "instagram" ? "Instagram" : "WhatsApp"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.closeButton}><X size={22} color={colors.text} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.conversationContent}>
          {messages.map((message, index) => {
            const customer = ["user", "customer", "incoming"].includes(message.role);
            return <View key={`${index}-${message.text.slice(0, 12)}`} style={[styles.conversationBubble, customer ? styles.customerBubble : styles.assistantBubble]}><Text style={styles.messageRole}>{customer ? "Müşteri" : "Aloyz"}</Text><Text style={[styles.conversationText, !customer && styles.assistantConversationText]}>{message.text}</Text></View>;
          })}
          {!messages.length ? <Card><Text style={uiStyles.body}>Bu görüşmede mesaj bulunmuyor.</Text></Card> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  messageCard: { padding: 0, gap: 0, overflow: "hidden" },
  messageHeader: { minHeight: 72, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  messageHeaderCopy: { flex: 1, minWidth: 220, gap: spacing.xs },
  channelPicker: { width: 150 },
  messageTitle: { color: colors.text, fontSize: 17, fontWeight: "800" },
  messageTableScroll: { minWidth: "100%" },
  messageTable: { minWidth: 800 },
  messageTableHeader: { minHeight: 34, flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderBottomWidth: 1, borderBottomColor: colors.border },
  messageTableRow: { minHeight: 52, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border },
  messageHeaderCell: { width: 120, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  contactColumn: { width: 220, paddingHorizontal: spacing.sm },
  messageCell: { width: 120, paddingHorizontal: spacing.sm },
  messageCellText: { width: 120, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 12 },
  messageName: { color: colors.text, fontSize: 13, fontWeight: "800" },
  messageSecondary: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  modal: { flex: 1, backgroundColor: colors.background },
  modalHeader: { minHeight: 72, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  modalHeaderCopy: { flex: 1, gap: spacing.xs },
  modalTitle: { color: colors.text, fontSize: 21, fontWeight: "900" },
  closeButton: { width: 40, height: 40, borderRadius: 8, backgroundColor: colors.surfaceMuted, alignItems: "center", justifyContent: "center" },
  detailContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  detailGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  detailItem: { flexBasis: 150, flexGrow: 1, minHeight: 62, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.md, gap: spacing.xs },
  detailLabel: { color: colors.textMuted, fontSize: 11, fontWeight: "800", textTransform: "uppercase" },
  detailValue: { color: colors.text, fontSize: 14, fontWeight: "700" },
  detailStats: { flexDirection: "row", gap: spacing.md },
  statCard: { flex: 1, alignItems: "center", paddingVertical: spacing.lg },
  statValue: { color: colors.primary, fontSize: 24, fontWeight: "900" },
  conversationContent: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
  conversationBubble: { maxWidth: "86%", borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xs },
  customerBubble: { alignSelf: "flex-end", backgroundColor: colors.primarySoft },
  assistantBubble: { alignSelf: "flex-start", backgroundColor: colors.sidebar },
  conversationText: { color: colors.text, fontSize: 14, lineHeight: 21 },
  assistantConversationText: { color: colors.white },
  messageRole: { color: colors.textMuted, fontSize: 11, fontWeight: "800" },
});
