import { BellSlash, Sun } from "@phosphor-icons/react";
import type { AppState } from "../types";
import { comfortText } from "../lib/comfort-i18n";
import type { useReaderComfort } from "../lib/use-reader-comfort";
import { HabitSummary } from "./ReadingHabits";
export function ReaderComfort({
  state,
  comfort,
  onBrightness,
  onKeepAwake,
}: {
  state: AppState;
  comfort: ReturnType<typeof useReaderComfort>;
  onBrightness: (value: number) => void;
  onKeepAwake: (value: boolean) => void;
}) {
  const t = comfortText(state.language),
    value = state.settings.brightness ?? -1;
  return (
    <section className="reader-comfort" aria-label={t.title}>
      <h3>{t.title}</h3>
      <div className="comfort-toggle">
        <div>
          <Sun size={20} />
          <strong>{t.awake}</strong>
        </div>
        <button
          type="button"
          role="switch"
          aria-label={t.awake}
          className={`comfort-switch ${state.settings.keepAwake !== false ? "is-on" : ""}`}
          aria-checked={state.settings.keepAwake !== false}
          onClick={() => onKeepAwake(state.settings.keepAwake === false)}
        >
          <span />
        </button>
      </div>
      <p className="panel-note">{t.awakeHint}</p>
      <div className="comfort-toggle">
        <div>
          <BellSlash size={20} />
          <strong>{t.dnd}</strong>
        </div>
        <button
          type="button"
          className={`comfort-switch ${comfort.status.enabled ? "is-on" : ""}`}
          role="switch"
          aria-label={t.dnd}
          aria-checked={comfort.status.enabled}
          disabled={!comfort.native || comfort.busy}
          onClick={() => void comfort.toggle()}
        >
          <span />
        </button>
      </div>
      <p className="panel-note">{comfort.native ? t.quiet : t.web}</p>
      {comfort.native && !comfort.status.permission && (
        <>
          <button
            className="text-button"
            disabled={comfort.busy}
            onClick={() => void comfort.toggle()}
          >
            {t.grant}
          </button>
          <p className="panel-note">{t.permission}</p>
        </>
      )}
      {comfort.status.enabled && !comfort.status.active && (
        <p className="panel-note">{t.paused}</p>
      )}
      <label className="setting-label" htmlFor="reading-brightness">
        <span>
          <Sun size={18} /> {t.brightness}
        </span>
        <strong>{value < 0 ? "Auto" : `${value}%`}</strong>
      </label>
      <input
        id="reading-brightness"
        type="range"
        min="10"
        max="100"
        step="5"
        value={value < 0 ? 70 : value}
        onChange={(event) => onBrightness(Number(event.target.value))}
      />
      <button
        className="text-button"
        aria-pressed={value < 0}
        onClick={() => onBrightness(-1)}
      >
        {t.system}
      </button>
      <p className="panel-note">{comfort.native ? t.restored : t.dim}</p>
      {comfort.failed && <p role="alert">{t.error}</p>}
      <HabitSummary state={state} />
    </section>
  );
}
