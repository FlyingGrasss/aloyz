import { istanbulDate } from "@/domain/format";

export type DashboardPeriod = "Bu ay" | "Bugün" | "Dün" | "Geçen ay" | "Tüm zamanlar";

export const financePeriods: DashboardPeriod[] = ["Bu ay", "Bugün", "Dün", "Tüm zamanlar"];
export const reportPeriods: DashboardPeriod[] = ["Bu ay", "Bugün", "Dün", "Geçen ay"];

export function dateOnly(value: Date = new Date()) {
  return istanbulDate(value);
}

export function periodBounds(period: DashboardPeriod, now = new Date()) {
  const today = dateOnly(now);
  if (period === "Tüm zamanlar") return { from: "", to: "" };
  if (period === "Bugün") return { from: today, to: today };
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (period === "Dün") {
    const value = dateOnly(yesterday);
    return { from: value, to: value };
  }
  if (period === "Geçen ay") {
    const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const last = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: dateOnly(first), to: dateOnly(last) };
  }
  return { from: dateOnly(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
}

export function isInPeriod(value: string | undefined, period: DashboardPeriod, now = new Date()) {
  if (!value) return false;
  const bounds = periodBounds(period, now);
  return (!bounds.from || value >= bounds.from) && (!bounds.to || value <= bounds.to);
}
