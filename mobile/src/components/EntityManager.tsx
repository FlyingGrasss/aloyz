import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Pencil, Plus, Trash2, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Field, uiStyles } from "@/components/ui";
import { MultiSelectField, SelectField, type SelectOption } from "@/components/SelectField";
import { colors, radii, spacing } from "@/theme/tokens";

export type EntityField = {
  key: string;
  label: string;
  type?: "text" | "number" | "boolean" | "select" | "multiselect";
  multiline?: boolean;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string | number | boolean | string[];
  options?: SelectOption[];
};

type Entity = Record<string, unknown> & { id?: string };

type EntityManagerProps<T extends Entity> = {
  records: T[];
  fields: EntityField[];
  columns?: Array<{ key: string; label: string; width?: number }>;
  emptyText?: string;
  createLabel: string;
  getTitle: (record: T) => string;
  getSubtitle?: (record: T) => string;
  onRowPress?: (record: T) => void;
  onChange: (records: T[]) => Promise<void>;
  createDefaults?: Partial<T>;
  autoOpen?: boolean;
  /** Optional customer creation support for fields that use a customer name. */
  customerFieldKeys?: string[];
  onCreateCustomer?: (customer: { name: string; phone: string; email: string }) => Promise<string>;
};

export function EntityManager<T extends Entity>({
  records,
  fields,
  columns,
  emptyText = "Henüz kayıt bulunmuyor.",
  createLabel,
  getTitle,
  getSubtitle,
  onRowPress,
  onChange,
  createDefaults,
  autoOpen = false,
  customerFieldKeys = [],
  onCreateCustomer,
}: EntityManagerProps<T>) {
  const [editing, setEditing] = useState<T | null>(null);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [customerField, setCustomerField] = useState<string | null>(null);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const autoOpened = useRef(false);
  const modalVisible = creating || editing !== null;
  const displayColumns: Array<{ key: string; label: string; width?: number }> = columns || fields.slice(0, 4).map((field) => ({ key: field.key, label: field.label }));

  useEffect(() => {
    if (!autoOpen) {
      autoOpened.current = false;
      return;
    }
    if (!autoOpened.current) {
      autoOpened.current = true;
      openCreate();
    }
  }, [autoOpen]);

  const initialDraft = useMemo(() => {
    const values: Record<string, unknown> = {};
    for (const field of fields) values[field.key] = field.defaultValue ?? (field.type === "boolean" ? false : "");
    return { ...createDefaults, ...values };
  }, [createDefaults, fields]);

  function openCreate() {
    setDraft(initialDraft);
    setEditing(null);
    setCreating(true);
    resetCustomerCreate();
  }

  function openEdit(record: T) {
    setDraft({ ...record });
    setEditing(record);
    setCreating(false);
    resetCustomerCreate();
  }

  function close() {
    if (saving || creatingCustomer) return;
    setCreating(false);
    setEditing(null);
    setDraft({});
    resetCustomerCreate();
  }

  function resetCustomerCreate() {
    setCustomerField(null);
    setNewCustomerName("");
    setNewCustomerPhone("");
    setNewCustomerEmail("");
    setCreatingCustomer(false);
  }

  function openCustomerCreate(fieldKey: string) {
    setCustomerField(fieldKey);
    setNewCustomerName(String(draft[fieldKey] || ""));
    setNewCustomerPhone("");
    setNewCustomerEmail("");
  }

  async function createCustomer() {
    if (!onCreateCustomer || !customerField || !newCustomerName.trim()) {
      Alert.alert("Eksik bilgi", "Müşteri adını girin.");
      return;
    }
    setCreatingCustomer(true);
    try {
      const value = await onCreateCustomer({
        name: newCustomerName.trim(),
        phone: newCustomerPhone.trim(),
        email: newCustomerEmail.trim(),
      });
      setDraft((current) => ({ ...current, [customerField]: value || newCustomerName.trim() }));
      setCustomerField(null);
      setNewCustomerName("");
      setNewCustomerPhone("");
      setNewCustomerEmail("");
    } catch (caught) {
      Alert.alert("Müşteri oluşturulamadı", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setCreatingCustomer(false);
    }
  }

  async function submit() {
    const missing = fields.find((field) => field.required && !String(draft[field.key] ?? "").trim());
    if (missing) {
      Alert.alert("Eksik bilgi", `${missing.label} alanını doldurun.`);
      return;
    }

    const normalized = { ...(editing || {}), ...draft } as T;
    for (const field of fields) {
      if (field.type === "number") normalized[field.key as keyof T] = Number(draft[field.key] || 0) as T[keyof T];
      if (field.type === "boolean") normalized[field.key as keyof T] = Boolean(draft[field.key]) as T[keyof T];
    }
    if (!normalized.id) normalized.id = createId();

    const next = editing
      ? records.map((record) => record.id === editing.id ? normalized : record)
      : [normalized, ...records];
    setSaving(true);
    try {
      await onChange(next);
      closeAfterSave();
    } catch (caught) {
      Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
    } finally {
      setSaving(false);
    }
  }

  function closeAfterSave() {
    setCreating(false);
    setEditing(null);
    setDraft({});
    resetCustomerCreate();
  }

  function remove(record: T) {
    Alert.alert("Kayıt silinsin mi?", getTitle(record), [
      { text: "Vazgeç", style: "cancel" },
      {
        text: "Sil",
        style: "destructive",
        onPress: () => void onChange(records.filter((item) => item.id !== record.id)).catch((caught: unknown) => {
          Alert.alert("Silinemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin.");
        }),
      },
    ]);
  }

  return (
    <>
      <Button icon={Plus} onPress={openCreate}>{createLabel}</Button>
      {!records.length ? <Card><Text style={uiStyles.body}>{emptyText}</Text></Card> : null}
      {records.length ? (
        <Card style={styles.tableCard}>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}>
            <View style={styles.table}>
              <View style={styles.tableRowHeader}>
                <Text style={[styles.tableHeader, styles.titleColumn]}>Kayıt</Text>
                {displayColumns.map((column) => <Text key={column.key} style={[styles.tableHeader, column.width ? { width: column.width } : undefined]}>{column.label}</Text>)}
                <Text style={[styles.tableHeader, styles.actionColumn]}>Aksiyon</Text>
              </View>
              {records.map((record, index) => (
                <View key={record.id || String(index)} style={styles.tableRow}>
                  <Pressable accessibilityRole="button" onPress={() => onRowPress ? onRowPress(record) : openEdit(record)} style={styles.titleColumn}>
                    <Text style={styles.title} numberOfLines={1}>{getTitle(record)}</Text>
                    {getSubtitle ? <Text style={styles.subtitle} numberOfLines={1}>{getSubtitle(record)}</Text> : null}
                  </Pressable>
                  {displayColumns.map((column) => <Text key={column.key} style={[styles.tableCell, column.width ? { width: column.width } : undefined]} numberOfLines={1}>{formatCellValue(record[column.key])}</Text>)}
                  <View style={[styles.actions, styles.actionColumn]}>
                    <IconButton label="Düzenle" onPress={() => openEdit(record)}><Pencil color={colors.primary} size={16} /></IconButton>
                    <IconButton label="Sil" onPress={() => remove(record)}><Trash2 color={colors.danger} size={16} /></IconButton>
                  </View>
                </View>
              ))}
            </View>
          </ScrollView>
        </Card>
      ) : null}

      <Modal visible={modalVisible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <SafeAreaView style={styles.modal} edges={["top", "bottom", "left", "right"]}>
          <KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editing ? "Kaydı düzenle" : createLabel}</Text>
              <IconButton label="Kapat" onPress={close}><X color={colors.text} size={22} /></IconButton>
            </View>
            <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
              {fields.map((field) => field.type === "boolean" ? (
                <View key={field.key} style={styles.toggleRow}>
                  <Text style={styles.toggleLabel}>{field.label}</Text>
                  <Switch
                    value={Boolean(draft[field.key])}
                    onValueChange={(value) => setDraft((current) => ({ ...current, [field.key]: value }))}
                    trackColor={{ false: colors.border, true: colors.primary }}
                  />
                </View>
              ) : field.type === "select" ? (
                <View key={field.key} style={styles.fieldGroup}>
                  <SelectField
                    label={field.label}
                    value={String(draft[field.key] ?? "")}
                    options={field.options || []}
                    onChange={(value) => setDraft((current) => ({ ...current, [field.key]: value }))}
                    {...(field.placeholder ? { placeholder: field.placeholder } : {})}
                  />
                  {onCreateCustomer && customerFieldKeys.includes(field.key) ? (
                    <Button variant="secondary" onPress={() => openCustomerCreate(field.key)}>Yeni müşteri oluştur</Button>
                  ) : null}
                  {customerField === field.key ? (
                    <Card style={styles.customerCard}>
                      <Text style={styles.customerTitle}>Yeni müşteri</Text>
                      <Field label="Müşteri adı" value={newCustomerName} onChangeText={setNewCustomerName} />
                      <Field label="Telefon" value={newCustomerPhone} onChangeText={setNewCustomerPhone} keyboardType="phone-pad" />
                      <Field label="E-posta" value={newCustomerEmail} onChangeText={setNewCustomerEmail} keyboardType="email-address" autoCapitalize="none" />
                      <View style={styles.customerActions}>
                        <Button loading={creatingCustomer} onPress={() => void createCustomer()}>Müşteriyi kaydet</Button>
                        <Button variant="secondary" disabled={creatingCustomer} onPress={() => setCustomerField(null)}>Vazgeç</Button>
                      </View>
                    </Card>
                  ) : null}
                </View>
              ) : field.type === "multiselect" ? (
                <MultiSelectField
                  key={field.key}
                  label={field.label}
                  values={Array.isArray(draft[field.key]) ? draft[field.key] as string[] : []}
                  options={field.options || []}
                  onChange={(values) => setDraft((current) => ({ ...current, [field.key]: values }))}
                  {...(field.placeholder ? { placeholder: field.placeholder } : {})}
                />
              ) : (
                <Field
                  key={field.key}
                  label={field.label}
                  value={String(draft[field.key] ?? "")}
                  onChangeText={(value) => setDraft((current) => ({ ...current, [field.key]: value }))}
                  placeholder={field.placeholder}
                  multiline={field.multiline}
                  keyboardType={field.type === "number" ? "decimal-pad" : "default"}
                  autoCapitalize={field.key.toLocaleLowerCase("tr-TR").includes("email") ? "none" : "sentences"}
                />
              ))}
              <Button loading={saving} onPress={() => void submit()}>Kaydet</Button>
              <Button variant="secondary" disabled={saving} onPress={close}>Vazgeç</Button>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

function IconButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>{children}</Pressable>;
}

function createId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatCellValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "boolean") return value ? "Evet" : "Hayır";
  if (Array.isArray(value)) return value.join(", ") || "-";
  if (typeof value === "object") return "-";
  return String(value);
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  tableCard: { padding: 0, gap: 0, overflow: "hidden" },
  tableScroll: { minWidth: "100%" },
  table: { minWidth: 760 },
  tableRowHeader: { minHeight: 34, flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderBottomWidth: 1, borderBottomColor: colors.border },
  tableRow: { minHeight: 38, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border },
  tableHeader: { width: 120, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  tableCell: { width: 120, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 12 },
  titleColumn: { width: 190, paddingHorizontal: spacing.sm },
  actionColumn: { width: 92, paddingHorizontal: spacing.xs },
  title: { color: colors.text, fontSize: 13, fontWeight: "800" },
  subtitle: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.xs },
  iconButton: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: radii.sm, backgroundColor: colors.surfaceMuted },
  pressed: { opacity: 0.65 },
  modal: { flex: 1, backgroundColor: colors.background },
  modalHeader: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth },
  modalTitle: { color: colors.text, fontSize: 20, fontWeight: "900" },
  form: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  fieldGroup: { gap: spacing.sm },
  customerCard: { gap: spacing.md, backgroundColor: colors.surfaceMuted },
  customerTitle: { color: colors.text, fontSize: 15, fontWeight: "800" },
  customerActions: { gap: spacing.sm },
  toggleRow: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.md, borderRadius: radii.md, backgroundColor: colors.surface },
  toggleLabel: { color: colors.text, fontSize: 14, fontWeight: "700", flex: 1 },
});
