import { createContext, useCallback, useRef, type RefObject } from "react";
import type {
  KeyboardEvent,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollViewInstance,
  TextInputInstance,
} from "react-native";
import { scrollThatClearsKeyboard } from "./core";

const SCROLL_EVENT_THROTTLE_MS = 16;

type Field = RefObject<TextInputInstance | null>;

export const FieldFocusContext = createContext<(field: Field, focused: boolean) => void>(() => {});

export const useKeyboardClearance = (scroll: RefObject<ScrollViewInstance | null>) => {
  const scrolledTo = useRef(0);
  const focusedField = useRef<Field>(undefined);

  const onFieldFocus = useCallback((field: Field, focused: boolean) => {
    if (focused) focusedField.current = field;
    else if (focusedField.current === field) focusedField.current = undefined;
  }, []);

  const clearKeyboard = ({ endCoordinates }: KeyboardEvent) =>
    focusedField.current?.current?.measureInWindow((_x, y, _width, height) => {
      const clear = scrollThatClearsKeyboard({
        fieldBottom: y + height,
        keyboard: endCoordinates,
        scrolledTo: scrolledTo.current,
      });
      if (clear !== undefined) scroll.current?.scrollTo({ y: clear, animated: true });
    });

  return {
    onFieldFocus,
    scrollProps: {
      scrollEventThrottle: SCROLL_EVENT_THROTTLE_MS,
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        scrolledTo.current = nativeEvent.contentOffset.y;
      },
      onKeyboardDidShow: clearKeyboard,
    },
  };
};
