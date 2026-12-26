import { useEffect, useState, type PropsWithChildren } from "react";
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { Check, CreditCard, Pencil, Plus, Share2, Trash2, X } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SelectField, type SelectOption } from "@/components/SelectField";
import { Button, Card, Field, uiStyles } from "@/components/ui";
import type { Business, CheckoutItem, CustomerProfile, PackageCatalogItem, PackageSaleItem, PackageSaleLine, ProductCatalogItem, ProductSaleItem, ProductSaleLine } from "@/domain/models";
import { useBusiness } from "@/providers/BusinessProvider";
import { colors, radii, spacing } from "@/theme/tokens";
import { dateOnly, financePeriods, isInPeriod, type DashboardPeriod } from "@/domain/filters";
import { shareCsv } from "@/services/exportService";

type CheckoutDraftLine = { id: string; staffId: string; serviceId: string; duration: number; amount: number };

export function CheckoutManager({ business, autoOpen = false }: { business: Business; autoOpen?: boolean }) {
  const { save } = useBusiness();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [paymentFor, setPaymentFor] = useState<CheckoutItem | null>(null);
  const [paymentAmount, setPaymentAmount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("Nakit");
  const [period, setPeriod] = useState<DashboardPeriod>("Bu ay");
  const [statusFilter, setStatusFilter] = useState("Tümü");
  const [latestFirst, setLatestFirst] = useState(true);
  const [saving, setSaving] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [date, setDate] = useState(today());
  const [hour, setHour] = useState(String(new Date().getHours()).padStart(2, "0"));
  const [minute, setMinute] = useState("00");
  const [notes, setNotes] = useState("");
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discount, setDiscount] = useState(0);
  const [attendance, setAttendance] = useState<CheckoutItem["attendance"]>("Belirtilmemiş");
  const [checkoutStatus, setCheckoutStatus] = useState("Açık");
  const [lines, setLines] = useState<CheckoutDraftLine[]>([emptyCheckoutLine()]);
  const customerOptions = business.customers.map((item) => ({ value: item.id, label: item.name, subtitle: [item.countryCode, item.phone].filter(Boolean).join(" ") }));
  const staffOptions = business.staff.map((item) => ({ value: item.id, label: item.name, subtitle: item.role }));
  const completed = lines.filter((line) => line.staffId && line.serviceId);
  const total = completed.reduce((sum, line) => sum + line.amount, 0);
  const visibleCheckouts = [...business.checkouts]
    .filter((item) => period === "Tüm zamanlar" || isInPeriod(item.date, period))
    .filter((item) => statusFilter === "Tümü" || item.status === statusFilter)
    .sort((left, right) => {
      const a = `${left.date}T${left.hour}:${left.minute}`;
      const b = `${right.date}T${right.hour}:${right.minute}`;
      return latestFirst ? b.localeCompare(a) : a.localeCompare(b);
    });

  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  function reset() {
    setCustomerId(""); setCustomerName(""); setDate(today());
    setHour(String(new Date().getHours()).padStart(2, "0")); setMinute("00");
    setNotes(""); setDiscountEnabled(false); setDiscount(0); setAttendance("Belirtilmemiş"); setCheckoutStatus("Açık"); setNewCustomerOpen(false); setNewCustomerPhone(""); setNewCustomerEmail(""); setLines([emptyCheckoutLine()]);
  }

  function openCreate() {
    setEditingId(null);
    reset();
    setOpen(true);
  }

  function openEdit(item: CheckoutItem) {
    const sourceLines = item.lines?.length ? item.lines : [{ staffId: item.staffId, serviceId: item.serviceId, duration: item.duration, amount: item.amount }];
    setEditingId(item.id);
    setCustomerId(item.customerId || "");
    setCustomerName(item.customerName);
    setDate(item.date);
    setHour(item.hour);
    setMinute(item.minute);
    setNotes(item.notes || "");
    setDiscountEnabled(Boolean(item.discount));
    setDiscount(item.discount || 0);
    setAttendance(item.attendance || "Belirtilmemiş");
    setCheckoutStatus(item.status || "Açık");
    setLines(sourceLines.map((line) => ({ id: String(line.id || createId()), staffId: String(line.staffId || ""), serviceId: String(line.serviceId || ""), duration: Number(line.duration || 0), amount: Number(line.amount || 0) })));
    setOpen(true);
  }

  function removeCheckout(item: CheckoutItem) {
    Alert.alert("Adisyon silinsin mi?", item.customerName, [
      { text: "Vazgeç", style: "cancel" },
      { text: "Sil", style: "destructive", onPress: () => void save({ checkouts: business.checkouts.filter((entry) => entry.id !== item.id) }).catch((caught) => showSaveError(caught)) },
    ]);
  }

  function updateCheckoutStatus(item: CheckoutItem, status: string) {
    void save({ checkouts: business.checkouts.map((entry) => entry.id === item.id ? { ...entry, status } : entry) }).catch((caught) => showSaveError(caught));
  }

  function selectCustomer(id: string) {
    setCustomerId(id);
    setCustomerName(business.customers.find((item) => item.id === id)?.name || "");
  }

  async function createCheckoutCustomer() {
    if (!customerName.trim()) { Alert.alert("Eksik bilgi", "Müşteri adını girin."); return; }
    const customer: CustomerProfile = { id: createId(), name: customerName.trim(), countryCode: "+90", phone: newCustomerPhone.trim(), email: newCustomerEmail.trim(), birthDate: "", gender: "", notes: "", fileNumber: "", instagramUsername: "", discountEnabled: false, discountRate: 0, tags: [] };
    setCreatingCustomer(true);
    try {
      await save({ customers: [customer, ...business.customers] });
      setCustomerId(customer.id);
      setNewCustomerOpen(false);
      setNewCustomerPhone("");
      setNewCustomerEmail("");
    } catch (caught) { showSaveError(caught); }
    finally { setCreatingCustomer(false); }
  }

  function updateLine(id: string, fields: Partial<CheckoutDraftLine>) {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      if (fields.staffId !== undefined) return { ...line, staffId: fields.staffId, serviceId: "", duration: 0, amount: 0 };
      if (fields.serviceId !== undefined) {
        const service = business.services.find((item) => item.id === fields.serviceId);
        const price = service?.priceType === "range" ? service.minPrice : service?.price;
        return { ...line, serviceId: fields.serviceId, duration: service?.duration || 0, amount: price || 0 };
      }
      return { ...line, ...fields };
    }));
  }

  async function submit() {
    if (!customerName.trim() || !completed.length) {
      Alert.alert("Eksik bilgi", "Müşteri seçin ve en az bir personel/hizmet satırı ekleyin.");
      return;
    }
    const first = completed[0]!;
    const item: CheckoutItem = {
      id: editingId || createId(),
      ...(customerId ? { customerId } : {}),
      customerName: customerName.trim(), date, hour, minute, notes,
      staffId: first.staffId, serviceId: first.serviceId,
      lines: completed.map((line) => ({ ...line })),
      duration: completed.reduce((sum, line) => sum + line.duration, 0),
      amount: total,
      discount: discountEnabled ? Math.min(total, discount) : 0,
      attendance: attendance || "Belirtilmemiş",
      payments: editingId ? business.checkouts.find((entry) => entry.id === editingId)?.payments || [] : [],
      status: checkoutStatus,
      createdAt: editingId ? business.checkouts.find((entry) => entry.id === editingId)?.createdAt || new Date().toISOString() : new Date().toISOString(),
    };
    setSaving(true);
    try {
      const next = editingId ? business.checkouts.map((entry) => entry.id === editingId ? item : entry) : [item, ...business.checkouts];
      await save({ checkouts: next });
      setOpen(false); reset();
    } catch (caught) { showSaveError(caught); }
    finally { setSaving(false); }
  }

  return (
    <>
      <View style={styles.toolbar}><Button icon={Plus} onPress={openCreate}>Yeni adisyon</Button><Button variant="secondary" icon={Share2} onPress={() => void exportCheckouts(visibleCheckouts, business)}>CSV paylaş</Button></View>
      <Card><View style={styles.filterRow}><SelectField label="Tarih aralığı" value={period} options={financePeriods.map((value) => ({ value, label: value }))} onChange={(value) => setPeriod(value as DashboardPeriod)} /><SelectField label="Durum" value={statusFilter} options={[{ value: "Tümü", label: "Tümü" }, ...Array.from(new Set(business.checkouts.map((item) => item.status))).map((value) => ({ value, label: value }))]} onChange={setStatusFilter} /><SelectField label="Sıralama" value={latestFirst ? "latest" : "oldest"} options={[{ value: "latest", label: "En yeni önce" }, { value: "oldest", label: "En eski önce" }]} onChange={(value) => setLatestFirst(value === "latest")} /></View></Card>
      {visibleCheckouts.length ? <Card style={styles.tableCard}>
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}>
          <View style={styles.table}>
            <View style={styles.tableHeaderRow}><Text style={[styles.tableHeader, styles.customerColumn]}>Müşteri</Text><Text style={styles.tableHeader}>Tarih</Text><Text style={styles.tableHeader}>Hizmetler</Text><Text style={styles.tableHeader}>Personel</Text><Text style={styles.tableHeader}>Toplam</Text></View>
            {visibleCheckouts.map((item) => <Pressable key={item.id} onPress={() => openEdit(item)} style={styles.tableRow}><Text style={[styles.tableCell, styles.customerColumn]} numberOfLines={1}>{item.customerName}</Text><Text style={styles.tableCell}>{item.date} {item.hour}:{item.minute}</Text><Text style={styles.tableCell} numberOfLines={1}>{checkoutLineNames(item, business)}</Text><Text style={styles.tableCell} numberOfLines={1}>{business.staff.find((staff) => staff.id === item.staffId)?.name || "-"}</Text><Text style={styles.tableAmount}>{money(item.amount - item.discount)}</Text><View style={styles.rowActions}><Pressable accessibilityRole="button" accessibilityLabel="Ödeme al" onPress={() => { setPaymentFor(item); setPaymentAmount(Math.max(0, item.amount - item.discount - paidFor(item))); }}><CreditCard color={colors.primary} size={16} /></Pressable>{item.status !== "Kapalı" ? <Pressable accessibilityRole="button" accessibilityLabel="Tahsilatsız kapat" onPress={() => updateCheckoutStatus(item, "Kapalı")}><Check color={colors.success} size={16} /></Pressable> : null}{item.status !== "İptal" ? <Pressable accessibilityRole="button" accessibilityLabel="Adisyonu iptal et" onPress={() => updateCheckoutStatus(item, "İptal")}><X color={colors.danger} size={16} /></Pressable> : null}<Pressable accessibilityRole="button" accessibilityLabel="Adisyonu sil" onPress={() => removeCheckout(item)}><Trash2 color={colors.danger} size={16} /></Pressable></View></Pressable>)}
          </View>
        </ScrollView>
      </Card> : null}
      {!visibleCheckouts.length ? <Card><Text style={uiStyles.body}>Bu filtrelerde adisyon bulunmuyor.</Text></Card> : null}
      <EditorModal visible={open} title={editingId ? "Adisyonu düzenle" : "Yeni adisyon"} onClose={() => setOpen(false)}>
        <SelectField label="Kayıtlı müşteri" value={customerId} options={customerOptions} onChange={selectCustomer} placeholder="Müşteri seçin" />
        <Button variant="secondary" onPress={() => setNewCustomerOpen((value) => !value)}>Yeni müşteri oluştur</Button>
        {newCustomerOpen ? <Card><Field label="Müşteri adı" value={customerName} onChangeText={setCustomerName} /><Field label="Telefon" value={newCustomerPhone} onChangeText={setNewCustomerPhone} keyboardType="phone-pad" /><Field label="E-posta" value={newCustomerEmail} onChangeText={setNewCustomerEmail} keyboardType="email-address" autoCapitalize="none" /><Button loading={creatingCustomer} onPress={() => void createCheckoutCustomer()}>Müşteriyi kaydet</Button></Card> : null}
        <Field label="Müşteri adı" value={customerName} onChangeText={(value) => { setCustomerName(value); setCustomerId(""); }} placeholder="Yeni müşteri adı da yazabilirsiniz" />
        <Field label="Tarih" value={date} onChangeText={setDate} placeholder="YYYY-AA-GG" />
        <View style={styles.twoColumns}>
          <View style={styles.grow}><SelectField label="Saat" value={hour} options={hours()} onChange={setHour} /></View>
          <View style={styles.grow}><SelectField label="Dakika" value={minute} options={minutes()} onChange={setMinute} /></View>
        </View>
        <Field label="Notlar" value={notes} onChangeText={setNotes} multiline />
        <SelectField label="Geldi mi" value={attendance || "Belirtilmemiş"} options={[{ value: "Belirtilmemiş", label: "Belirtilmemiş" }, { value: "Geldi", label: "Geldi" }, { value: "Gelmedi", label: "Gelmedi" }]} onChange={(value) => setAttendance(value as CheckoutItem["attendance"])} />
        <SelectField label="Adisyon durumu" value={checkoutStatus} options={[{ value: "Açık", label: "Açık" }, { value: "Kapalı", label: "Kapalı" }, { value: "İptal", label: "İptal" }]} onChange={setCheckoutStatus} />
        <Text style={uiStyles.sectionTitle}>Hizmetler</Text>
        {lines.map((line, index) => {
          const services = business.services.filter((service) => service.staffIds.includes(line.staffId));
          return (
            <Card key={line.id}>
              <View style={uiStyles.between}><Text style={styles.lineTitle}>Hizmet {index + 1}</Text>{lines.length > 1 ? <DeleteButton onPress={() => setLines((current) => current.filter((item) => item.id !== line.id))} /> : null}</View>
              <SelectField label="Personel" value={line.staffId} options={staffOptions} onChange={(value) => updateLine(line.id, { staffId: value })} />
              <SelectField label="Hizmet" value={line.serviceId} options={services.map((item) => ({ value: item.id, label: `${item.name} [${item.gender}]`, subtitle: `${item.duration} dk · ${money(servicePrice(item))}` }))} onChange={(value) => updateLine(line.id, { serviceId: value })} disabled={!line.staffId} />
              {line.serviceId ? <View style={styles.twoColumns}><View style={styles.grow}><Field label="Süre (dk)" value={String(line.duration)} onChangeText={(value) => updateLine(line.id, { duration: numeric(value) })} keyboardType="decimal-pad" /></View><View style={styles.grow}><Field label="Tutar" value={String(line.amount)} onChangeText={(value) => updateLine(line.id, { amount: numeric(value) })} keyboardType="decimal-pad" /></View></View> : null}
            </Card>
          );
        })}
        <Button variant="secondary" icon={Plus} onPress={() => setLines((current) => [...current, emptyCheckoutLine()])}>Bir hizmet daha ekle</Button>
        <Toggle label="İndirim uygula" value={discountEnabled} onChange={setDiscountEnabled} />
        {discountEnabled ? <Field label="İndirim tutarı" value={String(discount)} onChangeText={(value) => setDiscount(numeric(value))} keyboardType="decimal-pad" /> : null}
        {editingId ? <CheckoutPaymentsCard item={business.checkouts.find((entry) => entry.id === editingId)} onAdd={() => {
          const item = business.checkouts.find((entry) => entry.id === editingId);
          if (!item) return;
          setPaymentFor(item);
          setPaymentAmount(Math.max(0, item.amount - item.discount - paidFor(item)));
        }} /> : null}
        <Summary total={total} discount={discountEnabled ? Math.min(total, discount) : 0} />
        <Button loading={saving} onPress={() => void submit()}>Adisyonu oluştur</Button>
      </EditorModal>
      <PaymentModal item={paymentFor} amount={paymentAmount} method={paymentMethod} onAmount={setPaymentAmount} onMethod={setPaymentMethod} onClose={() => setPaymentFor(null)} onSave={async (payment) => { if (!paymentFor) return; const payments = [...(paymentFor.payments || []), { id: createId(), ...payment }]; await save({ checkouts: business.checkouts.map((entry) => entry.id === paymentFor.id ? { ...entry, payments } : entry) }); setPaymentFor(null); }} />
    </>
  );
}

