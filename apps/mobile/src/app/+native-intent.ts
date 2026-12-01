import { outsideLinks } from "../recording/outside-links";

export const redirectSystemPath = ({ path }: { readonly path: string }) => (outsideLinks.areFollowed() ? path : null);
