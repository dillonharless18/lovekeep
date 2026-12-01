import { render, screen } from "@testing-library/react-native";
import { processColor } from "react-native";
import { Icon, ICON_NAMES } from "./Icon";
import { ThemeProvider } from "./ThemeProvider";
import { themes } from "./tokens";

type Drawn = { readonly props: { readonly stroke?: unknown }; readonly children: readonly (Drawn | string)[] };

const strokesIn = (node: Drawn): unknown[] => [
  ...(node.props.stroke === undefined ? [] : [node.props.stroke]),
  ...node.children.flatMap((child) => (typeof child === "string" ? [] : strokesIn(child))),
];

// react-native-svg hands its host views a processed colour brush, not the hex string.
const brushOf = (colour: string) => ({ type: 0, payload: processColor(colour) });

describe.each(["light", "dark"] as const)("Icon in the %s theme", (scheme) => {
  it.each(ICON_NAMES)("draws %s at icon size in the ink colour", async (name) => {
    await render(
      <ThemeProvider scheme={scheme}>
        <Icon name={name} />
      </ThemeProvider>,
    );

    const icon = screen.getByTestId(`icon-${name}`);
    expect(icon.props).toMatchObject({ width: 22, height: 22 });
    const strokes = strokesIn(icon as unknown as Drawn);
    expect(strokes.length).toBeGreaterThan(0);
    expect(strokes).toEqual(strokes.map(() => brushOf(themes[scheme].colours.ink)));
  });
});
