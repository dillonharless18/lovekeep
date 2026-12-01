import type { screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

export const backgroundsAround = (element: ReturnType<typeof screen.getByText>) => {
  const backgrounds: string[] = [];
  for (let node = element.parent; node; node = node.parent) {
    const background = StyleSheet.flatten(node.props.style)?.backgroundColor;
    if (typeof background === "string" && typeof node.type === "string") backgrounds.push(background);
  }
  return backgrounds;
};
