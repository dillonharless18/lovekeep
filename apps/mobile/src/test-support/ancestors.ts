import type { screen } from "@testing-library/react-native";

export type RenderedElement = ReturnType<typeof screen.getByText>;

export const ancestorsOf = (element: RenderedElement): readonly RenderedElement[] => {
  const ancestors: RenderedElement[] = [];
  for (let node = element.parent; node; node = node.parent) ancestors.push(node);
  return ancestors;
};
