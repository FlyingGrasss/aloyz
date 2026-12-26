import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { CheckCircle2, LogIn } from "lucide-react-native";
import { Button, Card, LoadingState, MessageState, ScrollScreen } from "@/components/ui";
import { useAuth } from "@/providers/AuthProvider";
import { businessService } from "@/services/businessService";
import { colors, spacing } from "@/theme/tokens";

export default function InviteAcceptScreen() {
  const params = useLocalSearchParams<{ token?: string | string[] }>();
  const token = useMemo(() => {
    const value = Array.isArray(params.token) ? params.token[0] : params.token;
    return value?.trim() || "";
  }, [params.token]);
  const router = useRouter();
  const { status, signIn } = useAuth();
  const [accepting, setAccepting] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || status !== "authenticated" || accepting || accepted) return;

    let active = true;
    setAccepting(true);
    setError(null);
    void businessService.acceptInvite(token)
      .then(() => {
        if (active) setAccepted(true);
      })
      .catch((caught) => {
        if (active) setError(caught instanceof Error ? caught.message : "Davet kabul edilemedi.");
      })
      .finally(() => {
        if (active) setAccepting(false);
      });

    return () => {
      active = false;
    };
  }, [accepting, accepted, status, token]);

  if (accepted) {
    return <Redirect href="/(app)" />;
  }

  if (!token) {
    return (
      <ScrollScreen>
        <MessageState
          title="Geçersiz davet"
          message="Davet bağlantısındaki token bulunamadı. Yeni bir davet bağlantısı isteyin."
          action={<Button variant="secondary" onPress={() => router.replace("/login")}>Giriş ekranına dön</Button>}
        />
      </ScrollScreen>
    );
  }

  if (status === "initializing" || accepting) {
    return <ScrollScreen><LoadingState label={accepting ? "Davet kabul ediliyor..." : "Oturum kontrol ediliyor..."} /></ScrollScreen>;
  }

  if (status !== "authenticated") {
    return (
      <ScrollScreen>
        <Card style={styles.card}>
          <Text style={styles.title}>Aloyz daveti</Text>
          <Text style={styles.copy}>Bu işletmeye katılmak için önce Google hesabınızla giriş yapın.</Text>
          <Button icon={LogIn} onPress={() => void signIn(`/invite/accept?token=${encodeURIComponent(token)}`)}>
            Google ile devam et
          </Button>
          <Button variant="secondary" onPress={() => router.push({ pathname: "/login", params: { inviteToken: token } })}>
            E-posta ve şifre ile giriş yap
          </Button>
        </Card>
      </ScrollScreen>
    );
  }

  if (error) {
    return (
      <ScrollScreen>
        <MessageState
          title="Davet kabul edilemedi"
          message={error}
          action={
            <Button variant="secondary" onPress={() => setError(null)}>
              Tekrar dene
            </Button>
          }
        />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen>
      <MessageState
        title="Davet hazır"
        message="Davetiniz doğrulanıyor."
        action={<Button icon={CheckCircle2} onPress={() => router.replace("/(app)")}>Panele git</Button>}
      />
    </ScrollScreen>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: spacing.xl, gap: spacing.lg },
  title: { color: colors.text, fontSize: 22, fontWeight: "800" },
  copy: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
});