export function SalesManager({ business, kind, autoOpen = false }: { business: Business; kind: "product" | "package"; autoOpen?: boolean }) {
  const { save } = useBusiness();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [date, setDate] = useState(today());
  const [customerId, setCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [sellerId, setSellerId] = useState("");
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [notes, setNotes] = useState("");
  const [paid, setPaid] = useState(false);
  const [hasExpiry, setHasExpiry] = useState(false);
  const [openPaymentWindow, setOpenPaymentWindow] = useState(false);
  const [createReceivable, setCreateReceivable] = useState(false);
  const [productLines, setProductLines] = useState<ProductSaleLine[]>([emptyProductLine()]);
  const [packageLines, setPackageLines] = useState<PackageSaleLine[]>([emptyPackageLine()]);
  const [products, setProducts] = useState<ProductCatalogItem[]>(business.promotions.products || []);
  const [packages, setPackages] = useState<PackageCatalogItem[]>(business.promotions.packages || []);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogName, setCatalogName] = useState("");
  const [catalogBarcode, setCatalogBarcode] = useState("");
  const [catalogType, setCatalogType] = useState("");
  const [catalogServiceId, setCatalogServiceId] = useState("");
  const [catalogQuantity, setCatalogQuantity] = useState(1);
  const [catalogPrice, setCatalogPrice] = useState(0);
  const [period, setPeriod] = useState<DashboardPeriod>("Bu ay");
  const [latestFirst, setLatestFirst] = useState(true);
  const productSales = business.promotions.productSales || [];
  const packageSales = business.promotions.packageSales || [];
  const sales = (kind === "product" ? productSales : packageSales).filter((item) => period === "Tüm zamanlar" || isInPeriod(item.date, period)).sort((left, right) => latestFirst ? right.date.localeCompare(left.date) : left.date.localeCompare(right.date));
  const customerOptions = business.customers.map((item) => ({ value: item.id, label: item.name, subtitle: item.phone }));
  const staffOptions = business.staff.map((item) => ({ value: item.id, label: item.name, subtitle: item.role }));
  const total = kind === "product"
    ? productLines.reduce((sum, line) => sum + line.quantity * line.amount, 0)
    : packageLines.reduce((sum, line) => sum + line.amount, 0);

  useEffect(() => {
    if (autoOpen) setOpen(true);
  }, [autoOpen]);

  function selectCustomer(id: string) { setCustomerId(id); setCustomerName(business.customers.find((item) => item.id === id)?.name || ""); }
  async function createCustomer() {
    if (!customerName.trim()) { Alert.alert("Eksik bilgi", "Müşteri adını girin."); return; }
    const customer: CustomerProfile = { id: createId(), name: customerName.trim(), countryCode: "+90", phone: newCustomerPhone.trim(), email: newCustomerEmail.trim(), birthDate: "", gender: "", notes: "", fileNumber: "", instagramUsername: "", discountEnabled: false, discountRate: 0, tags: [] };
    setCreatingCustomer(true);
    try {
      await save({ customers: [customer, ...business.customers] });
      setCustomerId(customer.id);
      setNewCustomerOpen(false);
      setNewCustomerPhone("");
      setNewCustomerEmail("");
    } catch (caught) { showSaveError(caught); }
    finally { setCreatingCustomer(false); }
  }
  function reset() {
    setDate(today()); setCustomerId(""); setCustomerName(""); setSellerId(""); setNewCustomerOpen(false); setNewCustomerPhone(""); setNewCustomerEmail(""); setNotes(""); setPaid(false);
    setHasExpiry(false); setOpenPaymentWindow(false); setCreateReceivable(false);
    setProductLines([emptyProductLine()]); setPackageLines([emptyPackageLine()]);
  }

  function chooseProduct(lineId: string, productId: string) {
    const product = products.find((item) => item.id === productId);
    setProductLines((current) => current.map((line) => line.id === lineId ? { ...line, productId, name: product?.name || "", amount: product?.price || 0 } : line));
  }
  function choosePackage(lineId: string, packageId: string) {
    const item = packages.find((entry) => entry.id === packageId);
    setPackageLines((current) => current.map((line) => line.id === lineId ? { ...line, packageId, name: item?.name || "", packageType: item?.type || "", serviceId: item?.serviceId || "", quantity: item?.quantity || 1, amount: item?.price || 0 } : line));
  }

  async function submit() {
    const validProducts = productLines.filter((line) => line.productId);
    const validPackages = packageLines.filter((line) => line.packageId);
    if (!customerName.trim() || (kind === "product" ? !validProducts.length : !validPackages.length)) {
      Alert.alert("Eksik bilgi", `Müşteri ve en az bir ${kind === "product" ? "ürün" : "paket"} seçin.`); return;
    }
    setSaving(true);
    try {
      if (kind === "product") {
        const item: ProductSaleItem = { id: createId(), ...(customerId ? { customerId } : {}), date, customerName, sellerId, notes, lines: validProducts, paid, total, paidAmount: paid ? total : 0, createdBy: "Aloyz", createdAt: new Date().toISOString() };
        await save({ promotions: { ...business.promotions, products, productSales: [item, ...productSales] } });
      } else {
        const item: PackageSaleItem = { id: createId(), ...(customerId ? { customerId } : {}), date, customerName, sellerId, notes, lines: validPackages, hasExpiry, openPaymentWindow, createReceivable, total, paidAmount: createReceivable ? 0 : total, createdBy: "Aloyz", createdAt: new Date().toISOString() };
        await save({ promotions: { ...business.promotions, packages, packageSales: [item, ...packageSales] } });
      }
      setOpen(false); reset();
    } catch (caught) { showSaveError(caught); }
    finally { setSaving(false); }
  }

  function addCatalogItem() {
    if (!catalogName.trim()) { Alert.alert("Eksik bilgi", `${kind === "product" ? "Ürün" : "Paket"} adını girin.`); return; }
    if (kind === "product") {
      const item: ProductCatalogItem = { id: createId(), name: catalogName.trim(), barcode: catalogBarcode.trim(), price: catalogPrice };
      setProducts((current) => [item, ...current]);
      setProductLines((current) => current.map((line, index) => index === current.length - 1 && !line.productId ? { ...line, productId: item.id, name: item.name, amount: item.price } : line));
    } else {
      if (!catalogServiceId) { Alert.alert("Eksik bilgi", "Paketin bağlı olduğu hizmeti seçin."); return; }
      const item: PackageCatalogItem = { id: createId(), name: catalogName.trim(), type: catalogType.trim(), serviceId: catalogServiceId, quantity: catalogQuantity, price: catalogPrice };
      setPackages((current) => [item, ...current]);
      setPackageLines((current) => current.map((line, index) => index === current.length - 1 && !line.packageId ? { ...line, packageId: item.id, name: item.name, packageType: item.type, serviceId: item.serviceId, quantity: item.quantity, amount: item.price } : line));
    }
    setCatalogName(""); setCatalogBarcode(""); setCatalogType(""); setCatalogServiceId(""); setCatalogQuantity(1); setCatalogPrice(0); setCatalogOpen(false);
  }

  return (
    <>
      <View style={styles.toolbar}><Button icon={Plus} onPress={() => setOpen(true)}>{kind === "product" ? "Yeni ürün satışı" : "Yeni paket satışı"}</Button><Button variant="secondary" icon={Share2} onPress={() => void exportSales(sales, kind)}>CSV paylaş</Button></View>
      <Card><View style={styles.filterRow}><SelectField label="Tarih aralığı" value={period} options={financePeriods.map((value) => ({ value, label: value }))} onChange={(value) => setPeriod(value as DashboardPeriod)} /><SelectField label="Sıralama" value={latestFirst ? "latest" : "oldest"} options={[{ value: "latest", label: "En yeni önce" }, { value: "oldest", label: "En eski önce" }]} onChange={(value) => setLatestFirst(value === "latest")} /></View></Card>
      {sales.length ? <Card style={styles.tableCard}>
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.tableScroll}>
          <View style={styles.table}>
            <View style={styles.tableHeaderRow}><Text style={[styles.tableHeader, styles.customerColumn]}>Müşteri</Text><Text style={styles.tableHeader}>Tarih</Text><Text style={styles.tableHeader}>{kind === "product" ? "Ürünler" : "Paketler"}</Text><Text style={styles.tableHeader}>Satıcı</Text><Text style={styles.tableHeader}>Toplam</Text><Text style={styles.tableHeader}>Kalan</Text></View>
            {sales.map((sale) => <View key={sale.id} style={styles.tableRow}><Text style={[styles.tableCell, styles.customerColumn]} numberOfLines={1}>{sale.customerName || "İsimsiz müşteri"}</Text><Text style={styles.tableCell}>{sale.date}</Text><Text style={styles.tableCell} numberOfLines={1}>{sale.lines.map((line) => line.name).join(", ") || "-"}</Text><Text style={styles.tableCell} numberOfLines={1}>{business.staff.find((staff) => staff.id === sale.sellerId)?.name || "-"}</Text><Text style={styles.tableAmount}>{money(sale.total)}</Text><Text style={styles.tableCell}>{money(sale.total - sale.paidAmount)}</Text></View>)}
          </View>
        </ScrollView>
      </Card> : null}
      {!sales.length ? <Card><Text style={uiStyles.body}>Bu filtrelerde satış bulunmuyor.</Text></Card> : null}
      {sales.length ? <Card><View style={uiStyles.between}><Text style={uiStyles.body}>{sales.length} kayıt</Text><Text style={styles.summary}>{money(sales.reduce((sum, item) => sum + Number(item.total || 0), 0))}</Text></View></Card> : null}
      <EditorModal visible={open} title={kind === "product" ? "Yeni ürün satışı" : "Yeni paket satışı"} onClose={() => setOpen(false)}>
        <Field label="Satış tarihi" value={date} onChangeText={setDate} placeholder="YYYY-AA-GG" />
        <SelectField label="Kayıtlı müşteri" value={customerId} options={customerOptions} onChange={selectCustomer} placeholder="Müşteri seçin" />
        <Button variant="secondary" onPress={() => setNewCustomerOpen((value) => !value)}>Yeni müşteri oluştur</Button>
        {newCustomerOpen ? <Card><Field label="Müşteri adı" value={customerName} onChangeText={setCustomerName} /><Field label="Telefon" value={newCustomerPhone} onChangeText={setNewCustomerPhone} keyboardType="phone-pad" /><Field label="E-posta" value={newCustomerEmail} onChangeText={setNewCustomerEmail} keyboardType="email-address" autoCapitalize="none" /><Button loading={creatingCustomer} onPress={() => void createCustomer()}>Müşteriyi kaydet</Button></Card> : null}
        <Field label="Müşteri adı" value={customerName} onChangeText={(value) => { setCustomerName(value); setCustomerId(""); }} placeholder="Yeni müşteri adı da yazabilirsiniz" />
        <Text style={uiStyles.sectionTitle}>{kind === "product" ? "Ürünler" : "Paketler"}</Text>
        <Button variant="secondary" icon={Plus} onPress={() => setCatalogOpen((value) => !value)}>Yeni {kind === "product" ? "ürün" : "paket"} tanımla</Button>
        {catalogOpen ? (
          <Card>
            <Text style={styles.lineTitle}>Hızlı katalog kaydı</Text>
            <Field label={kind === "product" ? "Ürün adı" : "Paket adı"} value={catalogName} onChangeText={setCatalogName} />
            {kind === "product" ? <Field label="Barkod" value={catalogBarcode} onChangeText={setCatalogBarcode} /> : <><Field label="Paket türü" value={catalogType} onChangeText={setCatalogType} /><SelectField label="Hizmet" value={catalogServiceId} options={business.services.map((item) => ({ value: item.id, label: item.name, subtitle: `${item.duration} dk` }))} onChange={setCatalogServiceId} /><Field label="Seans adedi" value={String(catalogQuantity)} onChangeText={(value) => setCatalogQuantity(numeric(value))} keyboardType="number-pad" /></>}
            <Field label="Fiyat" value={String(catalogPrice)} onChangeText={(value) => setCatalogPrice(numeric(value))} keyboardType="decimal-pad" />
            <Button onPress={addCatalogItem}>Kataloğa ekle ve seç</Button>
          </Card>
        ) : null}
        {kind === "product" ? productLines.map((line, index) => (
          <Card key={line.id}>
            <View style={uiStyles.between}><Text style={styles.lineTitle}>Ürün {index + 1}</Text>{productLines.length > 1 ? <DeleteButton onPress={() => setProductLines((current) => current.filter((item) => item.id !== line.id))} /> : null}</View>
            <SelectField label="Ürün" value={line.productId} options={products.map((item) => ({ value: item.id, label: item.name, subtitle: `${item.barcode || "Barkod yok"} · ${money(item.price)}` }))} onChange={(value) => chooseProduct(line.id, value)} />
            <View style={styles.twoColumns}><View style={styles.grow}><Field label="Adet" value={String(line.quantity)} onChangeText={(value) => setProductLines((current) => current.map((item) => item.id === line.id ? { ...item, quantity: numeric(value) } : item))} keyboardType="number-pad" /></View><View style={styles.grow}><Field label="Birim fiyat" value={String(line.amount)} onChangeText={(value) => setProductLines((current) => current.map((item) => item.id === line.id ? { ...item, amount: numeric(value) } : item))} keyboardType="decimal-pad" /></View></View>
          </Card>
        )) : packageLines.map((line, index) => (
          <Card key={line.id}>
            <View style={uiStyles.between}><Text style={styles.lineTitle}>Paket {index + 1}</Text>{packageLines.length > 1 ? <DeleteButton onPress={() => setPackageLines((current) => current.filter((item) => item.id !== line.id))} /> : null}</View>
            <SelectField label="Paket" value={line.packageId} options={packages.map((item) => ({ value: item.id, label: item.name, subtitle: `${item.quantity} seans · ${money(item.price)}` }))} onChange={(value) => choosePackage(line.id, value)} />
            <View style={styles.twoColumns}><View style={styles.grow}><Field label="Miktar" value={String(line.quantity)} onChangeText={(value) => setPackageLines((current) => current.map((item) => item.id === line.id ? { ...item, quantity: numeric(value) } : item))} keyboardType="number-pad" /></View><View style={styles.grow}><Field label="Tutar" value={String(line.amount)} onChangeText={(value) => setPackageLines((current) => current.map((item) => item.id === line.id ? { ...item, amount: numeric(value) } : item))} keyboardType="decimal-pad" /></View></View>
          </Card>
        ))}
        <Button variant="secondary" icon={Plus} onPress={() => kind === "product" ? setProductLines((current) => [...current, emptyProductLine()]) : setPackageLines((current) => [...current, emptyPackageLine()])}>Bir {kind === "product" ? "ürün" : "paket"} daha ekle</Button>
        <SelectField label="Satıcı" value={sellerId} options={staffOptions} onChange={setSellerId} placeholder="Satıcı seçin" />
        <Field label="Notlar" value={notes} onChangeText={setNotes} multiline />
        {kind === "product" ? <Toggle label="Tüm tutar tahsil edildi" value={paid} onChange={setPaid} /> : <><Toggle label="Son geçerlilik tarihi var" value={hasExpiry} onChange={setHasExpiry} /><Toggle label="Kaydettikten sonra ödeme penceresini aç" value={openPaymentWindow} onChange={setOpenPaymentWindow} /><Toggle label="Tüm tutar için alacak kaydı oluştur" value={createReceivable} onChange={setCreateReceivable} /></>}
        <Summary total={total} discount={0} />
        <Button loading={saving} onPress={() => void submit()}>Kaydet</Button>
      </EditorModal>
    </>
  );
}

