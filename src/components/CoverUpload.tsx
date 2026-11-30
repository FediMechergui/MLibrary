import { useEffect, useRef, useState } from "react";
import type { Language } from "../types";
import {
  decodeCover,
  renderCover,
  type DecodedCover,
} from "../lib/cover-upload";
const labels = {
  en: {
    upload: "Upload a cover",
    hint: "JPEG, PNG, WebP, GIF, AVIF, SVG, BMP, HEIC or TIFF · up to 20 MB. Animated images use a still frame.",
    loading: "Opening image…",
    error:
      "This image could not be opened. Choose a complete image under 20 MB and 40 megapixels.",
    fit: "Fit whole image",
    crop: "Crop to cover",
    zoom: "Cover zoom",
    horizontal: "Horizontal position",
    vertical: "Vertical position",
    use: "Use this cover",
    cancel: "Cancel image",
  },
  fr: {
    upload: "Importer une couverture",
    hint: "JPEG, PNG, WebP, GIF, AVIF, SVG, BMP, HEIC ou TIFF · 20 Mo maximum. Les animations deviennent une image fixe.",
    loading: "Ouverture de l’image…",
    error:
      "Impossible d’ouvrir cette image. Choisissez une image complète de moins de 20 Mo et 40 mégapixels.",
    fit: "Image entière",
    crop: "Recadrer",
    zoom: "Zoom de couverture",
    horizontal: "Position horizontale",
    vertical: "Position verticale",
    use: "Utiliser cette couverture",
    cancel: "Annuler l’image",
  },
  ar: {
    upload: "رفع غلاف",
    hint: "JPEG وPNG وWebP وGIF وAVIF وSVG وBMP وHEIC وTIFF · حتى 20 ميغابايت. تُستخدم لقطة ثابتة للصور المتحركة.",
    loading: "جارٍ فتح الصورة…",
    error:
      "تعذّر فتح الصورة. اختر صورة كاملة بحجم أقل من 20 ميغابايت و40 ميغابكسل.",
    fit: "الصورة كاملة",
    crop: "قص الغلاف",
    zoom: "تكبير الغلاف",
    horizontal: "الموضع الأفقي",
    vertical: "الموضع العمودي",
    use: "استخدام الغلاف",
    cancel: "إلغاء الصورة",
  },
};
export function CoverUpload({
  language,
  onChange,
}: {
  language: Language;
  onChange: (value: string) => void;
}) {
  const t = labels[language],
    input = useRef<HTMLInputElement>(null),
    active = useRef<DecodedCover | null>(null),
    sequence = useRef(0);
  const [image, setImage] = useState<DecodedCover | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const [fit, setFit] = useState(false),
    [zoom, setZoom] = useState(1),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5),
    [preview, setPreview] = useState("");
  useEffect(
    () => () => {
      sequence.current++;
      active.current?.close();
    },
    [],
  );
  useEffect(() => {
    if (!image) {
      setPreview("");
      return;
    }
    try {
      setPreview(renderCover(image, fit, zoom, x, y));
      setError(false);
    } catch {
      setPreview("");
      setError(true);
    }
  }, [image, fit, zoom, x, y]);
  const clear = () => {
    sequence.current++;
    active.current?.close();
    active.current = null;
    setImage(null);
    setBusy(false);
  };
  return (
    <div className="cover-upload">
      <input
        ref={input}
        type="file"
        hidden
        aria-label={t.upload}
        accept="image/*,.heic,.heif,.tif,.tiff"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          const request = ++sequence.current;
          setBusy(true);
          setError(false);
          try {
            const decoded = await decodeCover(file);
            if (request !== sequence.current) {
              decoded.close();
              return;
            }
            active.current?.close();
            active.current = decoded;
            setImage(decoded);
            setFit(false);
            setZoom(1);
            setX(0.5);
            setY(0.5);
          } catch {
            if (request === sequence.current) setError(true);
          } finally {
            if (request === sequence.current) setBusy(false);
          }
        }}
      />
      <button
        className="button secondary"
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
      >
        {busy ? t.loading : t.upload}
      </button>
      <small>{t.hint}</small>
      {error && <p role="alert">{t.error}</p>}
      {image && (
        <div className="cover-crop">
          {preview && <img src={preview} alt={t.crop} />}
          <label>
            <select
              aria-label={t.crop}
              value={fit ? "fit" : "crop"}
              onChange={(e) => setFit(e.target.value === "fit")}
            >
              <option value="crop">{t.crop}</option>
              <option value="fit">{t.fit}</option>
            </select>
          </label>
          {!fit && (
            <>
              {[
                [t.zoom, zoom, setZoom, 1, 3],
                [t.horizontal, x, setX, 0, 1],
                [t.vertical, y, setY, 0, 1],
              ].map(([label, value, setter, min, max]) => (
                <label key={String(label)}>
                  {String(label)}
                  <input
                    type="range"
                    min={Number(min)}
                    max={Number(max)}
                    step="0.01"
                    value={Number(value)}
                    onChange={(e) =>
                      (setter as (n: number) => void)(Number(e.target.value))
                    }
                  />
                </label>
              ))}
            </>
          )}
          <div className="editor-actions">
            <button type="button" className="button secondary" onClick={clear}>
              {t.cancel}
            </button>
            <button
              type="button"
              className="button primary"
              disabled={!preview || busy}
              onClick={() => {
                onChange(preview);
                clear();
              }}
            >
              {t.use}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
