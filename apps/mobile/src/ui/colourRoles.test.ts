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
import { themes, type Theme } from "./tokens";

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
    "a switch is ink when on and outlined when off": [switchColoursOf, undefined, { off: "#6B7A70", on: "#1E2B24", thumb: "#FFFFFF" }],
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
    "a switch is ink when on and outlined when off": [switchColoursOf, undefined, { off: "#8A9A90", on: "#F1F5EF", thumb: "#2A3830" }],
  },
} as const;

describe.each(["light", "dark"] as const)("colour roles in the %s theme", (scheme) => {
  it.each(Object.entries(COLOUR_ROLES[scheme]))("%s", (_, [colourRoleOf, input, expected]) => {
    expect((colourRoleOf as (theme: Theme, input: unknown) => unknown)(themes[scheme], input)).toEqual(expected);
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
