import type { Conversation } from "@/domain/models";

export type ConversationMessage = {
  role: string;
  text: string;
  status?: string;
  sender?: string;
  sentAt?: string;
};

export function getConversationMessages(conversation: Conversation): ConversationMessage[] {
  let raw: unknown = conversation.messages;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw
    .map((value): ConversationMessage => {
      if (typeof value === "string") return { role: "assistant", text: value };
      if (!value || typeof value !== "object") return { role: "assistant", text: "" };
      const message = value as Record<string, unknown>;
      const parts = Array.isArray(message.parts)
        ? message.parts.map((part) => part && typeof part === "object" ? String((part as Record<string, unknown>).text || "") : String(part || "")).join("\n")
        : "";
      return {
        role: String(message.role || message.sender || "assistant"),
        text: String(message.text || message.body || message.content || parts || ""),
        ...(message.status ? { status: String(message.status) } : {}),
        ...(message.sender ? { sender: String(message.sender) } : {}),
        ...(message.sentAt ? { sentAt: String(message.sentAt) } : {}),
      };
    })
    .filter((message) => message.text.trim());
}
