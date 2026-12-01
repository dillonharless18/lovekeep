import { StyleSheet } from "react-native";
import { ancestorsOf, type RenderedElement } from "../test-support/ancestors";

export const backgroundsAround = (element: RenderedElement) =>
  ancestorsOf(element)
    .filter((node) => typeof node.type === "string")
    .map((node) => StyleSheet.flatten(node.props.style)?.backgroundColor)
    .filter((background): background is string => typeof background === "string");
