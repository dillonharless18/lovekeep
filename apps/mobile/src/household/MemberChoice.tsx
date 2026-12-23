import type { MemberId } from "@kin/shared";
import { useHousehold } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";
import { youAndPartner } from "./core";

export const MemberChoice = (props: {
  readonly chosen: MemberId | undefined;
  readonly context?: string;
  readonly disabled?: boolean;
  readonly onChoose: (member: MemberId) => void;
}) => {
  const { you, partner } = youAndPartner(useHousehold());
  return (
    <Choices>
      {[you, partner].map(({ id, name }) => (
        <Choice
          key={id}
          label={name}
          context={props.context}
          selected={props.chosen === id}
          disabled={props.disabled}
          onPress={() => props.onChoose(id)}
        />
      ))}
    </Choices>
  );
};
