import {
  avatarColoursOf,
  buttonColoursOf,
  checkboxColoursOf,
  chipColoursOf,
  choiceColoursOf,
  fieldBorderOf,
  meterColourOf,
  noticeColoursOf,
  noticeIsAlert,
  switchColoursOf,
} from "./colourRoles";
import { themes, type Theme, type ThemeScheme } from "./tokens";

type ColourRole = { readonly actualIn: (theme: Theme) => unknown; readonly expected: unknown };

const role = <Input, Colours>(
  colourRoleOf: (theme: Theme, input: Input) => Colours,
  input: Input,
  expected: Colours,
): ColourRole => ({ actualIn: (theme) => colourRoleOf(theme, input), expected });

const COLOUR_ROLES: Readonly<Record<ThemeScheme, Readonly<Record<string, ColourRole>>>> = {
  light: {
    "a primary button is ink in both themes": role(buttonColoursOf, "primary", { background: "#1E2B24", text: "#FFFFFF" }),
    "a secondary button is the neutral fill": role(buttonColoursOf, "secondary", { background: "#E7EFE4", text: "#1E2B24" }),
    "a destructive button is red": role(buttonColoursOf, "destructive", { background: "#B3261E", text: "#FFFFFF" }),
    "a coral Member's Avatar is coral": role(avatarColoursOf, "coral", { background: "#C3543A", text: "#FFFFFF" }),
    "a teal Member's Avatar is teal": role(avatarColoursOf, "teal", { background: "#1F7A6E", text: "#FFFFFF" }),
    "an Avatar without a Member colour is neutral": role(avatarColoursOf, undefined, { background: "#E7EFE4", text: "#1E2B24" }),
    "a neutral chip is the neutral fill": role(chipColoursOf, "neutral", { background: "#E7EFE4", text: "#1E2B24" }),
    "a highlight chip is sand": role(chipColoursOf, "highlight", { background: "#F2EEDB", text: "#6A5513" }),
    "a coral chip is the coral tint": role(chipColoursOf, "coral", { background: "#FBE7E2", text: "#9A3B25" }),
    "a teal chip is the teal tint": role(chipColoursOf, "teal", { background: "#DDF0EC", text: "#17594F" }),
    "an info notice is the neutral fill": role(noticeColoursOf, "info", { background: "#E7EFE4", text: "#1E2B24" }),
    "a highlight notice is sand": role(noticeColoursOf, "highlight", { background: "#F2EEDB", text: "#1E2B24" }),
    "an error notice is red on the danger tint": role(noticeColoursOf, "error", { background: "#FBE4E2", text: "#B3261E" }),
    "a selected choice is ink": role(choiceColoursOf, true, { background: "#1E2B24", text: "#FFFFFF", border: "#1E2B24" }),
    "an unselected choice is outlined fill": role(choiceColoursOf, false, { background: "#E7EFE4", text: "#1E2B24", border: "#6B7A70" }),
    "a checked checkbox is ink": role(checkboxColoursOf, true, { background: "#1E2B24", text: "#FFFFFF", border: "#1E2B24" }),
    "an unchecked checkbox is outlined surface": role(checkboxColoursOf, false, { background: "#FFFFFF", text: "#1E2B24", border: "#6B7A70" }),
    "a field is outlined": role(fieldBorderOf, false, "#6B7A70"),
    "a field with an error has a red border": role(fieldBorderOf, true, "#B3261E"),
    "a switch is ink when on and outlined when off": role(switchColoursOf, undefined, { off: "#6B7A70", on: "#1E2B24", thumb: "#FFFFFF" }),
  },
  dark: {
    "a primary button is ink in both themes": role(buttonColoursOf, "primary", { background: "#F1F5EF", text: "#1E2B24" }),
    "a secondary button is the neutral fill": role(buttonColoursOf, "secondary", { background: "#33413A", text: "#F1F5EF" }),
    "a destructive button is red": role(buttonColoursOf, "destructive", { background: "#F2B8B5", text: "#601410" }),
    "a coral Member's Avatar is coral": role(avatarColoursOf, "coral", { background: "#E98A73", text: "#1E2B24" }),
    "a teal Member's Avatar is teal": role(avatarColoursOf, "teal", { background: "#6FC2B6", text: "#1E2B24" }),
    "an Avatar without a Member colour is neutral": role(avatarColoursOf, undefined, { background: "#33413A", text: "#F1F5EF" }),
    "a neutral chip is the neutral fill": role(chipColoursOf, "neutral", { background: "#33413A", text: "#F1F5EF" }),
    "a highlight chip is sand": role(chipColoursOf, "highlight", { background: "#3B3621", text: "#F2EEDB" }),
    "a coral chip is the coral tint": role(chipColoursOf, "coral", { background: "#4A2C24", text: "#F6C3B6" }),
    "a teal chip is the teal tint": role(chipColoursOf, "teal", { background: "#1F3F3A", text: "#A9E0D7" }),
    "an info notice is the neutral fill": role(noticeColoursOf, "info", { background: "#33413A", text: "#F1F5EF" }),
    "a highlight notice is sand": role(noticeColoursOf, "highlight", { background: "#3B3621", text: "#F1F5EF" }),
    "an error notice is red on the danger tint": role(noticeColoursOf, "error", { background: "#4A2422", text: "#F2B8B5" }),
    "a selected choice is ink": role(choiceColoursOf, true, { background: "#F1F5EF", text: "#1E2B24", border: "#F1F5EF" }),
    "an unselected choice is outlined fill": role(choiceColoursOf, false, { background: "#33413A", text: "#F1F5EF", border: "#8A9A90" }),
    "a checked checkbox is ink": role(checkboxColoursOf, true, { background: "#F1F5EF", text: "#1E2B24", border: "#F1F5EF" }),
    "an unchecked checkbox is outlined surface": role(checkboxColoursOf, false, { background: "#2A3830", text: "#F1F5EF", border: "#8A9A90" }),
    "a field is outlined": role(fieldBorderOf, false, "#8A9A90"),
    "a field with an error has a red border": role(fieldBorderOf, true, "#F2B8B5"),
    "a switch is ink when on and outlined when off": role(switchColoursOf, undefined, { off: "#8A9A90", on: "#F1F5EF", thumb: "#2A3830" }),
  },
};

describe.each(["light", "dark"] as const)("colour roles in the %s theme", (scheme) => {
  it.each(Object.entries(COLOUR_ROLES[scheme]))("%s", (_, { actualIn, expected }) => {
    expect(actualIn(themes[scheme])).toEqual(expected);
  });
});

describe("meterColourOf", () => {
  it("draws the meter in the Recording Member's colour", () => {
    expect(meterColourOf(themes.dark, "teal")).toBe(themes.dark.member.teal.solid);
  });

  it("falls back to the meter's neutral, the muted ink, because the neutral fill is too faint on the dark ground", () => {
    expect(meterColourOf(themes.dark, undefined)).toBe(themes.dark.colours.muted);
  });
});

describe("noticeIsAlert", () => {
  it("announces only an error notice", () => {
    expect(noticeIsAlert("error")).toBe(true);
    expect(noticeIsAlert("info")).toBe(false);
    expect(noticeIsAlert("highlight")).toBe(false);
  });
});
