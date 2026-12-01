import { Check } from "@phosphor-icons/react";
import type { AppPalette, AppState, Language } from "../types";

const labels = {
  en: {
    appearance: "App palette",
    burgundy: "Burgundy",
    forest: "Forest",
    toggle: "Burgundy palette",
    switchTo: "Switch to",
    hint: "Original burgundy and rose, or forest and ivory.",
  },
  fr: {
    appearance: "Couleurs de l’application",
    burgundy: "Bordeaux",
    forest: "Forêt",
    toggle: "Palette bordeaux",
    switchTo: "Passer à",
    hint: "Bordeaux et rose d’origine, ou vert forêt et ivoire.",
  },
  ar: {
    appearance: "ألوان التطبيق",
    burgundy: "عنّابي",
    forest: "غابة",
    toggle: "اللوحة العنّابية",
    switchTo: "التبديل إلى",
    hint: "العنّابي والوردي الأصليان، أو الأخضر الغابي والعاجي.",
  },
};
export function PaletteToggle({
  value = "forest",
  language,
  onChange,
}: {
  value?: AppPalette;
  language: Language;
  onChange: (value: AppPalette) => void;
}) {
  const text = labels[language];
  const next = value === "burgundy" ? "forest" : "burgundy";
  return (
    <button
      type="button"
      className="palette-toggle"
      role="switch"
      aria-checked={value === "burgundy"}
      aria-label={text.toggle}
      title={`${text.switchTo} ${text[next]}`}
      onClick={() => onChange(next)}
    >
      <span className="palette-swatches" aria-hidden="true">
        {(["burgundy", "forest"] as const).map((palette) => (
          <span
            key={palette}
            className={`palette-swatch ${palette} ${value === palette ? "selected" : ""}`}
          >
            {value === palette && <Check size={13} weight="bold" />}
          </span>
        ))}
      </span>
      <span className="palette-name" aria-hidden="true">
        {text[value]}
      </span>
    </button>
  );
}
export function PaletteSetting({
  state,
  update,
}: {
  state: AppState;
  update: (fn: (s: AppState) => AppState) => void;
}) {
  const text = labels[state.language];
  return (
    <fieldset className="palette-setting">
      <legend>{text.appearance}</legend>
      <PaletteToggle
        value={state.preferences.palette}
        language={state.language}
        onChange={(palette) =>
          update((s) => ({ ...s, preferences: { ...s.preferences, palette } }))
        }
      />
      <p>{text.hint}</p>
    </fieldset>
  );
}
