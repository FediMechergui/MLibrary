import { useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import {
  ArrowLeft,
  ArrowRight,
  ArrowsLeftRight,
  CaretUp,
} from "@phosphor-icons/react";
import type { Language, Progress } from "../types";
import { translator } from "../lib/i18n";
import { readerActivityEpoch, readerCanInteract } from "../lib/reader-activity";

type Direction = "ltr" | "rtl";
const copy = {
  en: {
    order: "Page direction",
    auto: "Auto",
    ltr: "Left to right",
    rtl: "Right to left",
    seek: "Go to page",
    location: "Reading position",
  },
  fr: {
    order: "Sens de lecture",
    auto: "Auto",
    ltr: "Vers la droite",
    rtl: "Vers la gauche",
    seek: "Aller à la page",
    location: "Position de lecture",
  },
  ar: {
    order: "اتجاه تقليب الصفحات",
    auto: "تلقائي",
    ltr: "من اليسار لليمين",
    rtl: "من اليمين لليسار",
    seek: "انتقل إلى الصفحة",
    location: "موضع القراءة",
  },
};
const icons = { auto: ArrowsLeftRight, ltr: ArrowRight, rtl: ArrowLeft };
export function PageDirectionSetting({
  language,
  value,
  detected,
  onChange,
}: {
  language: Language;
  value?: Direction;
  detected: Direction;
  onChange: (direction?: Direction) => void;
}) {
  const labels = copy[language];
  return (
    <section className="page-order">
      <h3 className="setting-label">
        {labels.order}
        <span>{labels[detected]}</span>
      </h3>
      <div
        className="segmented reader-choices"
        role="group"
        aria-label={labels.order}
      >
        {(["auto", "ltr", "rtl"] as const).map((item) => {
          const Icon = icons[item];
          const selected = (value ?? "auto") === item;
          return (
            <button
              key={item}
              className={selected ? "selected" : ""}
              aria-pressed={selected}
              onClick={() => onChange(item === "auto" ? undefined : item)}
            >
              <Icon size={19} aria-hidden="true" />
              {labels[item]}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ReaderProgress({
  position,
  language,
  direction,
  canSeek,
  unavailable,
  openContents,
  go,
}: {
  position: Progress;
  language: Language;
  direction: Direction;
  canSeek: boolean;
  unavailable?: string;
  openContents: () => void;
  go: (index: number) => void;
}) {
  const t = translator(language);
  const labels = copy[language];
  const [draft, setDraft] = useState<number>();
  const epoch = useRef<number | undefined>(undefined);
  const index = draft ?? position.position;
  const max = Math.max(1, position.total - 1);
  const percent = draft === undefined ? position.percent : (100 * index) / max;
  const pageText =
    t("page") + " " + (index + 1) + " " + t("of") + " " + position.total;
  return (
    <div className="reader-position">
      <button
        type="button"
        className="page-indicator"
        dir={language === "ar" ? "rtl" : "ltr"}
        aria-label={[
          labels.location,
          unavailable || pageText,
          position.chapterTitle,
          !unavailable && Math.round(percent) + "%",
          t("contents"),
        ]
          .filter(Boolean)
          .join(", ")}
        title={t("contents")}
        onClick={openContents}
      >
        <span>{unavailable || pageText}</span>
        {!unavailable && (
          <small>
            {position.chapterTitle && <bdi>{position.chapterTitle}</bdi>}
            <bdi dir="ltr">{Math.round(percent)}%</bdi>
          </small>
        )}
        <CaretUp size={13} aria-hidden="true" />
      </button>
      {canSeek && position.total > 1 ? (
        <Slider.Root
          className="reader-seek"
          dir={direction}
          min={0}
          max={max}
          step={1}
          value={[index]}
          onPointerDownCapture={() => {
            epoch.current = readerActivityEpoch();
          }}
          onPointerCancel={() => {
            setDraft(undefined);
            epoch.current = -1;
          }}
          onLostPointerCapture={() => {
            setDraft(undefined);
            epoch.current = undefined;
          }}
          onValueChange={([next]) => setDraft(next)}
          onValueCommit={([next]) => {
            setDraft(undefined);
            const started = epoch.current;
            epoch.current = undefined;
            if (readerCanInteract(started) && next !== position.position)
              go(next);
          }}
        >
          <Slider.Track className="reader-progress-line">
            <Slider.Range asChild>
              <i />
            </Slider.Range>
          </Slider.Track>
          <Slider.Thumb
            className="reader-seek-handle"
            aria-label={labels.seek}
            aria-valuetext={pageText}
          />
        </Slider.Root>
      ) : (
        <div className="reader-static-progress">
          <div className="reader-progress-line">
            <i style={{ width: percent + "%" }} />
          </div>
        </div>
      )}
    </div>
  );
}
