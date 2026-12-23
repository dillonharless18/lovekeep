import type { MemberId } from "@kin/shared";
import { youAndPartner } from "../household/core";
import { useHousehold } from "../session/SessionProvider";
import { Choice, Choices } from "../ui/Choice";

export const OwnerChoice = (props: { readonly owner: MemberId; readonly onChoose: (owner: MemberId) => void }) => {
  const { you, partner } = youAndPartner(useHousehold());
  return (
    <Choices>
      {[you, partner].map(({ id, name }) => (
        <Choice key={id} label={name} selected={props.owner === id} onPress={() => props.onChoose(id)} />
      ))}
    </Choices>
  );
};