function PaymentModal({ item, amount, method, onAmount, onMethod, onClose, onSave }: { item: CheckoutItem | null; amount: number; method: string; onAmount: (value: number) => void; onMethod: (value: string) => void; onClose: () => void; onSave: (payment: { amount: number; method: string; date: string }) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const maxAmount = Math.max(0, (item?.amount || 0) - (item?.discount || 0) - paidFor(item || undefined));
  const [date, setDate] = useState(today());
  async function submit() {
    if (!method || amount <= 0 || amount > maxAmount) {
      Alert.alert("Geçersiz tahsilat", amount > maxAmount ? "Kalan tutardan fazla tahsilat yapamazsınız." : "Tutar ve ödeme yöntemini doldurun.");
      return;
    }
    setSaving(true);
    try { await onSave({ amount, method, date }); } finally { setSaving(false); }
  }
  return <Modal visible={Boolean(item)} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={styles.modal} edges={["top", "bottom", "left", "right"]}><View style={styles.header}><Text style={styles.modalTitle}>Ödeme al</Text><Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.close}><X color={colors.text} size={22} /></Pressable></View><ScrollView contentContainerStyle={styles.form}><Card><Text style={styles.lineTitle}>{item?.customerName}</Text><Text style={uiStyles.body}>Kalan: {money(maxAmount)}</Text></Card><Field label="Tarih" value={date} onChangeText={setDate} placeholder="YYYY-AA-GG" /><Field label="Ödeme tutarı" value={String(amount)} onChangeText={(value) => onAmount(numeric(value))} keyboardType="decimal-pad" /><SelectField label="Ödeme yöntemi" value={method} options={[{ value: "", label: "Ödeme yöntemi" }, { value: "Nakit", label: "Nakit" }, { value: "Kredi kartı", label: "Kredi kartı" }, { value: "Havale", label: "Havale" }, { value: "Online ödeme", label: "Online ödeme" }, { value: "Diğer", label: "Diğer" }]} onChange={onMethod} /><Button loading={saving} onPress={() => void submit()}>Ödemeyi kaydet</Button></ScrollView></SafeAreaView></Modal>;
}

