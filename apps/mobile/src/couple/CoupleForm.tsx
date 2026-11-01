import { Language, MAX_NAME_LENGTH } from "@kin/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ui } from "../ui/styles";
import type { CoupleFormProblem, CoupleFormValues } from "./core";

// The form behind both setup and editing. `submit` checks and saves the
// values, answering with the problem to show if it couldn't.
export const CoupleForm = (props: {
  readonly title: "couple.setupTitle" | "couple.editTitle";
  readonly submitLabel: "couple.continue" | "couple.save";
  readonly initial: CoupleFormValues;
  readonly showLanguage: boolean;
  readonly submit: (values: CoupleFormValues) => Promise<CoupleFormProblem | undefined>;
}) => {
  const { t } = useTranslation();
  const [values, setValues] = useState(props.initial);
  const [problem, setProblem] = useState<CoupleFormProblem>();
  const [saving, setSaving] = useState(false);

  const field = (name: "yourName" | "partnerName" | "partnerEmail", email = false) => (
    <View style={{ gap: 6 }}>
      <Text style={ui.label}>{t(`couple.${name}`)}</Text>
      <TextInput
        accessibilityLabel={t(`couple.${name}`)}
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
        {field("partnerName")}
        {field("partnerEmail", true)}
        <Text style={ui.hint}>{t("couple.partnerEmailHint")}</Text>

        {props.showLanguage && (
          <View style={{ gap: 6 }}>
            <Text style={ui.label}>{t("couple.language")}</Text>
            {Language.options.map((language) => (
              <Pressable
                key={language}
                accessibilityRole="radio"
                accessibilityState={{ selected: values.language === language }}
                onPress={() => setValues((current) => ({ ...current, language }))}
              >
                <Text style={ui.body}>
                  {values.language === language ? "● " : "○ "}
                  {t(`couple.languages.${language}`)}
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
