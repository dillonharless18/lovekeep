import type { screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { ancestorsOf } from "../test-support/ancestors";

export const backgroundsAround = (element: ReturnType<typeof screen.getByText>) =>
  ancestorsOf(element)
    .filter((node) => typeof node.type === "string")
    .map((node) => StyleSheet.flatten(node.props.style)?.backgroundColor)
    .filter((background): background is string => typeof background === "string");