function CheckoutPaymentsCard({ item, onAdd }: { item: CheckoutItem | undefined; onAdd: () => void }) {
  const payments = item?.payments || [];
  return <Card><View style={uiStyles.between}><Text style={styles.lineTitle}>Tahsilatlar</Text><Text style={uiStyles.body}>{money(paidFor(item))} ödendi</Text></View>{payments.map((payment, index) => <View key={String(payment.id || index)} style={uiStyles.between}><Text style={uiStyles.body}>{String(payment.date || "-")} · {String(payment.method || "-")}</Text><Text style={styles.tableAmount}>{money(Number(payment.amount || 0))}</Text></View>)}{!payments.length ? <Text style={uiStyles.body}>Henüz tahsilat yok.</Text> : null}<Button variant="secondary" onPress={onAdd}>Yeni tahsilat</Button></Card>;
}

function paidFor(item: CheckoutItem | undefined) {
  return (item?.payments || []).reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
}

async function exportCheckouts(items: CheckoutItem[], business: Business) {
  try { await shareCsv(`aloyz-adisyonlar-${today()}.csv`, [["Müşteri", "Tarih", "Hizmet", "Personel", "Toplam", "Durum"], ...items.map((item) => [item.customerName, `${item.date} ${item.hour}:${item.minute}`, checkoutLineNames(item, business), business.staff.find((staff) => staff.id === item.staffId)?.name || "-", String(item.amount - item.discount), item.status])]); } catch (caught) { Alert.alert("Paylaşılamadı", caught instanceof Error ? caught.message : "CSV oluşturulamadı."); }
}

