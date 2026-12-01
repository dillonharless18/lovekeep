import { HouseholdId, MemberId, TimeZone, type HouseholdView, type MemberView } from "@kin/shared";
import {
  CONTRAST_PAIRS,
  avatarColoursOf,
  buttonColoursOf,
  chipColoursOf,
  contrastRatio,
  contrastShortfalls,
  flatColoursOf,
  initialOf,
  memberColourOf,
  noticeColoursOf,
  noticeIsAlert,
  themeFor,
} from "./core";
import { COLOUR_TOKENS, MEMBER_COLOURS, themes } from "./tokens";

const member = (id: string, name: string, you = false): MemberView => ({
  id: MemberId.parse(id),
  name,
  linked: true,
  you,
});

const alex = member("5a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", "Alex", true);
const sam = member("6b2e3d4c-5f60-4b7c-9d8e-0f1a2b3c4d5e", "Sam");
const jo = member("7c3f4e5d-6071-4c8d-8e9f-1a2b3c4d5e6f", "Jo");

const householdOf = (members: readonly MemberView[]): HouseholdView => ({
  id: HouseholdId.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"),
  language: "en",
  timeZone: TimeZone.parse("Europe/London"),
  members,
});

const HEX_COLOUR = /^#[0-9A-F]{6}$/;

describe("memberColourOf", () => {
  it("gives the first Member coral and the second teal", () => {
    const household = householdOf([alex, sam]);

    expect(memberColourOf(household, alex.id)).toBe("coral");
    expect(memberColourOf(household, sam.id)).toBe("teal");
  });

  it("follows Member order, not who is signed in", () => {
    const household = householdOf([sam, alex]);

    expect(memberColourOf(household, sam.id)).toBe("coral");
    expect(memberColourOf(household, alex.id)).toBe("teal");
  });

  it("starts the colours again for a third Member", () => {
    expect(memberColourOf(householdOf([alex, sam, jo]), jo.id)).toBe("coral");
  });

  it("gives no colour to someone outside the Household", () => {
    expect(memberColourOf(householdOf([alex, sam]), jo.id)).toBeUndefined();
  });
});

describe("initialOf", () => {
  it("takes the first letter of a name, in capitals", () => {
    expect(initialOf("alex")).toBe("A");
  });

  it("skips leading spaces", () => {
    expect(initialOf("  Sam")).toBe("S");
  });

  it("keeps a letter made of two code units whole", () => {
    expect(initialOf("𝒜da")).toBe("𝒜");
  });
});

describe("colour roles", () => {
  const { light, dark } = themes;
  const lightNeutral = { background: "#E7EFE4", text: "#1E2B24" };

  it("fills a primary button with ink in light and with sage in dark", () => {
    expect(buttonColoursOf(light, "primary")).toEqual({ background: "#1E2B24", text: "#FFFFFF" });
    expect(buttonColoursOf(dark, "primary")).toEqual({ background: "#F1F5EF", text: "#1E2B24" });
  });

  it("puts a secondary button on the neutral fill", () => {
    expect(buttonColoursOf(light, "secondary")).toEqual(lightNeutral);
  });

  it("fills a destructive button with the destructive colour", () => {
    expect(buttonColoursOf(light, "destructive")).toEqual({ background: "#B3261E", text: "#FFFFFF" });
    expect(buttonColoursOf(dark, "destructive")).toEqual({ background: "#F2B8B5", text: "#601410" });
  });

  it("puts a Member's initial on their solid colour", () => {
    expect(avatarColoursOf(light, "teal")).toEqual({ background: "#1F7A6E", text: "#FFFFFF" });
    expect(avatarColoursOf(dark, "coral")).toEqual({ background: "#E98A73", text: "#1E2B24" });
  });

  it("puts someone without a Member colour on the neutral fill", () => {
    expect(avatarColoursOf(light, undefined)).toEqual(lightNeutral);
  });

  it("tints a chip with its Member's colour", () => {
    expect(chipColoursOf(light, "coral")).toEqual({ background: "#FBE7E2", text: "#9A3B25" });
    expect(chipColoursOf(dark, "teal")).toEqual({ background: "#1F3F3A", text: "#A9E0D7" });
  });

  it("puts a highlight chip on the sand", () => {
    expect(chipColoursOf(light, "highlight")).toEqual({ background: "#F2EEDB", text: "#6A5513" });
  });

  it("colours each kind of notice", () => {
    expect(noticeColoursOf(light, "info")).toEqual(lightNeutral);
    expect(noticeColoursOf(light, "highlight")).toEqual({ background: "#F2EEDB", text: "#1E2B24" });
    expect(noticeColoursOf(light, "error")).toEqual({ background: "#FBE4E2", text: "#B3261E" });
  });

  it("announces only an error notice", () => {
    expect(noticeIsAlert("error")).toBe(true);
    expect(noticeIsAlert("info")).toBe(false);
    expect(noticeIsAlert("highlight")).toBe(false);
  });
});

describe("contrastRatio", () => {
  it("measures black on white as 21:1", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
  });

  it("measures the same either way round", () => {
    expect(contrastRatio("#FFFFFF", "#767676")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
  });
});

describe("contrastShortfalls", () => {
  const pairs = [{ foreground: "ink", background: "surface", minimum: 4.5 }] as const;

  it("passes colours whose every pair meets its minimum", () => {
    expect(contrastShortfalls({ ink: "#000000", surface: "#FFFFFF" }, pairs)).toEqual([]);
  });

  it("names a pair below its minimum", () => {
    expect(contrastShortfalls({ ink: "#777777", surface: "#FFFFFF" }, pairs)).toEqual([
      { foreground: "ink", background: "surface", minimum: 4.5, ratio: expect.closeTo(4.48, 2) },
    ]);
  });
});

describe.each(["light", "dark"] as const)("the %s theme", (scheme) => {
  const theme = themeFor(scheme);

  it("resolves every colour token to a colour", () => {
    expect(Object.keys(theme.colours).sort()).toEqual([...COLOUR_TOKENS].sort());
    for (const token of COLOUR_TOKENS) expect(theme.colours[token]).toMatch(HEX_COLOUR);
  });

  it("resolves every part of each Member colour", () => {
    for (const colour of MEMBER_COLOURS) {
      const { solid, onSolid, tint, onTint } = theme.member[colour];
      for (const value of [solid, onSolid, tint, onTint]) expect(value).toMatch(HEX_COLOUR);
    }
  });

  it("flattens every colour token and every Member colour part for the contrast check", () => {
    const memberParts = ["solid", "onSolid", "tint", "onTint"].flatMap((part) => [`coral.${part}`, `teal.${part}`]);

    expect(Object.keys(flatColoursOf(theme)).sort()).toEqual([...COLOUR_TOKENS, ...memberParts].sort());
  });

  it("meets WCAG 2.1 AA contrast for every text and control pair", () => {
    expect(contrastShortfalls(flatColoursOf(theme), CONTRAST_PAIRS)).toEqual([]);
  });
});

describe("themeFor", () => {
  it("uses the light theme when the system gives no appearance", () => {
    expect(themeFor(null).scheme).toBe("light");
    expect(themeFor("unspecified").scheme).toBe("light");
  });

  it("uses the dark theme when the system is dark", () => {
    expect(themeFor("dark").scheme).toBe("dark");
  });
});
