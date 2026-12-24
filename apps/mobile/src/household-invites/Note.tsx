import { useTranslation } from "react-i18next";
import { Notice } from "../ui/Surfaces";
import { noteIsAProblem, type InviteNote } from "./inviting";

export const Note = ({ note }: { readonly note: InviteNote | undefined }) => {
  const { t } = useTranslation();
  return note ? <Notice tone={noteIsAProblem(note) ? "error" : "info"} message={t(note)} /> : null;
};
