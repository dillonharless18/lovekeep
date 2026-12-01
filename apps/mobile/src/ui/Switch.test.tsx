import { render, screen } from "@testing-library/react-native";
import { Switch } from "./Switch";
import { ThemeProvider } from "./ThemeProvider";
import { themes } from "./tokens";

describe.each(["light", "dark"] as const)("Switch in the %s theme", (scheme) => {
  it("draws its track and thumb in the theme's colours", async () => {
    const { colours } = themes[scheme];
    await render(
      <ThemeProvider scheme={scheme}>
        <Switch accessibilityLabel="Private" value onValueChange={() => {}} />
      </ThemeProvider>,
    );

    expect(screen.getByRole("switch", { name: "Private" }).props).toMatchObject({
      onTintColor: colours.primary,
      tintColor: colours.outline,
      thumbTintColor: colours.surface,
    });
  });
});
