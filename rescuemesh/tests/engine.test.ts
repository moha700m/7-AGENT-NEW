import { describe, expect, it } from "vitest";
import { classifyReading } from "../server/engine";

describe("محرك القواعد الحتمي — classifyReading", () => {
  it("جودة إشارة منخفضة لا تغيّر الحالة", () => {
    const c = classifyReading(
      { signalQuality: 0.2, motionScore: 0.9, presenceScore: 0.9 },
      0,
    );
    expect(c.kind).toBe("low_quality");
  });

  it("درجات حركة ووجود منخفضة => clear", () => {
    const c = classifyReading(
      { signalQuality: 0.9, motionScore: 0.1, presenceScore: 0.05 },
      2,
    );
    expect(c).toMatchObject({ kind: "state", state: "clear", streak: 0 });
  });

  it("تغيّر متوسط => possible_activity مع زيادة العداد", () => {
    const c = classifyReading(
      { signalQuality: 0.8, motionScore: 0.4, presenceScore: 0.3 },
      0,
    );
    expect(c).toMatchObject({ kind: "state", state: "possible_activity", streak: 1 });
  });

  it("إشارة قوية بجودة مقبولة => needs_check", () => {
    const c = classifyReading(
      { signalQuality: 0.7, motionScore: 0.65, presenceScore: 0.4 },
      0,
    );
    expect(c).toMatchObject({ kind: "state", state: "needs_check", streak: 0 });
  });

  it("إشارة قوية بجودة غير كافية لا تصل إلى needs_check مباشرة", () => {
    const c = classifyReading(
      { signalQuality: 0.4, motionScore: 0.9, presenceScore: 0.9 },
      0,
    );
    expect(c).toMatchObject({ kind: "state", state: "possible_activity" });
  });

  it("ثلاث قراءات possible_activity متتالية تُصعّد إلى needs_check", () => {
    const c = classifyReading(
      { signalQuality: 0.8, motionScore: 0.4, presenceScore: 0.3 },
      2,
    );
    expect(c).toMatchObject({
      kind: "state",
      state: "needs_check",
      escalatedByRepeat: true,
      streak: 0,
    });
  });

  it("الثقة دائمًا بين 0 و1", () => {
    for (const [q, m, p] of [
      [0.31, 0.99, 0.99],
      [1, 1, 1],
      [0.9, 0, 0],
      [0.5, 0.5, 0.5],
    ] as const) {
      const c = classifyReading(
        { signalQuality: q, motionScore: m, presenceScore: p },
        0,
      );
      if (c.kind === "state") {
        expect(c.confidence).toBeGreaterThanOrEqual(0);
        expect(c.confidence).toBeLessThanOrEqual(1);
      }
    }
  });
});
