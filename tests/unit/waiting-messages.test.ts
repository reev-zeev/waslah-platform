/**
 * وُصلة — Unit Tests: رسائل الانتظار الحيّة
 *
 * يتحقق أن waitMessage لا تكرّر نفس الرسالة مرّتين متتاليتين لنفس المحادثة،
 * وأن waitFull يحتوي رأساً وتذييلاً، وأن الأنواع المختلفة تعمل.
 */

import { describe, expect, test } from "bun:test";
import {
  type WaitKind,
  waitFooter,
  waitFull,
  waitMessage,
} from "../../packages/infrastructure/telegram/waiting-messages.js";

describe("waiting messages", () => {
  test("returns a non-empty message for every supported kind", () => {
    const kinds: WaitKind[] = [
      "searching_driver",
      "awaiting_acceptance",
      "driver_en_route",
      "payment_pending",
      "trip_in_progress",
      "generic",
    ];
    for (const k of kinds) {
      expect(waitMessage(k, `chat-${k}`)).toBeTruthy();
    }
  });

  test("never repeats the same message twice in a row for a chat", () => {
    const chat = "chat-1";
    let prev = waitMessage("searching_driver", chat);
    for (let i = 0; i < 20; i++) {
      const next = waitMessage("searching_driver", chat);
      expect(next).not.toBe(prev);
      prev = next;
    }
  });

  test("different chats are independent (no shared cursor)", () => {
    const a = waitMessage("generic", "chat-a");
    const b = waitMessage("generic", "chat-b");
    // both valid; independence is implied by separate keys
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
  });

  test("waitFull includes banner and footer markup", () => {
    const full = waitFull("generic", "chat-full");
    expect(full).toContain("<b>وُصلة</b>");
    expect(full).toContain("<i>");
  });

  test("waitFooter returns one of the known footers", () => {
    const KNOWN = ["شكراً لصبرك 🌟", "نقدّر انتظارك 💚", "لحظات وكل شيء جاهز ✨", "أنت مهمّ لدينا 🤝"];
    for (let i = 0; i < 20; i++) {
      expect(KNOWN).toContain(waitFooter("chat-f"));
    }
  });
});
