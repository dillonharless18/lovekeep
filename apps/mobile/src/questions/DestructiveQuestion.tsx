import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useDeps } from "../deps";
import { Button } from "../ui/Button";
import { Card } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { answersTo, confirmationCounts, type QuestionAsked } from "./core";

export const DestructiveQuestion = (props: {
  readonly asks: QuestionAsked;
  readonly title?: string;
  readonly text: string;
  readonly problem?: ReactNode;
  readonly busy?: boolean;
  readonly shape?: "card" | "tile";
  readonly onKeep: () => void;
  readonly onConfirm: () => void;
}) => {
  const { t } = useTranslation();
  const { clock } = useDeps();
  const [askedAt] = useState(() => clock.now());
  const press = {
    safe: props.onKeep,
    destructive: () => {
      if (confirmationCounts(askedAt, clock.now())) props.onConfirm();
    },
  };
  return (
    <Card tone="dangerTint" shape={props.shape ?? "card"} testID={props.asks}>
      {props.title && <Heading level="heading">{props.title}</Heading>}
      <Text>{props.text}</Text>
      {props.problem}
      {answersTo(props.asks).map(({ kind, label }) => (
        <Button
          key={kind}
          variant={kind === "safe" ? "secondary" : "destructive"}
          label={t(label)}
          disabled={props.busy ?? false}
          onPress={press[kind]}
        />
      ))}
    </Card>
  );
};
