import { describe, expect, it } from "vitest";
import {
  formatInTimeZone,
  fromDateTimeLocalInTimeZone,
  toDateTimeLocalInTimeZone,
} from "./timezone";

describe("event time zone conversion", () => {
  it("converts India wall time to UTC without applying the browser offset", () => {
    expect(fromDateTimeLocalInTimeZone("2026-12-06T10:00", "Asia/Kolkata"))
      .toBe("2026-12-06T04:30:00.000Z");
  });

  it("treats legacy SQLite timestamps without an offset as UTC", () => {
    expect(toDateTimeLocalInTimeZone("2026-12-06T04:30:00", "Asia/Kolkata"))
      .toBe("2026-12-06T10:00");
    expect(formatInTimeZone("2026-12-06T04:30:00", "Asia/Kolkata", {
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    })).toContain("10:00");
  });

  it("supports non-hour offsets such as Nepal's UTC+05:45", () => {
    expect(fromDateTimeLocalInTimeZone("2026-12-06T10:00", "Asia/Kathmandu"))
      .toBe("2026-12-06T04:15:00.000Z");
  });

  it("round-trips an absolute timestamp through the selected zone", () => {
    const instant = "2026-12-06T04:30:00.000Z";
    const input = toDateTimeLocalInTimeZone(instant, "Asia/Kolkata");
    expect(input).toBe("2026-12-06T10:00");
    expect(fromDateTimeLocalInTimeZone(input, "Asia/Kolkata")).toBe(instant);
  });

  it("formats the same instant consistently in the selected zone", () => {
    const formatted = formatInTimeZone(
      "2026-12-06T04:30:00.000Z",
      "Asia/Kolkata",
      { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
    );
    expect(formatted).toContain("10:00");
  });

  it("rejects wall-clock times skipped by daylight-saving changes", () => {
    expect(() => fromDateTimeLocalInTimeZone("2026-03-08T02:30", "America/New_York"))
      .toThrow(/does not exist/);
  });
});
