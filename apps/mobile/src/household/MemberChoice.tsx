import type { MemberId } from "@lovekeep/shared";
import { useHousehold } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";
import { youAndPartner } from "./core";

export const MemberChoice = (props: {
  readonly chosen: MemberId | undefined;
  readonly labelOf?: (name: string) => string;
  readonly context?: string;
  readonly disabled?: boolean;
  readonly onChoose: (member: MemberId) => void;
}) => {
  const { labelOf = (name) => name } = props;
  const { you, partner } = youAndPartner(useHousehold());
  return (
    <Choices>
      {[you, partner].map(({ id, name }) => (
        <Choice
          key={id}
          label={labelOf(name)}
          context={props.context}
          selected={props.chosen === id}
          disabled={props.disabled}
          onPress={() => props.onChoose(id)}
        />
      ))}
    </Choices>
  );
};