async function exportSales(items: Array<ProductSaleItem | PackageSaleItem>, kind: "product" | "package") {
  try { await shareCsv(`aloyz-${kind}-satislari-${today()}.csv`, [["Müşteri", "Tarih", kind === "product" ? "Ürünler" : "Paketler", "Toplam", "Ödenen", "Kalan"], ...items.map((item) => [item.customerName, item.date, item.lines.map((line) => line.name).join(", "), String(item.total), String(item.paidAmount), String(item.total - item.paidAmount)])]); } catch (caught) { Alert.alert("Paylaşılamadı", caught instanceof Error ? caught.message : "CSV oluşturulamadı."); }
}

function EditorModal({ visible, title, onClose, children }: PropsWithChildren<{ visible: boolean; title: string; onClose: () => void }>) {
  return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}><SafeAreaView style={styles.modal} edges={["top", "bottom", "left", "right"]}><KeyboardAvoidingView style={styles.grow} behavior={Platform.OS === "ios" ? "padding" : undefined}><View style={styles.header}><Text style={styles.modalTitle}>{title}</Text><Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={onClose} style={styles.close}><X color={colors.text} size={22} /></Pressable></View><ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">{children}</ScrollView></KeyboardAvoidingView></SafeAreaView></Modal>;
}
function DeleteButton({ onPress }: { onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityLabel="Satırı sil" onPress={onPress} style={styles.delete}><Trash2 color={colors.danger} size={17} /></Pressable>; }
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) { return <View style={styles.toggle}><Text style={styles.toggleLabel}>{label}</Text><Switch value={value} onValueChange={onChange} trackColor={{ false: colors.border, true: colors.primary }} /></View>; }
function Summary({ total, discount }: { total: number; discount: number }) { return <Card><View style={uiStyles.between}><Text style={styles.lineTitle}>Toplam</Text><Text style={styles.summary}>{money(total - discount)}</Text></View>{discount ? <Text style={uiStyles.body}>İndirim: {money(discount)}</Text> : null}</Card>; }
function emptyCheckoutLine(): CheckoutDraftLine { return { id: createId(), staffId: "", serviceId: "", duration: 0, amount: 0 }; }
function emptyProductLine(): ProductSaleLine { return { id: createId(), productId: "", name: "", quantity: 1, amount: 0 }; }
function emptyPackageLine(): PackageSaleLine { return { id: createId(), packageId: "", name: "", packageType: "", serviceId: "", quantity: 1, amount: 0 }; }
function createId() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function today() { return dateOnly(); }
function numeric(value: string) { const parsed = Number(value.replace(",", ".")); return Number.isFinite(parsed) ? Math.max(0, parsed) : 0; }
function money(value: number) { return new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" }).format(value); }
function servicePrice(service: Business["services"][number]) { return service.priceType === "range" ? service.minPrice : service.price; }
function hours(): SelectOption[] { return Array.from({ length: 24 }, (_, value) => ({ value: String(value).padStart(2, "0"), label: String(value).padStart(2, "0") })); }
function minutes(): SelectOption[] { return ["00", "15", "30", "45"].map((value) => ({ value, label: value })); }
function checkoutLineNames(item: CheckoutItem, business: Business) { const lines = item.lines || []; return lines.map((line) => business.services.find((service) => service.id === String(line.serviceId || ""))?.name).filter(Boolean).join(", ") || business.services.find((service) => service.id === item.serviceId)?.name || "Hizmet belirtilmedi"; }
function showSaveError(caught: unknown) { Alert.alert("Kaydedilemedi", caught instanceof Error ? caught.message : "Lütfen yeniden deneyin."); }

const styles = StyleSheet.create({
  grow: { flex: 1 },
  toolbar: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  filterRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  rowActions: { width: 132, flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center", justifyContent: "center" },
  tableCard: { padding: 0, gap: 0, overflow: "hidden" },
  tableScroll: { minWidth: "100%" },
  table: { minWidth: 820 },
  tableHeaderRow: { minHeight: 34, flexDirection: "row", alignItems: "center", backgroundColor: colors.surfaceMuted, borderBottomWidth: 1, borderBottomColor: colors.border },
  tableRow: { minHeight: 38, flexDirection: "row", alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border },
  tableHeader: { width: 128, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 10, fontWeight: "800", textTransform: "uppercase" },
  tableCell: { width: 128, paddingHorizontal: spacing.sm, color: colors.textMuted, fontSize: 12 },
  tableAmount: { width: 128, paddingHorizontal: spacing.sm, color: colors.primary, fontSize: 12, fontWeight: "800" },
  customerColumn: { width: 190, paddingHorizontal: spacing.sm, color: colors.text, fontWeight: "700" },
  title: { color: colors.text, fontSize: 16, fontWeight: "800" },
  amount: { color: colors.primary, fontSize: 16, fontWeight: "900" },
  lineTitle: { color: colors.text, fontSize: 14, fontWeight: "800" },
  twoColumns: { flexDirection: "row", gap: spacing.md },
  modal: { flex: 1, backgroundColor: colors.background },
  header: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  modalTitle: { color: colors.text, fontSize: 20, fontWeight: "900" },
  close: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  form: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
  delete: { width: 38, height: 38, alignItems: "center", justifyContent: "center", borderRadius: radii.md, backgroundColor: colors.dangerSoft },
  toggle: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.md, borderRadius: radii.md, backgroundColor: colors.surface },
  toggleLabel: { color: colors.text, fontSize: 14, fontWeight: "700", flex: 1 },
  summary: { color: colors.primary, fontSize: 22, fontWeight: "900" },
});
