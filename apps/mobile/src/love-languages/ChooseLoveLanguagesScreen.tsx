import { LoveLanguage, maySetLoveLanguagesOf, type LoveLanguages, type MemberView } from "@lovekeep/shared";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { afterEditSaved } from "../household/core";
import { useRefreshOnReturn } from "../loading/useRefreshOnReturn";
import { leaveScreen } from "../navigation/leave-screen";
import type { LoveLanguagesProblem } from "../session/core";
import { useHousehold, useSession } from "../session/SessionProvider";
import { Button } from "../ui/Button";
import { Choice, Choices } from "../ui/Choice";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import {
  chosenNow,
  memberToChooseFor,
  picksStillStanding,
  problemOncePicksDrop,
  secondsToPickFrom,
  whyNotSaved,
  withFirst,
  withSecond,
  type UnsavedPicks,
} from "./choosing";
import { loveLanguagesLine } from "./core";

const Picks = (props: {
  readonly place: "first" | "second";
  readonly from: readonly LoveLanguage[];
  readonly picked: LoveLanguage | undefined;
  readonly busy: boolean;
  readonly onPick: (picked: LoveLanguage) => void;
  readonly onPickNone?: () => void;
}) => {
  const { t } = useTranslation();
  const { place, from, picked, busy, onPick, onPickNone } = props;
  return (
    <Card>
      <Heading level="heading">{t(`loveLanguages.choosing.${place}`)}</Heading>
      <Choices>
        {from.map((loveLanguage) => (
          <Choice
            key={loveLanguage}
            label={t(`loveLanguages.names.${loveLanguage}`)}
            context={t(`loveLanguages.choosing.as.${place}`)}
            selected={picked === loveLanguage}
            disabled={busy}
            onPress={() => onPick(loveLanguage)}
          />
        ))}
        {onPickNone && (
          <Choice label={t("loveLanguages.choosing.noSecond")} selected={picked === undefined} disabled={busy} onPress={onPickNone} />
        )}
      </Choices>
      {picked && (
        <Text variant="small" tone="muted">
          {t(`loveLanguages.descriptions.${picked}`)}
        </Text>
      )}
    </Card>
  );
};

const Picker = (props: {
  readonly member: MemberView;
  readonly chosen: LoveLanguages;
  readonly busy: boolean;
  readonly onChange: (chosen: LoveLanguages) => void;
}) => {
  const { t } = useTranslation();
  const { member, chosen, busy, onChange } = props;
  const [first, second] = chosen;
  return (
    <>
      <Text tone="muted">{t(`loveLanguages.choosing.intro.${member.you ? "yours" : "partners"}`, { name: member.name })}</Text>
      <Picks place="first" from={LoveLanguage.options} picked={first} busy={busy} onPick={(picked) => onChange(withFirst(chosen, picked))} />
      {first && (
        <>
          <Picks
            place="second"
            from={secondsToPickFrom(chosen)}
            picked={second}
            busy={busy}
            onPick={(picked) => onChange(withSecond(chosen, picked))}
            onPickNone={() => onChange(withSecond(chosen, undefined))}
          />
          <Button
            variant="secondary"
            label={t("common.clear")}
            context={t("loveLanguages.choosing.whatClearClears")}
            disabled={busy}
            onPress={() => onChange([])}
          />
        </>
      )}
    </>
  );
};

const OnlyTheirsToChange = ({ member }: { readonly member: MemberView }) => {
  const { t } = useTranslation();
  return (
    <Card>
      <Text variant="bodyStrong">{loveLanguagesLine(member.loveLanguages, t)}</Text>
      <Text tone="muted">{t("loveLanguages.choosing.onlyTheirs", { name: member.name })}</Text>
    </Card>
  );
};

export const ChooseLoveLanguagesScreen = () => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const { memberId } = useLocalSearchParams();
  const { recheck, setLoveLanguages } = useSession();
  useRefreshOnReturn(recheck, "already-loaded");
  const member = memberToChooseFor(useHousehold(), memberId);
  const [unsaved, setUnsaved] = useState<UnsavedPicks>();
  const [problem, setProblem] = useState<LoveLanguagesProblem>();
  if (unsaved && !picksStillStanding(member, unsaved)) {
    setUnsaved(undefined);
    setProblem(problemOncePicksDrop(problem));
  }
  const chosen = chosenNow(member, unsaved);
  const [saving, setSaving] = useState(false);
  const mayChoose = maySetLoveLanguagesOf(member);
  const notSaved = problem && whyNotSaved(problem, member);

  const pick = (picked: LoveLanguages) => setUnsaved({ memberId: member.id, over: member.loveLanguages, picked });

  const save = async () => {
    setSaving(true);
    pick(chosen);
    setProblem(undefined);
    const saved = await setLoveLanguages(member.id, chosen);
    setSaving(false);
    if (!saved.ok) return setProblem(saved.error);
    setUnsaved(undefined);
    if (afterEditSaved({ isFocused: navigation.isFocused() }).kind === "leave") leaveScreen(navigation);
  };

  return (
    <Screen>
      <Heading>{t(`loveLanguages.choosing.title.${member.you ? "yours" : "partners"}`, { name: member.name })}</Heading>
      {mayChoose ? (
        <Picker member={member} chosen={chosen} busy={saving} onChange={pick} />
      ) : (
        <OnlyTheirsToChange member={member} />
      )}
      {notSaved && <Notice tone="error" message={t(notSaved, { name: member.name })} />}
      {mayChoose && <Button label={t("loveLanguages.choosing.save")} disabled={saving} onPress={save} />}
      <Button variant="secondary" label={t("loveLanguages.whatEachMeans")} onPress={() => router.push("/love-languages")} />
    </Screen>
  );
};
