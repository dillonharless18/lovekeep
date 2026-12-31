import type { MemberView } from "@lovekeep/shared";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { youAndPartner } from "../household/core";
import { useHousehold } from "../session/SessionProvider";
import { AvatarGroup } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { memberColourOf } from "../ui/core";
import { ListRow, Stack } from "../ui/Rows";
import { Heading } from "../ui/Text";
import { whatOpensFor } from "./choosing";
import { loveLanguagesLine } from "./core";

const openMeanings = () => router.push("/love-languages");

const open = (member: MemberView) => {
  switch (whatOpensFor(member)) {
    case "choosing":
      return router.push({ pathname: "/choose-love-languages", params: { memberId: member.id } });
    case "meanings":
      return openMeanings();
  }
};

export const LoveLanguagesOfBoth = () => {
  const { t } = useTranslation();
  const household = useHousehold();
  const { you, partner } = youAndPartner(household);
  return (
    <Stack>
      <Heading level="heading">{t("loveLanguages.title")}</Heading>
      {[you, partner].map((member) => {
        const { id, name, loveLanguages } = member;
        const chosen = loveLanguagesLine(loveLanguages, t);
        return (
          <ListRow
            key={id}
            title={name}
            detail={chosen}
            accessibilityLabel={t("loveLanguages.whose", { name, chosen })}
            leading={<AvatarGroup members={[{ name, colour: memberColourOf(household, id) }]} />}
            onPress={() => open(member)}
          />
        );
      })}
      <Button variant="secondary" label={t("loveLanguages.whatEachMeans")} onPress={openMeanings} />
    </Stack>
  );
};
