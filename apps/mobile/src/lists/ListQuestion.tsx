import type { ReactNode } from "react";
import type { QuestionAsked } from "../questions/core";
import { DestructiveQuestion } from "../questions/DestructiveQuestion";

export const ListQuestion = (props: {
  readonly asks: QuestionAsked;
  readonly text: string;
  readonly problem: ReactNode;
  readonly list: { readonly busy: boolean; readonly question: { readonly keep: () => void } };
  readonly onConfirm: () => void;
}) => (
  <DestructiveQuestion
    asks={props.asks}
    shape="tile"
    text={props.text}
    problem={props.problem}
    busy={props.list.busy}
    onKeep={props.list.question.keep}
    onConfirm={props.onConfirm}
  />
);
