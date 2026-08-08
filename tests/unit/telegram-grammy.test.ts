/**
 * وُصلة — Unit Tests: Telegram grammY layer
 * اختبار أن طبقة grammY تبني لوحات الأزرار بشكل صحيح دون اتصال شبكة
 */

import { describe, expect, test } from "bun:test";
import {
  inlineKeyboard,
  removeKeyboard,
  replyKeyboard,
  type TelegramButton,
} from "../../packages/infrastructure/telegram/index.js";

interface InlineRow {
  text: string;
  callback_data?: string;
  url?: string;
}

function kbRows(kb: object): InlineRow[][] {
  return (kb as any).inline_keyboard ?? [];
}

describe("inlineKeyboard (grammY)", () => {
  test("يبني زراً واحداً بـ callback", () => {
    const kb = inlineKeyboard([[{ text: "قبول", callbackData: "accept:1" }]]);
    const rows = kbRows(kb);
    expect(rows.length).toBe(1);
    expect(rows[0][0].text).toBe("قبول");
    expect(rows[0][0].callback_data).toBe("accept:1");
  });

  test("زر URL يتضمن الرابط", () => {
    const kb = inlineKeyboard([[{ text: "الدفع", url: "https://pay.example.com" }]]);
    const rows = kbRows(kb);
    expect(rows[0][0].url).toBe("https://pay.example.com");
  });

  test("صفوف متعددة تفصل بـ row", () => {
    const kb = inlineKeyboard([
      [{ text: "أ", callbackData: "a" }],
      [{ text: "ب", callbackData: "b" }],
    ]);
    const rows = kbRows(kb);
    expect(rows.length).toBe(2);
    expect(rows[0][0].text).toBe("أ");
    expect(rows[1][0].text).toBe("ب");
  });

  test("يقبل صفاً واحداً مفلطحاً [{}] بدل [[{}]]", () => {
    const kb = inlineKeyboard([{ text: "إتمام", url: "https://pay.example.com" }]);
    const rows = kbRows(kb);
    expect(rows.length).toBe(1);
    expect(rows[0][0].text).toBe("إتمام");
  });
});

describe("replyKeyboard (grammY)", () => {
  test("يبني صفوف أزرار سفلية", () => {
    const kb: any = replyKeyboard([["أ", "ب"], ["ج"]]);
    // grammY Keyboard.resized — توجد خاصية resize_keyboard
    expect(kb.resize_keyboard).toBe(true);
    expect(Array.isArray(kb.keyboard)).toBe(true);
  });

  test("يقبل أزراراً بكائنات { text }", () => {
    const kb: any = replyKeyboard([
      [{ text: "📸 التقاط صورة" }],
      [{ text: "🔙 العودة" }],
    ]);
    expect(Array.isArray(kb.keyboard)).toBe(true);
    expect(kb.keyboard[0][0].text).toBe("📸 التقاط صورة");
  });
});

describe("removeKeyboard", () => {
  test("يعيد علامة إزالة", () => {
    const kb = removeKeyboard();
    expect(kb).toEqual({ remove_keyboard: true });
  });
});

describe("TelegramButton interface", () => {
  test("يقبل كل الأنواع", () => {
    const buttons: TelegramButton[] = [
      { text: "نص", callbackData: "cb" },
      { text: "رابط", url: "https://x.com" },
      { text: "موقع", requestLocation: true },
      { text: "اتصال", requestContact: true },
    ];
    expect(buttons.length).toBe(4);
  });
});
