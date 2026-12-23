import { createContext, useCallback, useRef, type RefObject } from "react";
import {
  Keyboard,
  type KeyboardEvent,
  type KeyboardMetrics,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type TextInputInstance,
} from "react-native";
import { scrollThatClearsKeyboard } from "./core";

const SCROLL_EVENT_THROTTLE_MS = 16;

type Field = RefObject<TextInputInstance | null>;

export const FieldFocusContext = createContext<(field: Field, focused: boolean) => void>(() => {});

export const useKeyboardClearance = (scroll: RefObject<ScrollViewInstance | null>) => {
  const scrolledTo = useRef(0);
  const focusedField = useRef<Field>(undefined);

  const clearKeyboard = useCallback(
    (keyboard: KeyboardMetrics) =>
      focusedField.current?.current?.measureInWindow((_x, y, _width, height) => {
        const clear = scrollThatClearsKeyboard({ fieldBottom: y + height, keyboard, scrolledTo: scrolledTo.current });
        if (clear !== undefined) scroll.current?.scrollTo({ y: clear, animated: true });
      }),
    [scroll],
  );

  const onFieldFocusChange = useCallback(
    (field: Field, focused: boolean) => {
      if (!focused) {
        if (focusedField.current === field) focusedField.current = undefined;
        return;
      }
      focusedField.current = field;
      const keyboardAlreadyUp = Keyboard.metrics();
      if (keyboardAlreadyUp) clearKeyboard(keyboardAlreadyUp);
    },
    [clearKeyboard],
  );

  return {
    onFieldFocusChange,
    scrollProps: {
      scrollEventThrottle: SCROLL_EVENT_THROTTLE_MS,
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrolledTo.current = nativeEvent.contentOffset.y;
      },
      onKeyboardDidShow: ({ endCoordinates }: KeyboardEvent) => clearKeyboard(endCoordinates),
    },
  };
};
