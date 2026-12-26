"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPushSubscription } from "@/lib/pushClient";
import { PUSH_QUIET_OPTIONS, getPushQuietMinutes } from "@/lib/pushQuietPeriod";
import { Business, NativeSelect, StatusBanner } from "./shared";

type State = "loading" | "unsupported" | "install" | "denied" | "off" | "on";

const INSTALL_STEPS = [
  "Aloyz'u Safari'de açıp Paylaş simgesine dokunun",
  "Ana Ekrana Ekle seçeneğine dokunun",
  "Aloyz'u ana ekrandan açın, giriş yapın ve bu sayfadan bildirimleri açın",
];

function isAppleMobile() {
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function isInstalled() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function decodeKey(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

async function callApi(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || "İşlem tamamlanamadı. Tekrar deneyin.");
  return data;
}

async function detectState(businessId: string): Promise<State> {
  const supported =
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (isAppleMobile() && !isInstalled()) return "install";
  if (!supported) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const subscription = await getPushSubscription();
  if (!subscription || Notification.permission !== "granted") return "off";
  // Another account or business may own this browser's registration; only a tap moves it here.
  const { registered } = await callApi("/api/push/subscription", "PUT", {
    businessId,
    endpoint: subscription.endpoint,
  });
  return registered ? "on" : "off";
}

export function PushNotificationsCard({
  business,
  saving,
  onUpdateAndSave,
}: {
  business: Business;
  saving: boolean;
  onUpdateAndSave: (fields: Partial<Business>) => Promise<boolean>;
}) {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const businessId = business.id;

  useEffect(() => {
    if (!businessId) return;
    let current = true;
    detectState(businessId)
      .catch((): State => "off")
      .then((next) => {
        if (current) setState(next);
      });
    return () => {
      current = false;
    };
  }, [businessId]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage(null);
    try {
      setMessage({ tone: "success", text: await action() });
    } catch (error) {
      setMessage({
        tone: "danger",
        text: error instanceof Error ? error.message : "İşlem tamamlanamadı. Tekrar deneyin.",
      });
    } finally {
      setBusy(false);
    }
  }

  const enable = () =>
    run(async () => {
      // Asked first: iPhone only shows the prompt directly after a tap.
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        throw new Error("Bildirim izni verilmedi.");
      }
      const { publicKey } = await callApi("/api/push/subscription", "GET");
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeKey(publicKey),
        }));
      await callApi("/api/push/subscription", "POST", {
        businessId,
        subscription: subscription.toJSON(),
      });
      setState("on");
      await callApi("/api/push/test", "POST", { endpoint: subscription.endpoint });
      return "Bildirimler açıldı. Test bildirimi gönderildi.";
    });

  const test = () =>
    run(async () => {
      const subscription = await getPushSubscription();
      if (!subscription) {
        setState("off");
        throw new Error("Bu cihazda bildirimler açık değil.");
      }
      await callApi("/api/push/test", "POST", { endpoint: subscription.endpoint });
      return "Test bildirimi gönderildi.";
    });

  const disable = () =>
    run(async () => {
      const subscription = await getPushSubscription();
      if (subscription) {
        await callApi("/api/push/subscription", "DELETE", { endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setState("off");
      return "Bu cihazda bildirimler kapatıldı.";
    });

  return (
    <section
      aria-labelledby="push-title"
      aria-busy={state === "loading" || busy}
      className="rounded border border-slate-200 p-4"
    >
      <h2
        id="push-title"
        className="flex items-center gap-2 text-sm font-semibold text-slate-700"
      >
        <Bell className="size-4" aria-hidden />
        Mesaj bildirimleri
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        Instagram&apos;dan mesaj geldiğinde bu cihaza bildirim gelir.
      </p>

      <div className="mt-4 space-y-3">
        {state === "install" && (
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            {INSTALL_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        {state === "unsupported" && (
          <StatusBanner tone="warning">
            Bu tarayıcı bildirimleri desteklemiyor. Chrome, Edge veya Safari ile deneyin.
          </StatusBanner>
        )}
        {state === "denied" && (
          <StatusBanner tone="warning">
            Bildirimler engellenmiş. Tarayıcı veya telefon ayarlarından Aloyz için izin verip sayfayı yenileyin.
          </StatusBanner>
        )}
        {(state === "off" || state === "loading") && (
          <Button
            type="button"
            disabled={busy || state === "loading" || !businessId}
            onClick={enable}
            className="w-full bg-[#24a647] text-white hover:bg-[#1f913e]"
          >
            {busy ? "Açılıyor..." : "Bildirimleri aç"}
          </Button>
        )}
        {state === "on" && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={test}>
              Test bildirimi gönder
            </Button>
            <Button type="button" variant="outline" disabled={busy} onClick={disable}>
              Bildirimleri kapat
            </Button>
          </div>
        )}

        <label className="block text-sm font-semibold text-slate-700">
          Bildirim sıklığı
          <NativeSelect
            className="mt-1 font-normal"
            value={String(getPushQuietMinutes(business.botSettings))}
            options={PUSH_QUIET_OPTIONS}
            disabled={saving}
            onChange={(value) =>
              void onUpdateAndSave({
                botSettings: { ...(business.botSettings || {}), pushQuietMinutes: Number(value) },
              })
            }
          />
        </label>

        <p
          role="status"
          className={`text-sm ${message?.tone === "danger" ? "text-red-700" : "text-green-700"}`}
        >
          {message?.text}
        </p>
      </div>
    </section>
  );
}
