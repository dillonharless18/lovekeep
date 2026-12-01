import { createElement } from "react";
import { View } from "react-native";

type Answer<T> = { readonly resolves: T } | { readonly rejectsWithCode: string };

type GoogleResponse =
  | {
      readonly type: "success";
      readonly data: { readonly idToken: string | null; readonly user: { readonly givenName: string | null } };
    }
  | { readonly type: "cancelled"; readonly data: null };

type AppleCredential = {
  readonly identityToken: string | null;
  readonly fullName: { readonly givenName: string | null } | null;
};

let googleAnswer: Answer<GoogleResponse> = { rejectsWithCode: "NO_ANSWER_SET" };
let appleAnswer: Answer<AppleCredential> = { rejectsWithCode: "NO_ANSWER_SET" };

const nativeButton = (testID: string) =>
  function NativeButton(props: object) {
    return createElement(View, { ...props, testID });
  };

const answered = <T>(answer: Answer<T>): Promise<T> =>
  "resolves" in answer
    ? Promise.resolve(answer.resolves)
    : Promise.reject(Object.assign(new Error(answer.rejectsWithCode), { code: answer.rejectsWithCode }));

export const google = {
  GoogleSignin: { configure: () => undefined, signIn: () => answered(googleAnswer) },
  GoogleSigninButton: Object.assign(nativeButton("google-sign-in-button"), {
    Size: { Wide: 1 },
    Color: { Dark: "dark", Light: "light" },
  }),
  statusCodes: { SIGN_IN_CANCELLED: "SIGN_IN_CANCELLED" },
  isSuccessResponse: (response: GoogleResponse) => response.type === "success",
  isErrorWithCode: (error: unknown) => typeof error === "object" && error !== null && "code" in error,
};

export const apple = {
  AppleAuthenticationScope: { FULL_NAME: 0 },
  AppleAuthenticationButtonType: { SIGN_IN: 0 },
  AppleAuthenticationButtonStyle: { WHITE: 0, BLACK: 2 },
  AppleAuthenticationButton: nativeButton("apple-sign-in-button"),
  isAvailableAsync: async () => true,
  signInAsync: () => answered(appleAnswer),
};

export const standIn = {
  googleAnswers: (answer: Answer<GoogleResponse>) => {
    googleAnswer = answer;
  },
  appleAnswers: (answer: Answer<AppleCredential>) => {
    appleAnswer = answer;
  },
};
