import type { MemberId } from "@kin/shared";
import { youAndPartner } from "../household/core";
import { useHousehold } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";

export const OwnerChoice = (props: {
  readonly owner: MemberId | undefined;
  readonly context?: string;
  readonly disabled?: boolean;
  readonly onChoose: (owner: MemberId) => void;
}) => {
  const { you, partner } = youAndPartner(useHousehold());
  return (
    <Choices>
      {[you, partner].map(({ id, name }) => (
        <Choice
          key={id}
          label={name}
          context={props.context}
          selected={props.owner === id}
          disabled={props.disabled}
          onPress={() => props.onChoose(id)}
        />
      ))}
    </Choices>
  );
};
