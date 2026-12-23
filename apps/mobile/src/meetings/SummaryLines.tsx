import { Text } from "../ui/Text";

export const SummaryLines = (props: {
  readonly items: readonly { readonly id: string; readonly text: string }[];
  readonly none: string;
}) =>
  props.items.length === 0 ? (
    <Text tone="muted">{props.none}</Text>
  ) : (
    props.items.map(({ id, text }) => <Text key={id}>{text}</Text>)
  );
