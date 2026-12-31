import { HouseholdId, MemberId, TimeZone, type HouseholdView, type MemberView } from "@lovekeep/shared";
import {
  CONTRAST_PAIRS,
  contrastRatio,
  contrastShortfalls,
  dayPicked,
  dayToPicker,
  flatColoursOf,
  initialOf,
  memberColourOf,
  themeFor,
  pressableOpacityOf,
  scrollThatClearsKeyboard,
  timePicked,
  timeToPicker,
} from "./core";
import { COLOUR_TOKENS, MEMBER_COLOURS, opacities } from "./tokens";

const member = (id: string, name: string, you = false): MemberView => ({
  id: MemberId.parse(id),
  name,
  loveLanguages: [],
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

describe("pressableOpacityOf", () => {
  it.each([
    ["idle", {}, 1],
    ["pressed", { pressed: true }, opacities.pressed],
    ["disabled", { disabled: true }, opacities.disabled],
    ["disabled, even while pressed", { disabled: true, pressed: true }, opacities.disabled],
  ])("shows a control that is %s at the design system's opacity for it", (_, state, opacity) => {
    expect(pressableOpacityOf(state)).toBe(opacity);
  });
});

describe("scrollThatClearsKeyboard", () => {
  const keyboard = { screenY: 500, height: 300 };

  it.each([
    ["flush against the keyboard", 500, 136],
    ["partly behind the keyboard", 530, 166],
    ["closer to the keyboard than the gap", 490, 126],
  ])("scrolls a field %s until it's 16 pt above", (_, fieldBottom, scrollTo) => {
    expect(scrollThatClearsKeyboard({ fieldBottom, keyboard, scrolledTo: 120 })).toBe(scrollTo);
  });

  it("leaves a field that already has the gap where it is", () => {
    expect(scrollThatClearsKeyboard({ fieldBottom: 484, keyboard, scrolledTo: 120 })).toBeUndefined();
  });

  it("scrolls nothing for the empty frame iOS reports when Prefer Cross-Fade Transitions is on", () => {
    expect(
      scrollThatClearsKeyboard({ fieldBottom: 500, keyboard: { screenY: 0, height: 0 }, scrolledTo: 120 }),
    ).toBeUndefined();
  });
});

describe("a time on its way to the phone's picker and back", () => {
  it.each(["00:00", "07:05", "19:30", "23:59"])("keeps %s", (time) => {
    expect(timePicked(timeToPicker(time))).toBe(time);
  });

  it("is read as the stored time, whatever day the picker answers with", () => {
    expect(timePicked(new Date("2026-03-08T19:30:00.000Z"))).toBe("19:30");
  });
});

describe("a day on its way to the phone's picker and back", () => {
  const zone = (name: string) => TimeZone.parse(name);

  it("reaches the picker as midday in the Household's time zone", () => {
    expect(dayToPicker("2026-12-24", zone("America/Chicago"))).toEqual(new Date("2026-12-24T18:00:00.000Z"));
  });

  it.each(["Pacific/Kiritimati", "Pacific/Pago_Pago", "America/Chicago", "Asia/Kolkata"])(
    "is the same day in %s, clock changes and leap days included",
    (name) => {
      for (const day of ["2026-03-08", "2026-11-01", "2028-02-29", "2026-12-31"]) {
        expect(dayPicked(dayToPicker(day, zone(name)), zone(name))).toBe(day);
      }
    },
  );

  it("is the Household's day when UTC has already reached the next one", () => {
    expect(dayPicked(new Date("2026-12-25T02:00:00.000Z"), zone("America/Chicago"))).toBe("2026-12-24");
  });
});
