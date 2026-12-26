import { useEffect, useMemo, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import * as Linking from "expo-linking";
import * as Clipboard from "expo-clipboard";
import * as WebBrowser from "expo-web-browser";
import { CalendarDays, ChevronLeft, ChevronRight, Plus, RefreshCw, Settings } from "lucide-react-native";
import { BusinessGate } from "@/components/BusinessGate";
import { EntityManager, type EntityField } from "@/components/EntityManager";
import { CheckoutManager, SalesManager } from "@/components/OperationalManagers";
import { FinanceManager } from "@/components/FinanceManager";
import { StaffManager } from "@/components/StaffManager";
import { SpecialWorkingHoursManager } from "@/components/SpecialWorkingHoursManager";
import { ServiceAttributeManager } from "@/components/ServiceAttributeManager";
import { Button, Card, Field, MessageState, PageHeader, ScrollScreen, StatusPill, uiStyles } from "@/components/ui";
import { SelectField } from "@/components/SelectField";
import { decodeFeatureId, featureLabel, type DashboardFeatureId } from "@/domain/dashboardNavigation";
import { getConversationMessages } from "@/domain/conversations";
import type { Business, Conversation } from "@/domain/models";
import { useBusiness } from "@/providers/BusinessProvider";
import { apiClient } from "@/services/apiClient";
import { shareCsv } from "@/services/exportService";
import { dateOnly, isInPeriod, periodBounds, reportPeriods, type DashboardPeriod } from "@/domain/filters";
import { colors, radii, spacing } from "@/theme/tokens";

WebBrowser.maybeCompleteAuthSession();

export default function DashboardFeatureScreen() {
  const params = useLocalSearchParams<{ view?: string | string[] }>();
  const encoded = Array.isArray(params.view) ? params.view[0] || "" : params.view || "";
  const view = decodeFeatureId(encoded);
  if (!view) return <MessageState title="Sayfa bulunamadı" message="Bu dashboard özelliği tanınmıyor." />;
  if (view === "booking/list") return <Redirect href="/(app)/appointments" />;
  if (view === "client/list") return <Redirect href="/(app)/customers" />;
  if (view === "setup/general") return <Redirect href="/business/profile" />;
  if (view === "setup/working-hours") return <Redirect href="/business/hours" />;
  return <BusinessGate><FeatureContent view={view} /></BusinessGate>;
}

function FeatureContent({ view }: { view: DashboardFeatureId }) {
  const { business } = useBusiness();
  if (!business) return null;
  if (view.startsWith("setup/") && business.currentMembershipRole !== "owner") {
    return <MessageState title="Bu bölüme erişilemiyor" message="Kurulum ayarlarını yalnızca işletme sahibi değiştirebilir." />;
  }
  if (view === "calendar") return <CalendarFeature business={business} />;
  if (view.startsWith("messaging/")) return <MessagingFeature view={view} business={business} />;
  if (view.startsWith("report/")) return <ReportFeature view={view} business={business} />;
  if (view.startsWith("other/")) return <FinanceManager view={view} business={business} />;
  if (view === "subscription" || view === "invoice/list") return <AccountFeature view={view} business={business} />;
  if (view.startsWith("setup/")) return <SetupFeature view={view} business={business} />;
  return <RecordFeature view={view} business={business} />;
}

function CalendarFeature({ business }: { business: Business }) {
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string | string[] }>();
  const requestedDate = Array.isArray(params.date) ? params.date[0] : params.date;
  const [selectedDate, setSelectedDate] = useState(requestedDate || today());
  const [selectedStaffId, setSelectedStaffId] = useState("all");
  const [calendarView, setCalendarView] = useState<"day" | "week" | "month">(() => calendarViewFromSettings(String(business.bookingSettings.calendarView || "")));
  const [slotInterval, setSlotInterval] = useState(() => calendarIntervalFromSettings(String(business.bookingSettings.calendarSlotInterval || "")));
  const [calendarWidth, setCalendarWidth] = useState(String(business.bookingSettings.calendarWidth || "100"));
  const [textColor, setTextColor] = useState(String(business.bookingSettings.calendarTextColor || "Dinamik"));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [googleAppointments, setGoogleAppointments] = useState<Business["appointments"]>([]);
  const [googleSyncing, setGoogleSyncing] = useState(false);
  const [googleMessage, setGoogleMessage] = useState("");
  const [googleSyncNonce, setGoogleSyncNonce] = useState(0);
  const { save } = useBusiness();
  const visibleDates = calendarView === "week" ? Array.from({ length: 7 }, (_, index) => offsetDate(startOfWeek(selectedDate), index)) : [selectedDate];
  const allAppointments = [...business.appointments, ...googleAppointments];
  const slots = Array.from({ length: Math.ceil((24 * 60) / slotInterval) }, (_, index) => {
    const totalMinutes = index * slotInterval;
    return { hour: Math.floor(totalMinutes / 60), minute: totalMinutes % 60, label: `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}` };
  });
  const filterStaff = (staffId?: string | null) => selectedStaffId === "all" || staffId === selectedStaffId;
  const appointmentsFor = (date: string) => allAppointments.filter((item) => item.date === date && filterStaff(item.staffId)).sort((left, right) => left.time.localeCompare(right.time));
  const checkoutsFor = (date: string) => business.checkouts.filter((item) => item.date === date && (selectedStaffId === "all" || checkoutStaffIds(item).includes(selectedStaffId))).sort((left, right) => `${left.hour}:${left.minute}`.localeCompare(`${right.hour}:${right.minute}`));

  useEffect(() => {
    if (!business.calendarId) {
      setGoogleAppointments([]);
      setGoogleMessage("");
      return;
    }
    let cancelled = false;
    setGoogleSyncing(true);
    const from = `${offsetDate(selectedDate, -7)}T00:00:00+03:00`;
    const to = `${offsetDate(selectedDate, 14)}T23:59:59+03:00`;
    void apiClient.get<{ events?: Array<Record<string, unknown>> }>(`/api/calendar/events?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&businessId=${encodeURIComponent(business.id)}`)
      .then((result) => {
        if (cancelled) return;
        const events = (result.events || []).filter((event) => !event.extendedProperties || !String((event.extendedProperties as Record<string, unknown>).private || "").includes("checkoutId"));
        setGoogleAppointments(events.map((event, index) => {
          const start = (event.start as Record<string, unknown> | undefined)?.dateTime || (event.start as Record<string, unknown> | undefined)?.date;
          const date = start ? new Date(String(start)) : new Date();
          return { id: `google-${String(event.id || index)}`, customerName: String(event.summary || "Google Takvim"), phone: "", date: formatIstanbulDate(date), time: formatIstanbulTime(date), description: String(event.description || "Google Calendar"), status: "GOOGLE", createdAt: String(event.created || new Date().toISOString()) };
        }));
        setGoogleMessage(`Google Takvim senkronize edildi (${events.length} etkinlik).`);
      })
      .catch(() => { if (!cancelled) { setGoogleAppointments([]); setGoogleMessage("Google Takvim senkronizasyonu başarısız."); } })
      .finally(() => { if (!cancelled) setGoogleSyncing(false); });
    return () => { cancelled = true; };
  }, [business.calendarId, business.id, selectedDate, googleSyncNonce]);

  async function saveCalendarSettings() {
    const viewLabel = calendarView === "month" ? "Aylık görünüm" : calendarView === "week" ? "Haftalık görünüm" : "Günlük görünüm";
    await save({ bookingSettings: { ...business.bookingSettings, calendarView: viewLabel, calendarWidth, calendarSlotInterval: `${slotInterval} Dakika`, calendarTextColor: textColor } });
    setSettingsOpen(false);
  }

  const shiftDate = (days: number) => setSelectedDate(offsetDate(selectedDate, days));
  const widthValue = Math.max(70, Math.min(140, Number(calendarWidth) || 100));
  const gridWidth = calendarView === "month" ? Math.round(840 * widthValue / 100) : Math.round((calendarView === "week" ? 980 : 680) * widthValue / 100);

  return (
    <ScrollScreen>
      <PageHeader title="Randevu takvimi" subtitle={business.calendarId ? `Google Takvim bağlı: ${business.calendarId}` : "Google Takvim bağlı değil"} />
      <Card>
        <SelectField label="Personel" value={selectedStaffId} options={[{ value: "all", label: "Tüm personel" }, ...business.staff.map((staff) => ({ value: staff.id, label: staff.name }))]} onChange={setSelectedStaffId} />
        <View style={styles.calendarToolbar}>
          <Button variant="secondary" icon={ChevronLeft} onPress={() => shiftDate(calendarView === "month" ? -28 : calendarView === "week" ? -7 : -1)}>Önceki</Button>
          <View style={styles.calendarToolbarDate}><Text style={styles.calendarDate}>{formatCalendarDate(selectedDate, calendarView)}</Text></View>
          <Button variant="secondary" icon={ChevronRight} onPress={() => shiftDate(calendarView === "month" ? 28 : calendarView === "week" ? 7 : 1)}>Sonraki</Button>
          <Button variant="secondary" onPress={() => setSelectedDate(today())}>Bugün</Button>
        </View>
        <Field label="Tarih" value={selectedDate} onChangeText={setSelectedDate} placeholder="YYYY-AA-GG" />
        <View style={styles.dateActions}>
          <Button variant="secondary" icon={Settings} onPress={() => setSettingsOpen(true)}>Takvim ayarları</Button>
          {business.calendarId ? <Button variant="secondary" icon={RefreshCw} loading={googleSyncing} onPress={() => setGoogleSyncNonce((value) => value + 1)}>Yenile</Button> : null}
          <Button onPress={() => router.push("/feature/visit--list?create=1" as Href)}>Yeni adisyon</Button>
        </View>
      </Card>
      {googleMessage ? <Card style={styles.syncBanner}><Text style={styles.syncText}>{googleMessage}</Text></Card> : null}
      <Card style={styles.calendarCard}>
        {calendarView === "month" ? (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: gridWidth }}>
            <View style={[styles.monthGrid, { width: gridWidth }]}>
              {calendarDayLabels.map((day) => <Text key={day} style={styles.monthHeader}>{day}</Text>)}
              {getMonthGridDates(selectedDate).map((date) => {
                const dayAppointments = appointmentsFor(date);
                const dayCheckouts = checkoutsFor(date);
                return <Pressable key={date} onPress={() => { setSelectedDate(date); setCalendarView("day"); }} style={[styles.monthCell, date === today() && styles.todayCell, date.slice(0, 7) !== selectedDate.slice(0, 7) && styles.outsideMonth]}><Text style={styles.monthNumber}>{Number(date.slice(-2))}</Text>{dayAppointments.slice(0, 3).map((item) => <Text key={item.id} style={[styles.monthEvent, styles.monthAppointment]} numberOfLines={1}>{item.time} {item.customerName}</Text>)}{dayCheckouts.slice(0, 3).map((item) => <Text key={item.id} style={[styles.monthEvent, styles.monthCheckout]} numberOfLines={1}>{item.hour}:{item.minute} {item.customerName}</Text>)}{dayAppointments.length + dayCheckouts.length > 3 ? <Text style={styles.moreEvents}>+{dayAppointments.length + dayCheckouts.length - 3}</Text> : null}</Pressable>;
              })}
            </View>
          </ScrollView>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: gridWidth }}>
            <View style={[styles.timeGrid, { width: gridWidth }]}>
              <View style={styles.timeGridHeader}><View style={styles.timeLabelColumn} />{visibleDates.map((date) => <View key={date} style={[styles.dayHeader, date === today() && styles.todayHeader]}><Text style={styles.dayHeaderText}>{new Date(`${date}T12:00:00`).toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short" })}</Text><Text style={styles.dayHeaderSub}>{business.calendarId || "Takvim"}</Text></View>)}</View>
              {slots.map((slot) => <View key={slot.label} style={styles.timeGridRow}><Text style={styles.timeLabel}>{slot.label}</Text>{visibleDates.map((date) => { const dayAppointments = appointmentsFor(date).filter((item) => isInCalendarSlot(item.time, slot.hour, slot.minute, slotInterval)); const dayCheckouts = checkoutsFor(date).filter((item) => isInCalendarSlot(`${item.hour}:${item.minute}`, slot.hour, slot.minute, slotInterval)); return <View key={`${date}-${slot.label}`} style={[styles.timeCell, date === today() && styles.todayCell]}>{dayAppointments.map((item) => <Pressable key={item.id} onPress={() => router.push("/(app)/appointments" as Href)} style={[styles.calendarEvent, styles.appointmentEvent, textColor === "Açık" && styles.lightEvent]}><Text style={styles.calendarEventTitle}>{item.time} · {item.customerName}</Text><Text style={styles.calendarEventBody}>{item.description || item.status}</Text></Pressable>)}{dayCheckouts.map((item) => <Pressable key={item.id} onPress={() => router.push("/feature/visit--list" as Href)} style={[styles.calendarEvent, styles.checkoutEvent, textColor === "Açık" && styles.lightEvent]}><Text style={styles.calendarEventTitle}>{item.hour}:{item.minute} · {item.customerName}</Text><Text style={styles.calendarEventBody}>{checkoutLineNames(item, business)}</Text></Pressable>)}</View>; })}</View>)}
            </View>
          </ScrollView>
        )}
        {!allAppointments.some((item) => visibleDates.includes(item.date)) && !business.checkouts.some((item) => visibleDates.includes(item.date)) ? <Text style={uiStyles.body}>Bu tarihte randevu veya adisyon yok.</Text> : null}
      </Card>
      <Modal visible={settingsOpen} animationType="slide" transparent onRequestClose={() => setSettingsOpen(false)}>
        <View style={styles.settingsOverlay}><Card style={styles.settingsPanel}><View style={uiStyles.between}><Text style={uiStyles.sectionTitle}>Takvim ayarları</Text><Pressable onPress={() => setSettingsOpen(false)}><Text style={styles.closeText}>Kapat</Text></Pressable></View><SelectField label="Takvim görünümü" value={calendarView} options={[{ value: "day", label: "Günlük görünüm" }, { value: "week", label: "Haftalık görünüm" }, { value: "month", label: "Aylık görünüm" }]} onChange={(value) => setCalendarView(value as "day" | "week" | "month")} /><SelectField label="Takvim saat aralığı" value={String(slotInterval)} options={[{ value: "15", label: "15 dakika" }, { value: "30", label: "30 dakika" }, { value: "60", label: "60 dakika" }]} onChange={(value) => setSlotInterval(Number(value))} /><Field label="Takvim genişliği (%)" value={calendarWidth} onChangeText={setCalendarWidth} keyboardType="number-pad" /><SelectField label="Takvim yazı rengi" value={textColor} options={[{ value: "Dinamik", label: "Dinamik" }, { value: "Koyu", label: "Koyu" }, { value: "Açık", label: "Açık" }]} onChange={setTextColor} /><Button onPress={() => void saveCalendarSettings()}>Kaydet</Button></Card></View>
      </Modal>
    </ScrollScreen>
  );
}

function MessagingFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [query, setQuery] = useState("");
  const channel = view.includes("instagram") ? "instagram" : view.endsWith("sent-reminders") ? null : "whatsapp";
  const setup = view.endsWith("/setup") || view.endsWith("/register");
  const conversations = business.conversations.filter((item) => !channel || item.channel === channel);
  const visibleConversations = conversations.filter((item) => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    if (!needle) return true;
    const messageText = getConversationMessages(item).map((message) => message.text).join(" ");
    return [item.customerName, item.customerPhone, item.instagramUsername, item.customerJid, messageText].filter(Boolean).join(" ").toLocaleLowerCase("tr-TR").includes(needle);
  });
  if (view === "messaging/whatsapp/sent-reminders") return <AutomaticMessagesFeature business={business} />;
  if (setup) return <ConnectionFeature view={view} business={business} />;
  if (selected) return <ConversationDetail conversation={selected} onBack={() => setSelected(null)} />;
  return (
    <ScrollScreen>
      <PageHeader title={featureLabel(view)} subtitle={`${visibleConversations.length} görüşme`} />
      <Card><Field label="Ara" value={query} onChangeText={setQuery} placeholder="Müşteri veya mesaj ara" /></Card>
      {visibleConversations.map((conversation) => <ConversationCard key={conversation.id} conversation={conversation} onPress={() => setSelected(conversation)} />)}
      {!visibleConversations.length ? <Card><Text style={uiStyles.body}>{query.trim() ? "Arama sonucu bulunamadı." : "Bu kanalda henüz mesaj bulunmuyor."}</Text></Card> : null}
    </ScrollScreen>
  );
}

type MessageRow = {
  id: string;
  customer: string;
  channel: string;
  phone: string;
  status: "Gönderildi" | "İletildi" | "Okundu" | "Başarısız";
  date: string;
  sentAt: string;
};

