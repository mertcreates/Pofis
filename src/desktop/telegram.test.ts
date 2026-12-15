import { expect, test } from "bun:test";
import { createTelegram, DeliveryError } from "./telegram";
import { readTelegramInput } from "@/lib/telegram-input";
const input = { token: "123456:abcdefghijklmnopqrstuvwxyzABCDEF", chatId: "12345678" };

test("kişisel bot, sohbet doğrulama ve metin gönderimi geçerlidir; grup, kullanıcı adı ve URL reddedilir", async () => {
  {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const telegram = createTelegram((async (url, init) => {
      const body = JSON.parse(init!.body as string); calls.push({ url: String(url), body });
      const result = String(url).endsWith("getMe") ? { is_bot: true, username: "fixture_bot" }
        : String(url).endsWith("getChat") ? { type: "private", id: Number(input.chatId) } : { message_id: 1 };
      return Response.json({ ok: true, result });
    }));
    const verified = await telegram.verify(input);
    await telegram.send(verified, "Başlık", "<metin>");
    expect(calls[2].body).toEqual({ chat_id: input.chatId, text: "Başlık\n\n<metin>" });
    expect(verified.label).toBe("@fixture_bot");
  }
  {
    for (const chatId of ["-12345", "@name", "https://example.com", "0"]) expect(() => readTelegramInput({ ...input, chatId })).toThrow();
    expect(() => readTelegramInput({ ...input, token: "https://example.com" })).toThrow();
  }
});

test("ağ hatasında token sızmaz ve sonuç belirsizdir; 429 bekleme sınırları korunur ve 403 yeniden denenmez", async () => {
  {
    const telegram = createTelegram((async () => { throw new Error(`failed https://api.telegram.org/bot${input.token}`); }));
    try { await telegram.send({ ...input, label: "bot" }, "title", "body"); throw new Error("unexpected success"); }
    catch (error) {
      expect(error).toBeInstanceOf(DeliveryError);
      expect((error as DeliveryError).uncertain).toBe(true);
      expect((error as Error).message).not.toContain(input.token);
    }
  }
  {
    for (const code of [429, 403]) {
      const telegram = createTelegram((async () => Response.json({ ok: false, error_code: code, parameters: { retry_after: 17 } }, { status: code })));
      try { await telegram.send({ ...input, label: "bot" }, "title", "body"); throw new Error("unexpected"); }
      catch (error) { expect((error as DeliveryError).retryAfterMs).toBe(code === 429 ? 17_000 : null); }
    }
  }
  {
    const retryCases = [
      { seconds: 17, retryAfterMs: 17_000 },
      { seconds: 0, retryAfterMs: 1_000 },
      { seconds: 1.0001, retryAfterMs: 1_001 },
      { seconds: 1e306, retryAfterMs: null },
      { seconds: 10_000_000_000_000, retryAfterMs: null },
      { seconds: -1, retryAfterMs: null },
      { seconds: "17", retryAfterMs: null },
      { seconds: { valueOf: 2, toString: 2 }, retryAfterMs: null },
      { seconds: null, retryAfterMs: null },
    ];
    const issues: string[] = [];
    for (const { seconds, retryAfterMs } of retryCases) {
      const telegram = createTelegram(async () => Response.json({ ok: false, error_code: 429, parameters: { retry_after: seconds } }, { status: 429 }));
      try {
        await telegram.send({ ...input, label: "bot" }, "title", "body");
        issues.push(`${String(seconds)}: beklenen 429 hatası atılmadı`);
      } catch (error) {
        const actual = (error as DeliveryError).retryAfterMs;
        if (actual !== retryAfterMs) issues.push(`${String(seconds)}: beklenen ${retryAfterMs}, gelen ${actual}`);
      }
    }
    expect(issues).toEqual([]);
  }
});

test("sohbet keşfi tokenı temizler, geçersiz tokenla istek atmaz ve offset olmadan kişisel sohbetleri tekilleştirir", async () => {
  {
    const telegram = createTelegram((async (_url, init) => {
      expect(JSON.parse(init!.body as string)).not.toHaveProperty("offset");
      return Response.json({ ok: true, result: [
        { message: { chat: { id: 12345, type: "private", first_name: "Fixture" } } },
        { message: { chat: { id: 12345, type: "private", first_name: "Fixture" } } },
        { message: { chat: { id: -12345, type: "group" } } },
      ] });
    }));
    expect(await telegram.chats(input.token)).toEqual([{ id: "12345", name: "Fixture" }]);
  }
  {
    let calls = 0;
    const telegram = createTelegram(async url => {
      calls++;
      expect(url).toBe(`https://api.telegram.org/bot${input.token}/getUpdates`);
      return Response.json({ ok: true, result: [] });
    });
    await expect(telegram.chats("invalid")).rejects.toThrow();
    expect(calls).toBe(0);
    expect(await telegram.chats(` ${input.token} `)).toEqual([]);
    expect(calls).toBe(1);
  }
});

test("telegram.poll offset ile güncel metin mesajlarını ayrıştırır, metinsiz güncellemede offset ilerletir ve 409 çakışmasını ayırır", async () => {
  const bodies: Record<string, unknown>[] = [];
  const telegram = createTelegram(async (_url, init) => {
    bodies.push(JSON.parse(init!.body as string));
    return Response.json({
      ok: true,
      result: [
        { update_id: 100, message: { chat: { id: 12345678, type: "private" }, text: "/durum", date: 1700000000 } },
        { update_id: 101, message: { chat: { id: -999, type: "group" }, text: "/hafta", date: 1700000005 } },
        { update_id: 102, message: { chat: { id: 12345678, type: "private" }, photo: [] } },
      ],
    });
  });

  const first = await telegram.poll({ ...input, label: "@bot" }, -1);
  expect(bodies[0].offset).toBe(-1);
  expect(bodies[0].timeout).toBe(0);
  expect(first).toEqual({
    nextOffset: 103,
    messages: [
      { updateId: 100, chatId: "12345678", chatType: "private", text: "/durum", date: 1700000000 },
      { updateId: 101, chatId: "-999", chatType: "group", text: "/hafta", date: 1700000005 },
    ],
  });

  await telegram.poll({ ...input, label: "@bot" }, 103);
  expect(bodies[1].offset).toBe(103);
  expect(bodies[1].timeout).toBe(25);

  const nonTextOnly = createTelegram(async () => Response.json({
    ok: true,
    result: [{ update_id: 205, message: { chat: { id: 12345678, type: "private" }, sticker: {} } }],
  }));
  expect(await nonTextOnly.poll({ ...input, label: "@bot" }, 200)).toEqual({ messages: [], nextOffset: 206 });

  const conflict = createTelegram(async () => Response.json({ ok: false, error_code: 409 }, { status: 409 }));
  await expect(conflict.poll({ ...input, label: "@bot" }, -1)).rejects.toMatchObject({ code: 409 });
});
