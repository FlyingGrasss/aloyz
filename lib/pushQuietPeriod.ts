/** How long a customer stays quiet after an alert. Chosen by the business in Instagram settings. */
export const PUSH_QUIET_OPTIONS = [
  { value: "0", label: "Her mesajda" },
  { value: "15", label: "Müşteri başına 15 dakikada bir" },
  { value: "60", label: "Müşteri başına saatte bir" },
  { value: "1440", label: "Müşteri başına günde bir" },
];

export const DEFAULT_PUSH_QUIET_MINUTES = 60;

export function getPushQuietMinutes(botSettings: unknown) {
  const value = (botSettings as { pushQuietMinutes?: unknown } | null)?.pushQuietMinutes;
  return PUSH_QUIET_OPTIONS.some((option) => option.value === String(value))
    ? Number(value)
    : DEFAULT_PUSH_QUIET_MINUTES;
}