function AutomaticMessagesFeature({ business }: { business: Business }) {
  const router = useRouter();
  const [customerQuery, setCustomerQuery] = useState("");
  const [period, setPeriod] = useState("Bu ay");
  const [status, setStatus] = useState("Tümü");
  const [latestFirst, setLatestFirst] = useState(true);
  const rows = useMemo<MessageRow[]>(() => business.conversations.flatMap((conversation) => {
    const messages = getConversationMessages(conversation);
    const customer = conversation.customerName || conversation.instagramUsername || conversation.customerPhone || conversation.customerJid;
    return messages.map((message, index) => {
      const updatedAt = conversation.updatedAt || conversation.createdAt || new Date().toISOString();
      const sentDate = new Date(updatedAt);
      const role = message.role;
      return {
        id: `${conversation.id}-${index}`,
        customer,
        channel: conversation.channel === "instagram" ? "Instagram" : "WhatsApp",
        phone: conversation.customerPhone || "-",
        status: String(message.status || (role === "model" || role === "assistant" ? "Gönderildi" : "Okundu")) as MessageRow["status"],
        date: Number.isNaN(sentDate.getTime()) ? updatedAt.slice(0, 10) : dateOnly(sentDate),
        sentAt: updatedAt,
      };
    });
  }), [business.conversations]);
  const filteredRows = useMemo(() => {
    const query = customerQuery.trim().toLocaleLowerCase("tr-TR");
    return rows
      .filter((row) => !query || row.customer.toLocaleLowerCase("tr-TR").startsWith(query))
      .filter((row) => period === "Tümü" || isMessageInPeriod(row.date, period))
      .filter((row) => status === "Tümü" || row.status === status)
      .sort((left, right) => {
        const difference = new Date(right.sentAt).getTime() - new Date(left.sentAt).getTime();
        return latestFirst ? difference : -difference;
      });
  }, [customerQuery, latestFirst, period, rows, status]);
  const counts = useMemo(() => ({
    Tümü: rows.length,
    Gönderildi: rows.filter((row) => row.status === "Gönderildi").length,
    İletildi: rows.filter((row) => row.status === "İletildi").length,
    Okundu: rows.filter((row) => row.status === "Okundu").length,
    Başarısız: rows.filter((row) => row.status === "Başarısız").length,
  }), [rows]);

  return (
    <ScrollScreen>
      <PageHeader title="Tüm Mesajlar" subtitle={`${filteredRows.length} mesaj`} />
      <Card>
        <Field label="Müşteri" value={customerQuery} onChangeText={setCustomerQuery} placeholder="Tümü" />
        <SelectField label="Sıralama" value={latestFirst ? "latest" : "oldest"} options={[{ value: "latest", label: "En yeni önce" }, { value: "oldest", label: "En eski önce" }]} onChange={(value) => setLatestFirst(value === "latest")} />
        <SelectField label="Tarih aralığı" value={period} options={[{ value: "Bu ay", label: "Bu ay" }, { value: "Bugün", label: "Bugün" }, { value: "Dün", label: "Dün" }, { value: "Tümü", label: "Tümü" }]} onChange={setPeriod} />
        <View style={styles.statusFilters}>
          {(["Tümü", "Gönderildi", "İletildi", "Okundu", "Başarısız"] as const).map((label) => <Pressable key={label} onPress={() => setStatus(label)} style={[styles.statusFilter, status === label && styles.statusFilterActive]}><Text style={[styles.statusFilterText, status === label && styles.statusFilterTextActive]}>{label} {counts[label]}</Text></Pressable>)}
        </View>
        <Button variant="secondary" onPress={() => router.push("/feature/setup--salon-bot-settings" as Href)}>Bot ayarlarına git</Button>
      </Card>
      {filteredRows.map((row) => <Card key={row.id}><View style={uiStyles.between}><Text style={styles.itemTitle}>{row.customer}</Text><StatusPill label={row.channel} /></View><Text style={uiStyles.body}>{row.phone} · {row.date}</Text><Text style={uiStyles.body}>{row.status} · {row.sentAt === "-" ? "-" : new Date(row.sentAt).toLocaleString("tr-TR")}</Text></Card>)}
      {!filteredRows.length ? <Card><Text style={uiStyles.body}>Bu filtrelerle eşleşen mesaj bulunmuyor.</Text></Card> : null}
    </ScrollScreen>
  );
}

function ConversationCard({ conversation, onPress }: { conversation: Conversation; onPress: () => void }) {
  const messages = getConversationMessages(conversation);
  const lastText = messages.at(-1)?.text || "";
  return (
    <Card>
      <View style={uiStyles.between}>
        <Text style={styles.itemTitle}>{conversation.customerName || conversation.instagramUsername || conversation.customerPhone || conversation.customerJid}</Text>
        <StatusPill label={conversation.channel === "instagram" ? "Instagram" : "WhatsApp"} />
      </View>
      <Text style={uiStyles.body} numberOfLines={3}>{lastText || `${messages.length} mesaj`}</Text>
      <Button variant="secondary" onPress={onPress}>Görüşmeyi aç</Button>
    </Card>
  );
}

function ConversationDetail({ conversation, onBack }: { conversation: Conversation; onBack: () => void }) {
  const messages = getConversationMessages(conversation);
  return (
    <ScrollScreen>
      <PageHeader title={conversation.customerName || conversation.instagramUsername || conversation.customerPhone || "Görüşme"} subtitle={conversation.channel === "instagram" ? "Instagram" : "WhatsApp"} />
      <Button variant="secondary" onPress={onBack}>Görüşmelere dön</Button>
      {messages.map((message, index) => {
        const role = message.role;
        const customer = role === "user" || role === "customer" || role === "incoming";
        const body = message.text;
        return (
          <View key={`${index}-${body.slice(0, 12)}`} style={[styles.messageBubble, customer ? styles.customerMessage : styles.assistantMessage]}>
            <Text style={styles.messageRole}>{customer ? "Müşteri" : "Aloyz"}</Text>
            <Text style={styles.messageText}>{body || "Desteklenmeyen mesaj içeriği"}</Text>
          </View>
        );
      })}
      {!messages.length ? <Card><Text style={uiStyles.body}>Bu görüşmede mesaj bulunmuyor.</Text></Card> : null}
    </ScrollScreen>
  );
}

function ConnectionFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const { refresh, save } = useBusiness();
  const router = useRouter();
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [whatsappStatus, setWhatsappStatus] = useState<string | null>(null);
  const [statusNonce, setStatusNonce] = useState(0);
  const [connecting, setConnecting] = useState(false);
  const instagram = view.includes("instagram");
  const [channelActive, setChannelActive] = useState(Boolean(instagram ? business.botSettings.instagram : business.botSettings.whatsapp));
  const [testMode, setTestMode] = useState(Boolean(business.test_mode));
  useEffect(() => {
    if (instagram || !business.slug) return;
    let cancelled = false;
    void apiClient.get<{ instances?: Array<Record<string, unknown>> }>(`/api/instances/list?name=${encodeURIComponent(business.slug)}`)
      .then((result) => {
        if (cancelled) return;
        const instance = result.instances?.[0];
        setWhatsappStatus(String(instance?.connectionStatus || instance?.status || instance?.instance && (instance.instance as Record<string, unknown>).status || "") || null);
      })
      .catch(() => setWhatsappStatus(null));
    return () => { cancelled = true; };
  }, [business.slug, instagram, statusNonce]);
  const connected = instagram
    ? Boolean(business.instagram_page_id || business.botSettings.instagramConnected)
    : Boolean(["open", "connected"].includes(String(whatsappStatus).toLowerCase()) || business.botSettings.whatsappConnected);

  async function saveChannelSettings() {
    await save({ test_mode: testMode, botSettings: { ...business.botSettings, ...(instagram ? { instagram: channelActive } : { whatsapp: channelActive }) } });
  }

  async function disconnect() {
    try {
      if (instagram) await apiClient.post("/api/integrations/instagram/disconnect");
      else await apiClient.delete(`/api/instances/delete?slug=${encodeURIComponent(business.slug)}`);
      await save({
        ...(instagram ? { instagram_page_id: null } : { is_active: false }),
        botSettings: { ...business.botSettings, ...(instagram ? { instagram: false, instagramConnected: false } : { whatsapp: false, whatsappConnected: false }) },
      });
      await refresh();
    } catch (caught) {
      Alert.alert("Bağlantı güncellenemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    }
  }

  async function prepareWhatsapp() {
    setConnecting(true);
    try {
      await apiClient.post("/api/instances/create", { slug: business.slug, businessId: business.id });
      const result = await apiClient.get<{ qrBase64: string | null }>(`/api/instances/qr?slug=${encodeURIComponent(business.slug)}`);
      if (result.qrBase64) setQrCode(result.qrBase64.startsWith("data:image") ? result.qrBase64 : `data:image/png;base64,${result.qrBase64}`);
      else Alert.alert("QR kod alınamadı", "Bağlantı servisi henüz QR kod üretmedi. Birkaç saniye sonra yeniden deneyin.");
      await save({ is_active: true, botSettings: { ...business.botSettings, whatsapp: true } });
    } catch (caught) {
      Alert.alert("WhatsApp hazırlanamadı", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setConnecting(false);
    }
  }

  async function connectInstagram() {
    setConnecting(true);
    try {
      const returnUrl = Linking.createURL("instagram");
      const response = await apiClient.get<{ url: string; returnUrl: string }>(`/api/mobile/integrations/instagram/connect?returnUrl=${encodeURIComponent(returnUrl)}`);
      const result = await WebBrowser.openAuthSessionAsync(response.url, response.returnUrl);
      if (result.type === "success") {
        const status = Linking.parse(result.url).queryParams?.instagram;
        if (status === "connected") await refresh();
        else if (status === "failed") Alert.alert("Instagram bağlanamadı", "Instagram yetkilendirmesi tamamlanamadı.");
      }
    } catch (caught) {
      Alert.alert("Instagram bağlanamadı", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setConnecting(false);
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title={featureLabel(view)} subtitle="Bağlantı durumu web dashboard ile ortaktır." />
      <Card>
        <View style={uiStyles.between}>
          <Text style={styles.itemTitle}>{instagram ? "Instagram" : "WhatsApp"}</Text>
          <StatusPill label={connected ? "Bağlı" : "Bağlı değil"} tone={connected ? "success" : "warning"} />
        </View>
        {instagram && business.botSettings.instagramProfilePicture ? (
          <Image source={{ uri: String(business.botSettings.instagramProfilePicture) }} style={styles.profileImage} />
        ) : null}
        <Toggle label={`${instagram ? "Instagram" : "WhatsApp"} aktif`} value={channelActive} onChange={(value) => { setChannelActive(value); void save({ botSettings: { ...business.botSettings, ...(instagram ? { instagram: value } : { whatsapp: value }) } }); }} />
        <Toggle label="Test modu" value={testMode} onChange={(value) => { setTestMode(value); void save({ test_mode: value }); }} />
        {qrCode ? <Image source={{ uri: qrCode }} style={styles.qrImage} resizeMode="contain" /> : null}
        {qrCode ? <Text style={uiStyles.body}>WhatsApp uygulamasında Bağlı cihazlar bölümünden bu QR kodu okutun.</Text> : null}
        {connected ? <Button variant="danger" onPress={() => void disconnect()}>Bağlantıyı kaldır</Button> : !instagram ? <Button loading={connecting} onPress={() => void prepareWhatsapp()}>WhatsApp QR kodu oluştur</Button> : <Button loading={connecting} onPress={() => void connectInstagram()}>Instagram ile bağlan</Button>}
        {!connected && qrCode ? <Button variant="secondary" onPress={() => { setStatusNonce((value) => value + 1); void refresh(); }}>Bağlantıyı kontrol et</Button> : null}
        {instagram ? <Button variant="secondary" onPress={() => void Linking.openURL("https://www.instagram.com/accounts/manage_access/")}>Instagram test kullanıcısı erişimini yönet</Button> : null}
        {connected ? <Button variant="secondary" onPress={() => router.push((instagram ? "/feature/messaging--instagram--list" : "/feature/messaging--whatsapp--list") as Href)}>Mesajlara git</Button> : null}
        <Button variant="secondary" onPress={() => void saveChannelSettings()}>Ayarları kaydet</Button>
      </Card>
    </ScrollScreen>
  );
}

function ReportFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const [period, setPeriod] = useState<DashboardPeriod>("Bu ay");
  const [sortDesc, setSortDesc] = useState(true);
  const checkouts = business.checkouts.filter((item) => isInPeriod(item.date, period));
  const productSales = nestedRows(business, "productSales").filter((item) => isInPeriod(String(item.date || ""), period));
  const packageSales = nestedRows(business, "packageSales").filter((item) => isInPeriod(String(item.date || ""), period));
  const expenses = nestedRows(business, "expenses").filter((item) => isInPeriod(String(item.date || ""), period));
  const payments = nestedRows(business, "payments").filter((item) => isInPeriod(String(item.date || ""), period));
  const commissions = nestedRows(business, "commissions").filter((item) => isInPeriod(String(item.date || ""), period));
  const checkoutTotal = checkouts.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const collectedTotal = checkouts.reduce((sum, item) => sum + (item.payments || []).reduce((total, payment) => total + Number(payment.amount || 0), 0), 0) + sumRecords(payments, "amount");
  const expenseTotal = sumRecords(expenses, "amount");
  const productTotal = sumRecords(productSales, "total");
  const packageTotal = sumRecords(packageSales, "total");
  const staffRows = business.staff.map((staff) => {
    const entries = checkouts.filter((item) => item.staffId === staff.id || item.lines?.some((line) => String(line.staffId || "") === staff.id));
    const serviceTotal = entries.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const commission = commissions.filter((item) => String(item.staffId || "") === staff.id).reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const latestActivity = [...entries.map((item) => item.date), ...commissions.filter((item) => String(item.staffId || "") === staff.id).map((item) => String(item.date || ""))].sort().at(-1) || "-";
    return { staff, serviceCount: entries.length, serviceTotal, commission, net: serviceTotal - commission, latestActivity };
  }).sort((a, b) => sortDesc ? b.latestActivity.localeCompare(a.latestActivity) : a.latestActivity.localeCompare(b.latestActivity));
  const cashierRows = [["Hizmet geliri", checkoutTotal], ["Ürün satışları", productTotal], ["Paket satışları", packageTotal], ["Tahsilatlar", collectedTotal], ["Masraflar", expenseTotal], ["Bekleyen", Math.max(0, checkoutTotal - collectedTotal)], ["Net kasa", collectedTotal - expenseTotal]];
  const salesRows = [["Hizmet", checkouts.length, checkoutTotal], ["Ürün", productSales.length, productTotal], ["Paket", packageSales.length, packageTotal]];
  async function exportReport() {
    const rows = view === "report/staff" ? [["Personel", "Hizmet sayısı", "Hizmet tutarı", "Komisyon", "Net", "Son işlem"], ...staffRows.map((row) => [row.staff.name, String(row.serviceCount), String(row.serviceTotal), String(row.commission), String(row.net), row.latestActivity])] : view === "report/sales" ? [["Kalem", "Adet", "Toplam"], ...salesRows.map((row) => [String(row[0]), String(row[1]), String(row[2])])] : [["Kalem", "Tutar"], ...cashierRows.map((row) => [String(row[0]), String(row[1])])];
    try { await shareCsv(`aloyz-${view.replace("/", "-")}-${period}.csv`, rows); } catch (caught) { Alert.alert("Rapor paylaşılamadı", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin."); }
  }
  return <ScrollScreen><PageHeader title={featureLabel(view)} subtitle={`${period} dönemindeki işletme verileri`} /><Card><SelectField label="Dönem" value={period} options={reportPeriods.map((value) => ({ value, label: value }))} onChange={(value) => setPeriod(value as DashboardPeriod)} /><View style={styles.reportActions}><Button variant="secondary" onPress={() => setSortDesc((value) => !value)}>{sortDesc ? "Yeni → Eski" : "Eski → Yeni"}</Button><Button variant="secondary" onPress={() => void exportReport()}>İndir</Button></View></Card>{view === "report/staff" ? staffRows.map((row) => <Card key={row.staff.id}><Text style={styles.itemTitle}>{row.staff.name}</Text><Text style={uiStyles.body}>{row.serviceCount} hizmet · {money(row.serviceTotal)}</Text><Text style={uiStyles.body}>Komisyon: {money(row.commission)} · Net: {money(row.net)}</Text><Text style={uiStyles.body}>Son işlem: {row.latestActivity}</Text></Card>) : view === "report/sales" ? <><View style={styles.metricGrid}><Metric label="Hizmet toplamı" value={money(checkoutTotal)} /><Metric label="Ürün satışları" value={money(productTotal)} /><Metric label="Paket satışları" value={money(packageTotal)} /></View>{salesRows.map((row) => <Card key={String(row[0])}><View style={uiStyles.between}><Text style={styles.itemTitle}>{row[0]}</Text><Text style={styles.metricValue}>{money(Number(row[2]))}</Text></View><Text style={uiStyles.body}>{row[1]} kayıt</Text></Card>)}</> : <><View style={styles.metricGrid}><Metric label="Hizmet toplamı" value={money(checkoutTotal)} /><Metric label="Tahsil edilen" value={money(collectedTotal)} /><Metric label="Bekleyen" value={money(Math.max(0, checkoutTotal - collectedTotal))} /><Metric label="Net kasa" value={money(collectedTotal - expenseTotal)} /></View>{cashierRows.map((row) => <Card key={String(row[0])}><View style={uiStyles.between}><Text style={styles.itemTitle}>{row[0]}</Text><Text style={styles.metricValue}>{money(Number(row[1]))}</Text></View></Card>)}</>}</ScrollScreen>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <Card style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={uiStyles.body}>{label}</Text></Card>;
}

function AccountFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const [detailOpen, setDetailOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const created = business.createdAt ? new Date(business.createdAt) : new Date();
  const safeCreated = Number.isNaN(created.getTime()) ? new Date() : created;
  const trialEndsAt = new Date(safeCreated);
  trialEndsAt.setDate(trialEndsAt.getDate() + 14);
  const explicitAccess = typeof business.botSettings.hasAccessTill === "string" ? new Date(business.botSettings.hasAccessTill) : null;
  const accessTill = explicitAccess && !Number.isNaN(explicitAccess.getTime()) ? explicitAccess : trialEndsAt;
  const active = accessTill.getTime() >= Date.now();
  const trialActive = Date.now() <= trialEndsAt.getTime();
  const invoice = trialActive && active
    ? { date: safeCreated, description: "14 günlük ücretsiz deneme", amount: 0, status: "Aktif" }
    : { date: accessTill, description: "Aloyz aylık abonelik", amount: 500, status: active ? "Aktif" : "Ödeme bekleniyor" };

  async function exportInvoice() {
    try {
      await shareCsv(`aloyz-fatura-${today()}.csv`, [["Fatura tarihi", "Açıklama", "Tutar", "Durum"], [invoice.date.toLocaleDateString("tr-TR"), invoice.description, String(invoice.amount), invoice.status]]);
    } catch (caught) {
      Alert.alert("Fatura paylaşılamadı", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title={featureLabel(view)} />
      {view === "subscription" ? (
        <Card>
          <StatusPill label={active ? "Aktif" : "Ödeme bekleniyor"} tone={active ? "success" : "danger"} />
          <Text style={styles.itemTitle}>Aloyz · ₺500 / ay</Text>
          <Text style={uiStyles.body}>{trialActive ? "14 günlük deneme süreniz devam ediyor." : "Aylık üyelik"}</Text>
          <Text style={uiStyles.body}>Erişim bitişi: {accessTill.toLocaleDateString("tr-TR")}</Text>
          {!active ? <><Text style={uiStyles.body}>Ödeme açıklamasına hesap e-postanızı yazarak üyeliğinizi yenileyebilirsiniz.</Text><Button variant="secondary" onPress={() => setPaymentOpen(true)}>Ödeme bilgileri</Button></> : null}
          <View style={styles.reportActions}><Button variant="secondary" onPress={() => setDetailOpen(true)}>Abonelik detayını aç</Button><Button variant="secondary" onPress={() => void exportInvoice()}>Abonelik CSV olarak paylaş</Button></View>
        </Card>
      ) : (
        <>
          <Card>
            <Text style={styles.itemTitle}>{invoice.description}</Text>
            <Text style={uiStyles.body}>{invoice.date.toLocaleDateString("tr-TR")} · {money(invoice.amount)}</Text>
            <StatusPill label={invoice.status} tone={active ? "success" : "warning"} />
          </Card>
          <View style={styles.reportActions}><Button variant="secondary" onPress={() => setDetailOpen(true)}>Fatura detayını aç</Button><Button variant="secondary" onPress={() => void exportInvoice()}>Faturayı CSV olarak paylaş</Button></View>
          <Modal visible={detailOpen} transparent animationType="slide" onRequestClose={() => setDetailOpen(false)}><View style={styles.settingsOverlay}><Card style={styles.settingsPanel}><View style={uiStyles.between}><Text style={uiStyles.sectionTitle}>Fatura ve ödeme bilgileri</Text><Pressable onPress={() => setDetailOpen(false)}><Text style={styles.closeText}>Kapat</Text></Pressable></View><Text style={uiStyles.body}>Tarih: {invoice.date.toLocaleDateString("tr-TR")}</Text><Text style={uiStyles.body}>Açıklama: {invoice.description}</Text><Text style={uiStyles.body}>Tutar: {money(invoice.amount)}</Text><Text style={uiStyles.body}>Durum: {invoice.status}</Text><Button onPress={() => void exportInvoice()}>Faturayı paylaş</Button></Card></View></Modal>
        </>
      )}
      <Modal visible={detailOpen && view === "subscription"} transparent animationType="slide" onRequestClose={() => setDetailOpen(false)}><View style={styles.settingsOverlay}><Card style={styles.settingsPanel}><View style={uiStyles.between}><Text style={uiStyles.sectionTitle}>Abonelik ve ödeme bilgileri</Text><Pressable onPress={() => setDetailOpen(false)}><Text style={styles.closeText}>Kapat</Text></Pressable></View><Text style={uiStyles.body}>Tarih: {invoice.date.toLocaleDateString("tr-TR")}</Text><Text style={uiStyles.body}>Açıklama: {invoice.description}</Text><Text style={uiStyles.body}>Tutar: {money(invoice.amount)}</Text><Text style={uiStyles.body}>Durum: {invoice.status}</Text><Button onPress={() => void exportInvoice()}>Aboneliği paylaş</Button></Card></View></Modal>
      <Modal visible={paymentOpen} transparent animationType="slide" onRequestClose={() => setPaymentOpen(false)}><View style={styles.settingsOverlay}><Card style={styles.settingsPanel}><View style={uiStyles.between}><Text style={uiStyles.sectionTitle}>Ödeme bilgileri</Text><Pressable onPress={() => setPaymentOpen(false)}><Text style={styles.closeText}>Kapat</Text></Pressable></View><Text style={uiStyles.body}>IBAN: TR840004600248888000386062</Text><Text style={uiStyles.body}>Alıcı: Emre BOZKURT</Text><Text style={uiStyles.body}>Açıklama kısmına hesap e-postanızı yazın: {business.email || "hesap e-postanız"}</Text><Text style={uiStyles.body}>Ödemenizden sonra erişim en fazla 1 gün içinde güncellenir.</Text><Button onPress={() => setPaymentOpen(false)}>Tamam</Button></Card></View></Modal>
    </ScrollScreen>
  );
}

function SetupFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const { save } = useBusiness();
  const router = useRouter();
  const rows = setupRows(view, business);
  const isBot = view === "setup/salon-bot-settings";

  if (view === "setup/connections") {
    return (
      <ScrollScreen>
        <PageHeader title={featureLabel(view)} />
        <ConnectionSummary label="WhatsApp" connected={Boolean(business.botSettings.whatsappConnected)} onPress={() => router.push("/feature/messaging--whatsapp--register" as Href)} actionLabel="WhatsApp kurulumunu aç" />
        <ConnectionSummary label="Instagram" connected={Boolean(business.instagram_page_id || business.botSettings.instagramConnected)} onPress={() => router.push("/feature/messaging--instagram--setup" as Href)} actionLabel="Instagram kurulumunu aç" />
        <ConnectionSummary label="Google Takvim" connected={Boolean(business.calendarId)} onPress={() => router.push("/feature/setup--booking_settings" as Href)} actionLabel="Takvim ayarlarını aç" />
      </ScrollScreen>
    );
  }

  if (view === "setup/special-working-hours") return <SpecialWorkingHoursManager business={business} />;
  if (view === "setup/service_durations") return <ServiceAttributeManager business={business} mode="duration" />;
  if (view === "setup/service_prices") return <ServiceAttributeManager business={business} mode="price" />;
  if (view === "setup/booking_settings") return <BookingSettingsFeature business={business} />;
  if (view === "setup/staff") return <StaffManager business={business} />;
  if (isBot) return <BotSettingsFeature business={business} />;

  const config = setupManagerConfig(view, business);

  async function saveRows(next: ManagedRecord[]) {
    if (["setup/staff"].includes(view)) {
      await save({ staff: next as unknown as Business["staff"] });
      return;
    }
    if (["setup/services", "setup/service_durations", "setup/service_prices"].includes(view)) {
      await save({ services: next as unknown as Business["services"] });
      return;
    }
    if (config?.promotionField) {
      await save({ promotions: { ...business.promotions, [config.promotionField]: next } });
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title={featureLabel(view)} subtitle={`${rows.length} kayıt`} />
      {view.startsWith("other/") ? <FinanceSummary view={view} business={business} /> : null}
      {!isBot && config ? (
        <EntityManager
          records={rows as ManagedRecord[]}
          fields={config.fields}
          createLabel={config.createLabel}
          {...(config.defaults ? { createDefaults: config.defaults } : {})}
          getTitle={(row) => String(row.name || row.title || row.date || "Kayıt")}
          getSubtitle={(row) => config.subtitle(row)}
          onChange={saveRows}
        />
      ) : null}
    </ScrollScreen>
  );
}

function BotSettingsFeature({ business }: { business: Business }) {
  const { save } = useBusiness();
  const [active, setActive] = useState(Boolean(business.is_active));
  const [testMode, setTestMode] = useState(Boolean(business.test_mode));
  const [whatsapp, setWhatsapp] = useState(Boolean(business.botSettings.whatsapp));
  const [instagram, setInstagram] = useState(Boolean(business.botSettings.instagram));
  const [menu, setMenu] = useState(business.menu_or_services || "");
  const [welcome, setWelcome] = useState(business.welcome_message || "");
  const [instructions, setInstructions] = useState(business.special_instructions || "");
  const [faqs, setFaqs] = useState<Array<{ question: string; answer: string }>>(Array.isArray(business.faqs) ? business.faqs : []);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await save({
        is_active: active,
        test_mode: testMode,
        menu_or_services: menu,
        welcome_message: welcome,
        special_instructions: instructions,
        faqs,
        botSettings: {
          ...business.botSettings,
          active,
          whatsapp,
          instagram,
        },
      });
      Alert.alert("Kaydedildi", "Bot ayarları güncellendi.");
    } catch (caught) {
      Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title="Bot ayarları" subtitle="Web panelindeki otomasyon ve içerik ayarları." />
      <Card>
        <Toggle label="Bot aktif" value={active} onChange={setActive} />
        <Toggle label="Test modu" value={testMode} onChange={setTestMode} />
        <Toggle label="WhatsApp otomasyonu" value={whatsapp} onChange={(value) => { setWhatsapp(value); if (value) setActive(true); }} />
        <Toggle label="Instagram otomasyonu" value={instagram} onChange={(value) => { setInstagram(value); if (value) setActive(true); }} />
      </Card>
      <Card>
        <Field label="Hizmetler / menü" value={menu} onChangeText={setMenu} multiline placeholder="Hizmetlerinizi, fiyatlarınızı ve menünüzü yazın" />
        <Field label="Karşılama mesajı" value={welcome} onChangeText={setWelcome} multiline placeholder="Müşteriye gönderilecek ilk mesaj" />
        <Field label="Özel talimatlar" value={instructions} onChangeText={setInstructions} multiline placeholder="Botun uyması gereken kurallar" />
      </Card>
      <Card>
        <View style={uiStyles.between}>
          <Text style={uiStyles.sectionTitle}>Sık sorulan sorular</Text>
          <Button variant="secondary" icon={Plus} onPress={() => setFaqs((current) => [...current, { question: "", answer: "" }])}>Yeni soru</Button>
        </View>
        {faqs.map((faq, index) => (
          <Card key={`${index}-${faq.question}`} style={styles.faqCard}>
            <Field label="Soru" value={faq.question} onChangeText={(value) => setFaqs((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, question: value } : item))} />
            <Field label="Cevap" value={faq.answer} onChangeText={(value) => setFaqs((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, answer: value } : item))} multiline />
            <Button variant="danger" onPress={() => setFaqs((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Soruyu sil</Button>
          </Card>
        ))}
        {!faqs.length ? <Text style={uiStyles.body}>Henüz sık sorulan soru eklenmedi.</Text> : null}
      </Card>
      <Button loading={saving} onPress={() => void submit()}>Kaydet</Button>
    </ScrollScreen>
  );
}

function FinanceSummary({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const rows = recordRows(view, business);
  const amount = rows.reduce((sum, row) => sum + Number(row.amount || row.total || 0), 0);
  const remaining = rows.reduce((sum, row) => sum + Math.max(0, Number(row.amount || row.total || 0) - Number(row.paidAmount || 0)), 0);
  const label = view.includes("receivable") ? "Açık alacak" : view.includes("debt") ? "Açık borç" : view.includes("expense") ? "Toplam masraf" : view.includes("commission") ? "Toplam komisyon" : "Toplam tahsilat";
  return <View style={styles.financeSummary}><Metric label={label} value={money(view.includes("receivable") || view.includes("debt") ? remaining : amount)} /><Metric label="Kayıt" value={String(rows.length)} /></View>;
}

function BookingSettingsFeature({ business }: { business: Business }) {
  const { save } = useBusiness();
  const [interval, setInterval] = useState(() => normalizeBookingInterval(String(business.bookingSettings.interval || "")));
  const [timeFormat, setTimeFormat] = useState(() => normalizeBookingTimeFormat(String(business.bookingSettings.timeFormat || "")));
  const [cancellation, setCancellation] = useState(Boolean(business.bookingSettings.cancellation));
  const [reminder, setReminder] = useState(Boolean(business.bookingSettings.reminder));
  const [calendarId, setCalendarId] = useState(business.calendarId || "");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  async function submit() {
    setSaving(true);
    try {
      await save({ bookingSettings: { ...business.bookingSettings, interval, timeFormat, cancellation, reminder }, calendarId: calendarId.trim() });
      Alert.alert("Kaydedildi", "Online randevu ayarları güncellendi.");
    } catch (caught) {
      Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title="Online randevu ayarları" />
      <Card>
        <SelectField label="Randevu aralığı" value={interval} options={[{ value: "15 dakikada bir", label: "15 dakikada bir" }, { value: "30 dakikada bir", label: "30 dakikada bir" }, { value: "60 dakikada bir", label: "60 dakikada bir" }]} onChange={setInterval} />
        <SelectField label="Saat formatı" value={timeFormat} options={[{ value: "14:30", label: "14:30" }, { value: "2:30 PM", label: "2:30 PM" }]} onChange={setTimeFormat} />
        <Toggle label="Müşteri iptaline izin ver" value={cancellation} onChange={setCancellation} />
        <Toggle label="Randevu hatırlatması" value={reminder} onChange={setReminder} />
        <Field label="Google Takvim e-posta / kimlik" value={calendarId} onChangeText={setCalendarId} autoCapitalize="none" placeholder="Takvim bağlantısını kaldırmak için boş bırakın" />
        <Text style={uiStyles.sectionTitle}>Google Takvim entegrasyonu</Text>
        {calendarId ? <StatusPill label={`Bağlı: ${calendarId}`} tone="success" /> : null}
        <Text style={uiStyles.body}>Takvimi paylaşmak için Google Takvim ayarlarında servis hesabına Editor yetkisi verin.</Text>
        <View style={styles.calendarAccount}><Text style={styles.calendarAccountText}>arkansas@arkansas-495411.iam.gserviceaccount.com</Text><Button variant="secondary" onPress={() => { void Clipboard.setStringAsync("arkansas@arkansas-495411.iam.gserviceaccount.com"); setCopied(true); }}>{copied ? "Kopyalandı" : "Kopyala"}</Button></View>
        {calendarId ? <Button variant="danger" disabled={saving} onPress={() => setCalendarId("")}>Bağlantıyı kes</Button> : null}
        <Button loading={saving} onPress={() => void submit()}>Kaydet</Button>
      </Card>
    </ScrollScreen>
  );
}

function ConnectionSummary({ label, connected, onPress, actionLabel }: { label: string; connected: boolean; onPress: () => void; actionLabel: string }) {
  return <Card><View style={uiStyles.between}><Text style={styles.itemTitle}>{label}</Text><StatusPill label={connected ? "Bağlı" : "Bağlı değil"} tone={connected ? "success" : "warning"} /></View><Button variant="secondary" onPress={onPress}>{actionLabel}</Button></Card>;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return <View style={uiStyles.between}><Text style={styles.itemTitle}>{label}</Text><Switch value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primary }} /></View>;
}

function RecordFeature({ view, business }: { view: DashboardFeatureId; business: Business }) {
  const { save } = useBusiness();
  const params = useLocalSearchParams<{ create?: string | string[] }>();
  const autoOpen = params.create === "1" || (Array.isArray(params.create) && params.create[0] === "1");
  const rows = view === "visit/list" ? business.checkouts : recordRows(view, business);
  const config = recordManagerConfig(view, business);

  async function saveRows(next: ManagedRecord[]) {
    if (view === "visit/list") {
      await save({ checkouts: next as unknown as Business["checkouts"] });
      return;
    }
    if (config?.promotionField) {
      await save({ promotions: { ...business.promotions, [config.promotionField]: next } });
    }
  }

  return (
    <ScrollScreen>
      <PageHeader title={featureLabel(view)} subtitle={`${rows.length} kayıt`} />
      {view === "visit/list" ? <CheckoutManager business={business} autoOpen={autoOpen} /> : null}
      {view === "product_sale/list" ? <SalesManager business={business} kind="product" autoOpen={autoOpen} /> : null}
      {view === "package_sale/list" ? <SalesManager business={business} kind="package" autoOpen={autoOpen} /> : null}
      {!(["visit/list", "product_sale/list", "package_sale/list"] as DashboardFeatureId[]).includes(view) && config ? (
        <EntityManager
          records={rows as ManagedRecord[]}
          fields={config.fields}
          createLabel={config.createLabel}
          {...(config.defaults ? { createDefaults: config.defaults } : {})}
          getTitle={(row) => String(row.title || row.customerName || row.personName || row.name || row.date || "Kayıt")}
          getSubtitle={(row) => config.subtitle(row)}
          onChange={saveRows}
          autoOpen={autoOpen}
        />
      ) : null}
      {!(["visit/list", "product_sale/list", "package_sale/list"] as DashboardFeatureId[]).includes(view) && !config ? <Card><Text style={uiStyles.body}>Bu görünüm için kayıt düzenleyicisi bulunamadı.</Text></Card> : null}
    </ScrollScreen>
  );
}

function RecordCard({ row }: { row: Record<string, unknown> }) {
  const entries = Object.entries(row).filter(([, value]) => ["string", "number", "boolean"].includes(typeof value)).slice(0, 7);
  const title = String(row.name || row.title || row.customerName || row.personName || row.date || "Kayıt");
  return (
    <Card>
      <Text style={styles.itemTitle}>{title}</Text>
      {entries.map(([key, value]) => <View key={key} style={uiStyles.between}><Text style={styles.key}>{key}</Text><Text style={styles.value} numberOfLines={2}>{typeof value === "boolean" ? (value ? "Evet" : "Hayır") : String(value)}</Text></View>)}
    </Card>
  );
}

function setupRows(view: DashboardFeatureId, business: Business) {
  if (["setup/staff"].includes(view)) return business.staff as unknown as Record<string, unknown>[];
  if (["setup/services", "setup/service_durations", "setup/service_prices"].includes(view)) return business.services as unknown as Record<string, unknown>[];
  if (view === "setup/products") return nestedRows(business, "products");
  if (view === "setup/service_packages") return nestedRows(business, "packages");
  if (view === "setup/tag_settings") return nestedRows(business, "tags");
  if (view === "setup/special-working-hours") return nestedRows(business, "specialWorkingHours");
  if (view === "setup/booking_settings") return [business.bookingSettings];
  return [];
}

type ManagedRecord = Record<string, unknown> & { id?: string };
type ManagerConfig = {
  fields: EntityField[];
  createLabel: string;
  promotionField?: string;
  defaults?: ManagedRecord;
  subtitle: (row: ManagedRecord) => string;
};

const today = () => dateOnly();
const createdAt = () => new Date().toISOString();

function setupManagerConfig(view: DashboardFeatureId, business: Business): ManagerConfig | null {
  const staffOptions = business.staff.map((item) => ({ value: item.id, label: item.name, subtitle: item.role }));
  const serviceOptions = business.services.map((item) => ({ value: item.id, label: item.name, subtitle: `${item.duration} dk · ${money(item.price)}` }));
  const configs: Partial<Record<DashboardFeatureId, ManagerConfig>> = {
    "setup/staff": {
      createLabel: "Yeni personel",
      fields: [textField("name", "Ad soyad", true), textField("email", "E-posta"), textField("phone", "Telefon"), selectField("role", "Görev", [{ value: "Hesap sahibi", label: "Hesap sahibi" }, { value: "Personel", label: "Personel" }]), selectField("accessRole", "Erişim yetkisi", [{ value: "owner", label: "İşletme sahibi erişimi" }, { value: "employee", label: "Çalışan erişimi" }]), numberField("commissionRate", "Komisyon oranı"), textField("commissionNotes", "Komisyon notları", false, undefined, true), booleanField("onlineBooking", "Online randevuya açık"), booleanField("calendarVisible", "Takvimde göster")],
      defaults: { onlineBooking: true, calendarVisible: true, accessRole: "employee", workingHours: {} },
      subtitle: (row) => [row.role, row.phone].filter(Boolean).join(" · "),
    },
    "setup/services": {
      createLabel: "Yeni hizmet",
      fields: [textField("name", "Hizmet adı", true), selectField("gender", "Cinsiyet / hedef grup", [{ value: "Kadın", label: "Kadın" }, { value: "Erkek", label: "Erkek" }, { value: "Unisex", label: "Unisex" }]), numberField("duration", "Süre (dakika)"), selectField("priceType", "Fiyat türü", [{ value: "single", label: "Tek fiyat" }, { value: "range", label: "Fiyat aralığı" }]), numberField("price", "Tek fiyat"), numberField("minPrice", "En düşük fiyat"), numberField("maxPrice", "En yüksek fiyat"), multiSelectField("staffIds", "Hizmeti veren personeller", staffOptions, true)],
      defaults: { priceType: "single", minPrice: 0, maxPrice: 0, staffIds: [] },
      subtitle: (row) => `${Number(row.duration || 0)} dk · ${money(Number(row.price || 0))}`,
    },
    "setup/service_durations": {
      createLabel: "Yeni hizmet",
      fields: [textField("name", "Hizmet adı", true), numberField("duration", "Süre (dakika)"), multiSelectField("staffIds", "Hizmeti veren personeller", staffOptions, true)],
      defaults: { gender: "", priceType: "single", price: 0, minPrice: 0, maxPrice: 0, staffIds: [] },
      subtitle: (row) => `${Number(row.duration || 0)} dakika`,
    },
    "setup/service_prices": {
      createLabel: "Yeni hizmet",
      fields: [textField("name", "Hizmet adı", true), selectField("priceType", "Fiyat türü", [{ value: "single", label: "Tek fiyat" }, { value: "range", label: "Fiyat aralığı" }]), numberField("price", "Tek fiyat"), numberField("minPrice", "En düşük fiyat"), numberField("maxPrice", "En yüksek fiyat"), multiSelectField("staffIds", "Hizmeti veren personeller", staffOptions, true)],
      defaults: { gender: "", duration: 30, priceType: "single", staffIds: [] },
      subtitle: (row) => money(Number(row.price || row.minPrice || 0)),
    },
    "setup/products": {
      createLabel: "Yeni ürün",
      promotionField: "products",
      fields: [textField("name", "Ürün adı", true), textField("barcode", "Barkod"), numberField("price", "Satış fiyatı")],
      subtitle: (row) => `${row.barcode || "Barkod yok"} · ${money(Number(row.price || 0))}`,
    },
    "setup/service_packages": {
      createLabel: "Yeni paket",
      promotionField: "packages",
      fields: [textField("name", "Paket adı", true), textField("type", "Paket türü"), selectField("serviceId", "Hizmet", serviceOptions, true), numberField("quantity", "Seans adedi"), numberField("price", "Fiyat")],
      subtitle: (row) => `${Number(row.quantity || 0)} seans · ${money(Number(row.price || 0))}`,
    },
    "setup/tag_settings": {
      createLabel: "Yeni etiket",
      promotionField: "tags",
      fields: [textField("name", "Etiket adı", true), textField("color", "Renk kodu", false, "#7c3aed"), numberField("discountRate", "İndirim oranı")],
      defaults: { color: "#7c3aed" },
      subtitle: (row) => `%${Number(row.discountRate || 0)} indirim`,
    },
    "setup/special-working-hours": {
      createLabel: "Yeni dönem",
      promotionField: "specialWorkingHours",
      fields: [textField("title", "Başlık", true), textField("valid_from", "Başlangıç tarihi", true, "YYYY-AA-GG"), textField("valid_until", "Bitiş tarihi", true, "YYYY-AA-GG"), booleanField("open", "Çalışmaya açık"), textField("working_hours", "Çalışma saatleri", false, "09:00 - 18:00"), multiSelectField("staffIds", "Personeller", staffOptions)],
      defaults: { valid_from: today(), valid_until: today(), working_hours: {}, staffIds: [], open: true },
      subtitle: (row) => `${row.valid_from || ""} – ${row.valid_until || ""}`,
    },
  };
  return configs[view] || null;
}

function recordManagerConfig(view: DashboardFeatureId, business: Business): ManagerConfig | null {
  const staffOptions = business.staff.map((item) => ({ value: item.id, label: item.name, subtitle: item.role }));
  const customerNameOptions = business.customers.map((item) => ({ value: item.name, label: item.name, subtitle: [item.countryCode, item.phone].filter(Boolean).join(" ") }));
  const baseDateDefaults = { date: today(), createdAt: createdAt() };
  const configs: Partial<Record<DashboardFeatureId, ManagerConfig>> = {
    "visit/list": {
      createLabel: "Yeni adisyon",
      fields: [textField("customerName", "Müşteri", true), textField("date", "Tarih", true, "YYYY-AA-GG"), textField("hour", "Saat"), textField("minute", "Dakika"), textField("staffId", "Personel kimliği"), textField("serviceId", "Hizmet kimliği"), numberField("duration", "Süre"), numberField("amount", "Tutar"), numberField("discount", "İndirim"), textField("attendance", "Katılım"), textField("status", "Durum"), textField("notes", "Notlar", false, undefined, true)],
      defaults: { ...baseDateDefaults, hour: "09", minute: "00", duration: 30, amount: 0, discount: 0, status: "OPEN", attendance: "Belirtilmemiş", lines: [], payments: [] },
      subtitle: (row) => `${row.date || ""} · ${money(Number(row.amount || 0))}`,
    },
    "product_sale/list": saleConfig("Yeni ürün satışı", "productSales", false),
    "package_sale/list": saleConfig("Yeni paket satışı", "packageSales", true),
    "other/expense/list": {
      createLabel: "Yeni masraf", promotionField: "expenses",
      fields: [textField("date", "Tarih", true, "YYYY-AA-GG"), textField("category", "Kategori"), textField("title", "Açıklama", true), numberField("amount", "Tutar"), textField("paymentMethod", "Ödeme yöntemi"), textField("status", "Durum"), textField("notes", "Notlar", false, undefined, true)],
      defaults: { ...baseDateDefaults, status: "Ödendi", paymentMethod: "Nakit" }, subtitle: (row) => `${row.date || ""} · ${money(Number(row.amount || 0))}`,
    },
    "other/payment/list": {
      createLabel: "Yeni tahsilat", promotionField: "payments",
      fields: [textField("date", "Tarih", true, "YYYY-AA-GG"), selectField("customerName", "Müşteri", customerNameOptions, true), numberField("amount", "Tutar"), textField("method", "Ödeme yöntemi"), textField("source", "Kaynak"), textField("notes", "Notlar", false, undefined, true)],
      defaults: { ...baseDateDefaults, method: "Nakit", source: "Manuel" }, subtitle: (row) => `${row.date || ""} · ${money(Number(row.amount || 0))}`,
    },
    "other/receivable/list": ledgerConfig("Yeni alacak", "receivables", customerNameOptions),
    "other/debt/list": ledgerConfig("Yeni borç", "debts", customerNameOptions),
    "other/commissions": {
      createLabel: "Yeni komisyon", promotionField: "commissions",
      fields: [textField("date", "Tarih", true, "YYYY-AA-GG"), selectField("staffId", "Personel", staffOptions, true), textField("source", "Kaynak"), numberField("amount", "Tutar"), textField("status", "Durum")],
      defaults: { date: today(), source: "Randevu", status: "Bekliyor" }, subtitle: (row) => `${row.date || ""} · ${money(Number(row.amount || 0))}`,
    },
  };
  return configs[view] || null;
}

function saleConfig(createLabel: string, promotionField: string, packageSale: boolean): ManagerConfig {
  return {
    createLabel, promotionField,
    fields: [textField("date", "Tarih", true, "YYYY-AA-GG"), textField("customerName", "Müşteri", true), textField("sellerId", "Satış personeli kimliği"), numberField("total", "Toplam"), numberField("paidAmount", "Ödenen"), textField("notes", "Notlar", false, undefined, true), ...(packageSale ? [booleanField("hasExpiry", "Son kullanma tarihi var"), booleanField("createReceivable", "Alacak oluştur")] : [booleanField("paid", "Tamamı ödendi")])],
    defaults: { date: today(), createdAt: createdAt(), createdBy: "mobile", lines: [], total: 0, paidAmount: 0 },
    subtitle: (row) => `${row.date || ""} · ${money(Number(row.total || 0))}`,
  };
}

function ledgerConfig(createLabel: string, promotionField: string, customerOptions: NonNullable<EntityField["options"]>): ManagerConfig {
  return {
    createLabel, promotionField,
    fields: [textField("date", "Tarih", true, "YYYY-AA-GG"), selectField("personName", "Müşteri", customerOptions, true), numberField("amount", "Toplam tutar"), numberField("paidAmount", "Ödenen"), textField("description", "Açıklama", false, undefined, true), textField("status", "Durum")],
    defaults: { date: today(), createdAt: createdAt(), status: "Açık", paidAmount: 0 },
    subtitle: (row) => `${row.date || ""} · ${money(Number(row.amount || 0))}`,
  };
}

function textField(key: string, label: string, required = false, placeholder?: string, multiline = false): EntityField {
  return { key, label, type: "text", required, multiline, ...(placeholder ? { placeholder } : {}) };
}
function numberField(key: string, label: string): EntityField { return { key, label, type: "number" }; }
function booleanField(key: string, label: string): EntityField { return { key, label, type: "boolean" }; }
function selectField(key: string, label: string, options: NonNullable<EntityField["options"]>, required = false): EntityField { return { key, label, type: "select", options, required }; }
function multiSelectField(key: string, label: string, options: NonNullable<EntityField["options"]>, required = false): EntityField { return { key, label, type: "multiselect", options, required }; }

function recordRows(view: DashboardFeatureId, business: Business) {
  const map: Partial<Record<DashboardFeatureId, string>> = {
    "product_sale/list": "productSales",
    "package_sale/list": "packageSales",
    "other/commissions": "commissions",
    "other/expense/list": "expenses",
    "other/payment/list": "payments",
    "other/receivable/list": "receivables",
    "other/debt/list": "debts",
  };
  const field = map[view];
  return field ? nestedRows(business, field) : [];
}

function nestedRows(business: Business, field: string): Record<string, unknown>[] {
  const value = business.promotions[field];
  return Array.isArray(value) ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function sumRecords(rows: Record<string, unknown>[], key: string) {
  return rows.reduce((total, row) => total + Number(row[key] || 0), 0);
}

function withinPeriod(date: string, from: string, to: string) {
  return Boolean(date) && (!from || date >= from) && (!to || date <= to);
}

function reportBounds(period: string) {
  if (period === "Tümü") return { from: "", to: "" };
  return periodBounds(period as DashboardPeriod);
}

function isMessageInPeriod(date: string, period: string) {
  if (period === "Tümü") return true;
  const bounds = reportBounds(period);
  return withinPeriod(date, bounds.from, bounds.to);
}

function money(value: number) {
  return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(value);
}

function normalizeBookingInterval(value: string) {
  const minutes = Number(value.match(/\d+/)?.[0] || 30);
  return minutes === 15 ? "15 dakikada bir" : minutes === 60 ? "60 dakikada bir" : "30 dakikada bir";
}

function normalizeBookingTimeFormat(value: string) {
  return value.includes("PM") || value.includes("AM") ? "2:30 PM" : "14:30";
}

function checkoutLineNames(checkout: Business["checkouts"][number], business: Business) {
  const lines = checkout.lines || [];
  return lines.map((line) => business.services.find((service) => service.id === String(line.serviceId || ""))?.name).filter(Boolean).join(", ") || business.services.find((service) => service.id === checkout.serviceId)?.name || "Adisyon";
}

function offsetDate(value: string, amount: number) {
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return today();
  parsed.setDate(parsed.getDate() + amount);
  return dateOnly(parsed);
}

const calendarDayLabels = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

function calendarViewFromSettings(value: string | undefined): "day" | "week" | "month" {
  if (String(value || "").toLocaleLowerCase("tr-TR").includes("haft")) return "week";
  if (String(value || "").toLocaleLowerCase("tr-TR").includes("ayl")) return "month";
  return "day";
}

function calendarIntervalFromSettings(value: string | undefined) {
  const parsed = Number(String(value || "").match(/\d+/)?.[0] || 60);
  return [15, 30, 60].includes(parsed) ? parsed : 60;
}

function startOfWeek(value: string) {
  const date = new Date(`${value}T12:00:00`);
  const day = date.getDay() || 7;
  date.setDate(date.getDate() - day + 1);
  return dateOnly(date);
}

function getMonthGridDates(value: string) {
  const selected = new Date(`${value}T12:00:00`);
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1, 12);
  const start = first.getDay() || 7;
  first.setDate(first.getDate() - start + 1);
  return Array.from({ length: 35 }, (_, index) => {
    const date = new Date(first);
    date.setDate(first.getDate() + index);
    return dateOnly(date);
  });
}

function isInCalendarSlot(value: string, hour: number, minute: number, interval: number) {
  const [hourText, minuteText] = value.split(":");
  const total = Number(hourText) * 60 + Number(minuteText || 0);
  const start = hour * 60 + minute;
  return total >= start && total < start + interval;
}

function checkoutStaffIds(item: Business["checkouts"][number]) {
  const lines = item.lines?.length ? item.lines : [{ staffId: item.staffId }];
  return Array.from(new Set(lines.map((line) => String(line.staffId || ""))));
}

function formatCalendarDate(value: string, view: "day" | "week" | "month") {
  const date = new Date(`${value}T12:00:00`);
  if (view === "month") return date.toLocaleDateString("tr-TR", { month: "long", year: "numeric" });
  if (view === "week") return `${new Date(`${startOfWeek(value)}T12:00:00`).toLocaleDateString("tr-TR", { day: "numeric", month: "short" })} – ${date.toLocaleDateString("tr-TR", { day: "numeric", month: "short" })}`;
  return date.toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" });
}

function formatIstanbulDate(value: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function formatIstanbulTime(value: Date) {
  return new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hour12: false }).format(value);
}

const styles = StyleSheet.create({
  itemTitle: { color: colors.text, fontSize: 16, fontWeight: "800", flexShrink: 1 },
  key: { color: colors.textMuted, fontSize: 12, fontWeight: "700", maxWidth: "45%" },
  value: { color: colors.text, fontSize: 13, fontWeight: "600", textAlign: "right", flex: 1 },
  profileImage: { width: 64, height: 64, borderRadius: radii.lg },
  qrImage: { width: "100%", aspectRatio: 1, borderRadius: radii.md, backgroundColor: colors.white },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  financeSummary: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  reportActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  calendarAccount: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radii.sm, padding: spacing.sm },
  calendarAccountText: { flex: 1, minWidth: 220, color: colors.text, fontSize: 12, fontFamily: "monospace" },
  metric: { flexBasis: 140, flexGrow: 1 },
  metricValue: { color: colors.text, fontSize: 21, fontWeight: "900" },
  dateActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  calendarToolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  calendarToolbarDate: { flexGrow: 1, minWidth: 180, minHeight: 48, alignItems: "center", justifyContent: "center", borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted, paddingHorizontal: spacing.sm },
  syncBanner: { backgroundColor: colors.successSoft, borderColor: "#B7E4C2" },
  syncText: { color: colors.success, fontSize: 13, fontWeight: "700" },
  calendarCard: { padding: spacing.md, gap: 0 },
  calendarDate: { color: colors.text, fontSize: 16, fontWeight: "800", paddingBottom: spacing.md, textTransform: "capitalize" },
  timeGrid: { borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  timeGridHeader: { flexDirection: "row", minHeight: 58, backgroundColor: colors.surfaceMuted },
  timeLabelColumn: { width: 52, borderRightWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  dayHeader: { flex: 1, minWidth: 128, justifyContent: "center", alignItems: "center", paddingHorizontal: spacing.sm, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: "#E8F4E3" },
  todayHeader: { backgroundColor: "#F4EFCF" },
  dayHeaderText: { color: colors.text, fontSize: 12, fontWeight: "800", textTransform: "capitalize", textAlign: "center" },
  dayHeaderSub: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  timeGridRow: { flexDirection: "row", minHeight: 64 },
  timeLabel: { width: 52, paddingHorizontal: 5, paddingTop: spacing.sm, color: colors.textMuted, fontSize: 10, textAlign: "right", borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  timeCell: { flex: 1, minWidth: 128, minHeight: 64, padding: spacing.xs, gap: spacing.xs, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: "#FFFDE9" },
  lightEvent: { backgroundColor: "#F8FAFC" },
  monthGrid: { flexDirection: "row", flexWrap: "wrap", borderTopWidth: StyleSheet.hairlineWidth, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  monthHeader: { width: `${100 / 7}%`, minHeight: 34, paddingVertical: spacing.sm, textAlign: "center", color: colors.textMuted, fontSize: 11, fontWeight: "800", backgroundColor: colors.surfaceMuted, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  monthCell: { width: `${100 / 7}%`, minHeight: 118, padding: spacing.xs, gap: 3, backgroundColor: colors.surface, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  outsideMonth: { backgroundColor: "#F8FAFC" },
  todayCell: { backgroundColor: "#FFF8D8" },
  monthNumber: { color: colors.text, fontSize: 11, fontWeight: "800", textAlign: "right" },
  monthEvent: { borderRadius: 4, paddingHorizontal: 4, paddingVertical: 3, color: colors.white, fontSize: 10, fontWeight: "700" },
  monthAppointment: { backgroundColor: "#5F86B6" },
  monthCheckout: { backgroundColor: "#24A647" },
  moreEvents: { color: colors.textMuted, fontSize: 10, fontWeight: "700" },
  settingsOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.45)" },
  settingsPanel: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: spacing.xxl },
  closeText: { color: colors.primary, fontSize: 13, fontWeight: "800" },
  calendarRow: { minHeight: 64, flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  calendarHour: { width: 52, paddingTop: spacing.sm, color: colors.textMuted, fontSize: 11, fontWeight: "700" },
  calendarCell: { flex: 1, minHeight: 64, paddingVertical: spacing.xs, gap: spacing.xs },
  emptySlot: { flex: 1, minHeight: 48, backgroundColor: "#FFFDF0" },
  calendarEvent: { borderRadius: radii.sm, borderLeftWidth: 4, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, backgroundColor: colors.surface },
  appointmentEvent: { borderLeftColor: "#5F86B6" },
  checkoutEvent: { borderLeftColor: "#24A647" },
  calendarEventTitle: { color: colors.text, fontSize: 12, fontWeight: "800" },
  calendarEventBody: { color: colors.textMuted, fontSize: 11 },
  statusFilters: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  statusFilter: { borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  statusFilterActive: { backgroundColor: colors.surfaceMuted, borderColor: colors.text },
  statusFilterText: { color: colors.textMuted, fontSize: 12, fontWeight: "700" },
  statusFilterTextActive: { color: colors.text },
  messageBubble: { maxWidth: "86%", padding: spacing.md, borderRadius: radii.lg, gap: spacing.xs },
  customerMessage: { alignSelf: "flex-end", backgroundColor: colors.primary },
  assistantMessage: { alignSelf: "flex-start", backgroundColor: colors.text },
  messageRole: { color: colors.white, fontSize: 10, fontWeight: "900", opacity: 0.72 },
  messageText: { color: colors.white, fontSize: 14, lineHeight: 20 },
  faqCard: { backgroundColor: colors.surfaceMuted, padding: spacing.md },
});
