import { describe, expect, it } from "vitest";
import { JOIN_CODE_LENGTH } from "./household-invites";
import { formatJoinCode, joinCodeFrom, readJoinCode } from "./join-codes";
import { err, ok } from "./result";

describe("readJoinCode", () => {
  it("reads a code however it was typed", () => {
    for (const typed of ["7K4QM-01XHR", "7k4qm01xhr", " 7K4QM 01XHR ", "7K4QM–01XHR", "7k4qm-oixhr", "7K4QM-OLXHR"]) {
      expect(readJoinCode(typed)).toEqual(ok("7K4QM01XHR"));
    }
  });

  it("refuses text that can't be a code", () => {
    for (const typed of ["", "7K4QM-01XH", "7K4QM-01XHR2", "7K4QM-01XHU", "7K4QM-01XH!"]) {
      expect(readJoinCode(typed)).toEqual(err("join-code-not-valid"));
    }
  });
});

describe("joinCodeFrom", () => {
  it("makes each of the 32 letters and digits equally likely from a random byte", () => {
    const everyByte = Array.from({ length: 256 }, (_, byte) => byte);
    const counts = new Map<string, number>();
    for (const byte of everyByte) {
      const [character = ""] = joinCodeFrom(new Uint8Array(JOIN_CODE_LENGTH).fill(byte));
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }

    expect([...counts.keys()].sort().join("")).toBe("0123456789ABCDEFGHJKMNPQRSTVWXYZ");
    expect(new Set(counts.values())).toEqual(new Set([8]));
  });

  it("makes a code that reads back as itself once shown in two groups", () => {
    const joinCode = joinCodeFrom(Uint8Array.from([7, 19, 4, 23, 20, 0, 1, 29, 17, 24]));

    expect(formatJoinCode(joinCode)).toBe("7K4QM-01XHR");
    expect(readJoinCode(formatJoinCode(joinCode))).toEqual(ok(joinCode));
  });
});
