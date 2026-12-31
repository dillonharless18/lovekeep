import { Language, MAX_NAME_LENGTH } from "@lovekeep/shared";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Choice, Choices } from "../ui/Choice";
import { Card, Notice, Screen } from "../ui/Surfaces";
import { Heading, Text } from "../ui/Text";
import { TextField } from "../ui/TextField";
import { Stack } from "../ui/Rows";
import {
  editsNotYetHeld,
  NO_EDITS,
  valuesShown,
  withEdit,
  type HouseholdFormEdits,
  type HouseholdFormProblem,
  type HouseholdFormValues,
} from "./core";

export const HouseholdForm = (props: {
  readonly title: "household.setupTitle" | "household.editTitle";
  readonly submitLabel: "household.continue" | "household.save";
  readonly initial: HouseholdFormValues;
  readonly showLanguage: boolean;
  readonly offer?: (typed: HouseholdFormValues) => ReactNode;
  readonly submit: (values: HouseholdFormValues, edits: HouseholdFormEdits) => Promise<HouseholdFormProblem | undefined>;
}) => {
  const { t } = useTranslation();
  const [edits, setEdits] = useState(NO_EDITS);
  const editsLeft = editsNotYetHeld(edits, props.initial);
  if (editsLeft !== edits) setEdits(editsLeft);
  const values = valuesShown(props.initial, editsLeft);
  const [problem, setProblem] = useState<HouseholdFormProblem>();
  const [saving, setSaving] = useState(false);

  const field = (name: "yourName" | "yourEmail" | "partnerName" | "partnerEmail", email = false) => (
    <TextField
      label={t(`household.${name}`)}
      value={values[name]}
      onChangeText={(text) => setEdits((current) => withEdit(current, props.initial, name, text))}
      autoCapitalize={email ? "none" : "words"}
      autoComplete={email ? "email" : "name"}
      keyboardType={email ? "email-address" : "default"}
    />
  );

  const submit = async () => {
    setSaving(true);
    setProblem(await props.submit(values, edits));
    setSaving(false);
  };

  return (
    <Screen>
      <Heading>{t(props.title)}</Heading>
      {props.offer?.(values)}
      <Card>
        {field("yourName")}
        {field("yourEmail", true)}
        <Text variant="small" tone="muted">
          {t("household.yourEmailHint")}
        </Text>
      </Card>
      <Card>
        {field("partnerName")}
        {field("partnerEmail", true)}
        <Text variant="small" tone="muted">
          {t("household.partnerEmailHint")}
        </Text>
      </Card>

      {props.showLanguage && (
        <Stack gap="sm">
          <Text variant="label">{t("household.language")}</Text>
          <Choices>
            {Language.options.map((language) => (
              <Choice
                key={language}
                label={t(`household.languages.${language}`)}
                selected={values.language === language}
                onPress={() => setEdits((current) => withEdit(current, props.initial, "language", language))}
              />
            ))}
          </Choices>
        </Stack>
      )}

      {problem && <Notice tone="error" message={t(problem, { max: MAX_NAME_LENGTH })} />}
      <Button label={t(props.submitLabel)} disabled={saving} onPress={submit} />
    </Screen>
  );
};
