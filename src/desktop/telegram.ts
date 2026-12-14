import { ui } from "../lib/ui-text.js";
import { isTelegramChatId, readTelegramInput, readTelegramToken } from "@/lib/telegram-input";
export { readTelegramInput } from "@/lib/telegram-input";
export class DeliveryError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs: number | null = null,
    readonly uncertain = false,
    readonly code: number | null = null,
  ) {
    super(message);
  }
}
export type TelegramCredentials = { token: string; chatId: string; label: string };
export type TelegramIncomingMessage = {
  updateId: number;
  chatId: string;
  chatType: string;
  text: string;
  date: number;
};
export type TelegramPollResult = {
  messages: TelegramIncomingMessage[];
  nextOffset: number | null;
};

export function createTelegram(fetchImpl: (url: string, init: RequestInit) => Promise<Response> = fetch) {
  async function call(credentials: { token: string }, method: string, body: object, signal?: AbortSignal, timeoutMs = 10_000) {
    let response;
    try {
      response = await fetchImpl(`https://api.telegram.org/bot${credentials.token}/${method}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
      });
    } catch {
      // Fetch errors may contain the token-bearing URL. Keep them out of UI, IPC and logs.
      throw new DeliveryError(ui.telegramErrors.unconfirmed, null, true);
    }
    let result;
    try { result = await response.json(); }
    catch { throw new DeliveryError(ui.telegramErrors.unreadableResponse, null, true); }
    if (!response.ok || result?.ok !== true) {
      const code = result?.error_code ?? response.status;
      if (code === 429) {
        const seconds = result?.parameters?.retry_after;
        const milliseconds = typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
          ? Math.ceil(seconds * 1000) : NaN;
        const retryAfter = Number.isSafeInteger(milliseconds) ? Math.max(1000, milliseconds) : null;
        throw new DeliveryError(ui.telegramErrors.rateLimit, retryAfter, false, 429);
      }
      if (code === 401) throw new DeliveryError(ui.telegramErrors.invalidToken, null, false, 401);
      if (code === 403) throw new DeliveryError(ui.telegramErrors.forbidden, null, false, 403);
      if (code === 409) throw new DeliveryError(ui.telegramErrors.conflict, null, false, 409);
      throw new DeliveryError(ui.telegramErrors.rejected, null, false, typeof code === "number" ? code : null);
    }
    return result.result;
  }
  return {
    async chats(token: string, signal?: AbortSignal): Promise<{ id: string; name: string }[]> {
      const credentials = { token: readTelegramToken(token) };
      const updates = await call(credentials, "getUpdates", { timeout: 0, allowed_updates: ["message"] }, signal);
      if (!Array.isArray(updates)) throw new Error(ui.telegramErrors.unreadableChats);
      const chats = new Map<string, string>();
      for (const update of updates) {
        const chat = update?.message?.chat;
        if (chat?.type === "private" && isTelegramChatId(String(chat.id))) {
          chats.set(String(chat.id), typeof chat.first_name === "string" ? chat.first_name.slice(0, 100) : String(chat.id));
        }
      }
      return [...chats].map(([id, name]) => ({ id, name }));
    },
    async verify(input: unknown, signal?: AbortSignal): Promise<TelegramCredentials> {
      const credentials = readTelegramInput(input);
      const controller = new AbortController();
      const checkSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
      const botRequest = call(credentials, "getMe", {}, checkSignal);
      // Observe an early chat failure while keeping bot errors first.
      const chatRequest = call(credentials, "getChat", { chat_id: credentials.chatId }, checkSignal).then(
        chat => ({ chat }),
        error => ({ error }),
      );
      try {
        const bot = await botRequest;
        if (bot?.is_bot !== true) throw new Error(ui.telegramErrors.unverifiedBot);
        const result = await chatRequest;
        if ("error" in result) throw result.error;
        const chat = result.chat;
        if (chat?.type !== "private" || String(chat.id) !== credentials.chatId) throw new Error(ui.telegramErrors.privateChatRequired);
        return { ...credentials, label: typeof bot.username === "string" ? `@${bot.username}` : ui.telegramErrors.botLabel };
      } finally {
        controller.abort();
      }
    },
    async send(credentials: TelegramCredentials, title: string, body: string, signal?: AbortSignal) {
      await call(credentials, "sendMessage", { chat_id: credentials.chatId, text: `${title}\n\n${body}` }, signal);
    },
    async poll(credentials: TelegramCredentials, offset?: number, signal?: AbortSignal): Promise<TelegramPollResult> {
      const timeout = offset === -1 ? 0 : 25;
      const body: Record<string, unknown> = {
        timeout,
        limit: 20,
        allowed_updates: ["message"],
      };
      if (offset === -1 || (typeof offset === "number" && Number.isSafeInteger(offset) && offset > 0)) {
        body.offset = offset;
      }
      const updates = await call(credentials, "getUpdates", body, signal, (timeout + 10) * 1000);
      if (!Array.isArray(updates)) return { messages: [], nextOffset: null };
      const messages: TelegramIncomingMessage[] = [];
      let maxUpdateId: number | null = null;
      for (const update of updates) {
        const updateId = update?.update_id;
        if (typeof updateId === "number" && Number.isSafeInteger(updateId)) {
          maxUpdateId = maxUpdateId === null ? updateId : Math.max(maxUpdateId, updateId);
        } else {
          continue;
        }
        const message = update?.message;
        const chat = message?.chat;
        if (!chat || typeof chat.type !== "string" || typeof message?.text !== "string") continue;
        messages.push({
          updateId,
          chatId: String(chat.id),
          chatType: chat.type,
          text: message.text,
          date: typeof message.date === "number" && Number.isFinite(message.date) ? message.date : 0,
        });
      }
      return {
        messages,
        nextOffset: maxUpdateId !== null ? maxUpdateId + 1 : null,
      };
    },
  };
}
