export type Marked = { readonly markerId: string | undefined };

export const markerMatchOf = (audio: Marked, marker: Marked | undefined): "current" | "from-another-marker" | "unknown" => {
  if (!audio.markerId || (marker && !marker.markerId)) return "unknown";
  return audio.markerId === marker?.markerId ? "current" : "from-another-marker";
};
