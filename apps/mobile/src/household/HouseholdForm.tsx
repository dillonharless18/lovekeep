import { Language, MAX_NAME_LENGTH } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ui } from "../ui/styles";
import type { HouseholdFormProblem, HouseholdFormValues } from "./core";

// The form behind both setup and editing. `submit` checks and saves the
// values, answering with the problem to show if it couldn't.
export const HouseholdForm = (props: {
  readonly title: "household.setupTitle" | "household.editTitle";
  readonly submitLabel: "household.continue" | "household.save";
  readonly initial: HouseholdFormValues;
  readonly showLanguage: boolean;
  readonly submit: (values: HouseholdFormValues) => Promise<HouseholdFormProblem | undefined>;
}) => {
  const { t } = useTranslation();
  const [values, setValues] = useState(props.initial);
  const [problem, setProblem] = useState<HouseholdFormProblem>();
  const [saving, setSaving] = useState(false);

  const field = (name: "yourName" | "yourEmail" | "partnerName" | "partnerEmail", email = false) => (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>{t(`household.${name}`)}</Text>
      <TextInput
        accessibilityLabel={t(`household.${name}`)}
        style={ui.input}
        value={values[name]}
        onChangeText={(text) => setValues((current) => ({ ...current, [name]: text }))}
        autoCapitalize={email ? "none" : "words"}
        autoComplete={email ? "email" : "name"}
        keyboardType={email ? "email-address" : "default"}
      />
    </View>
  );

  const submit = async () => {
    setSaving(true);
    setProblem(await props.submit(values));
    setSaving(false);
  };

  return (
    <SafeAreaView style={ui.screen}>
      <ScrollView contentContainerStyle={ui.content} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>{t(props.title)}</Text>
        {field("yourName")}
        {field("yourEmail", true)}
        <Text style={ui.hint}>{t("household.yourEmailHint")}</Text>
        {field("partnerName")}
        {field("partnerEmail", true)}
        <Text style={ui.hint}>{t("household.partnerEmailHint")}</Text>

        {props.showLanguage && (
          <View style={{ gap: 6 }}>
            <Text style={ui.label}>{t("household.language")}</Text>
            {Language.options.map((language) => (
              <Pressable
                key={language}
                accessibilityRole="radio"
                accessibilityState={{ selected: values.language === language }}
                onPress={() => setValues((current) => ({ ...current, language }))}
              >
                <Text style={ui.body}>
                  {values.language === language ? "● " : "○ "}
                  {t(`household.languages.${language}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        {problem && <Text style={ui.error}>{t(problem, { max: MAX_NAME_LENGTH })}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={saving}
          style={ui.button}
          onPress={submit}
        >
          <Text style={ui.buttonLabel}>{t(props.submitLabel)}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};
