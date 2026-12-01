import { HouseholdId, MemberId, TimeZone, type HouseholdView, type MemberView } from "@kin/shared";
import {
  CONTRAST_PAIRS,
  avatarColoursOf,
  buttonColoursOf,
  checkboxColoursOf,
  chipColoursOf,
  choiceColoursOf,
  contrastRatio,
  contrastShortfalls,
  fieldBorderOf,
  flatColoursOf,
  initialOf,
  memberColourOf,
  noticeColoursOf,
  noticeIsAlert,
  themeFor,
} from "./core";
import { COLOUR_TOKENS, MEMBER_COLOURS, themes, type Theme } from "./tokens";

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

const COLOUR_ROLES = {
  light: {
    "a primary button is ink in both themes": [buttonColoursOf, "primary", { background: "#1E2B24", text: "#FFFFFF" }],
    "a secondary button is the neutral fill": [buttonColoursOf, "secondary", { background: "#E7EFE4", text: "#1E2B24" }],
    "a destructive button is red": [buttonColoursOf, "destructive", { background: "#B3261E", text: "#FFFFFF" }],
    "a coral Member's Avatar is coral": [avatarColoursOf, "coral", { background: "#C3543A", text: "#FFFFFF" }],
    "a teal Member's Avatar is teal": [avatarColoursOf, "teal", { background: "#1F7A6E", text: "#FFFFFF" }],
    "an Avatar without a Member colour is neutral": [avatarColoursOf, undefined, { background: "#E7EFE4", text: "#1E2B24" }],
    "a neutral chip is the neutral fill": [chipColoursOf, "neutral", { background: "#E7EFE4", text: "#1E2B24" }],
    "a highlight chip is sand": [chipColoursOf, "highlight", { background: "#F2EEDB", text: "#6A5513" }],
    "a coral chip is the coral tint": [chipColoursOf, "coral", { background: "#FBE7E2", text: "#9A3B25" }],
    "a teal chip is the teal tint": [chipColoursOf, "teal", { background: "#DDF0EC", text: "#17594F" }],
    "an info notice is the neutral fill": [noticeColoursOf, "info", { background: "#E7EFE4", text: "#1E2B24" }],
    "a highlight notice is sand": [noticeColoursOf, "highlight", { background: "#F2EEDB", text: "#1E2B24" }],
    "an error notice is red on the danger tint": [noticeColoursOf, "error", { background: "#FBE4E2", text: "#B3261E" }],
    "a selected choice is ink": [choiceColoursOf, true, { background: "#1E2B24", text: "#FFFFFF", border: "#1E2B24" }],
    "an unselected choice is outlined fill": [choiceColoursOf, false, { background: "#E7EFE4", text: "#1E2B24", border: "#6B7A70" }],
    "a checked checkbox is ink": [checkboxColoursOf, true, { background: "#1E2B24", text: "#FFFFFF", border: "#1E2B24" }],
    "an unchecked checkbox is outlined surface": [checkboxColoursOf, false, { background: "#FFFFFF", text: "#1E2B24", border: "#6B7A70" }],
    "a field is outlined": [fieldBorderOf, false, "#6B7A70"],
    "a field with an error has a red border": [fieldBorderOf, true, "#B3261E"],
  },
  dark: {
    "a primary button is ink in both themes": [buttonColoursOf, "primary", { background: "#F1F5EF", text: "#1E2B24" }],
    "a secondary button is the neutral fill": [buttonColoursOf, "secondary", { background: "#33413A", text: "#F1F5EF" }],
    "a destructive button is red": [buttonColoursOf, "destructive", { background: "#F2B8B5", text: "#601410" }],
    "a coral Member's Avatar is coral": [avatarColoursOf, "coral", { background: "#E98A73", text: "#1E2B24" }],
    "a teal Member's Avatar is teal": [avatarColoursOf, "teal", { background: "#6FC2B6", text: "#1E2B24" }],
    "an Avatar without a Member colour is neutral": [avatarColoursOf, undefined, { background: "#33413A", text: "#F1F5EF" }],
    "a neutral chip is the neutral fill": [chipColoursOf, "neutral", { background: "#33413A", text: "#F1F5EF" }],
    "a highlight chip is sand": [chipColoursOf, "highlight", { background: "#3B3621", text: "#F2EEDB" }],
    "a coral chip is the coral tint": [chipColoursOf, "coral", { background: "#4A2C24", text: "#F6C3B6" }],
    "a teal chip is the teal tint": [chipColoursOf, "teal", { background: "#1F3F3A", text: "#A9E0D7" }],
    "an info notice is the neutral fill": [noticeColoursOf, "info", { background: "#33413A", text: "#F1F5EF" }],
    "a highlight notice is sand": [noticeColoursOf, "highlight", { background: "#3B3621", text: "#F1F5EF" }],
    "an error notice is red on the danger tint": [noticeColoursOf, "error", { background: "#4A2422", text: "#F2B8B5" }],
    "a selected choice is ink": [choiceColoursOf, true, { background: "#F1F5EF", text: "#1E2B24", border: "#F1F5EF" }],
    "an unselected choice is outlined fill": [choiceColoursOf, false, { background: "#33413A", text: "#F1F5EF", border: "#8A9A90" }],
    "a checked checkbox is ink": [checkboxColoursOf, true, { background: "#F1F5EF", text: "#1E2B24", border: "#F1F5EF" }],
    "an unchecked checkbox is outlined surface": [checkboxColoursOf, false, { background: "#2A3830", text: "#F1F5EF", border: "#8A9A90" }],
    "a field is outlined": [fieldBorderOf, false, "#8A9A90"],
    "a field with an error has a red border": [fieldBorderOf, true, "#F2B8B5"],
  },
} as const;

describe.each(["light", "dark"] as const)("colour roles in the %s theme", (scheme) => {
  it.each(Object.entries(COLOUR_ROLES[scheme]))("%s", (_, [colourRoleOf, input, expected]) => {
    expect((colourRoleOf as (theme: Theme, input: unknown) => unknown)(themes[scheme], input)).toEqual(expected);
  });
});

describe("noticeIsAlert", () => {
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
