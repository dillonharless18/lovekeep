import { LEAD_TIMES_IN_DAYS } from "@lovekeep/shared";
import { describe, expect, it } from "vitest";
import { migrations } from "./database";
import { LEAD_TIMES_IN_DAYS_AT_MIGRATION } from "./migrations/202611240450-important-date-lead-time";

describe("the lead-time migration", () => {
  it("allows exactly the lead times Lovekeep offers, so changing them needs a new migration", () => {
    expect(LEAD_TIMES_IN_DAYS_AT_MIGRATION).toEqual(LEAD_TIMES_IN_DAYS);
  });
});

describe("every migration", () => {
  it.each(Object.entries(migrations))("%s can be taken down, so a release can be rolled back", (_name, migration) => {
    expect(migration.down).toBeTypeOf("function");
  });
});
