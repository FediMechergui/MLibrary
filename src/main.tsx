import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/500.css";
import "@fontsource/noto-naskh-arabic/400.css";
import "@fontsource/noto-naskh-arabic/600.css";
import App from "./App";
import "./styles.css";
import "./reading-room.css";
import "./release.css";
import "./studio.css";
import "./backup.css";
import "./reader-update.css";
import "./experience.css";
import "./palettes.css";
import "./reading-comfort.css";
import "./catalogue.css";
import "./reader-controls.css";
import { openLibrary } from "./lib/device-library";
const root = ReactDOM.createRoot(document.getElementById("root")!);
void openLibrary().then(
  () => {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  },
  () => {
    // Never start a blank writable shelf or sync it over an unreadable one.
    const language = navigator.language.split("-")[0];
    const [message, retry] =
      language === "fr"
        ? [
            "Impossible d’ouvrir votre bibliothèque. Vérifiez l’espace disponible. N’effacez pas les données de l’application.",
            "Réessayer",
          ]
        : language === "ar"
          ? [
              "تعذّر فتح مكتبتك. تحقّق من مساحة التخزين ولا تمسح بيانات التطبيق.",
              "إعادة المحاولة",
            ]
          : [
              "Your library couldn’t open. Check free space and try again. Keep your app data intact.",
              "Retry",
            ];
    root.render(
      <main dir="auto" style={{ padding: "12vh 8vw" }}>
        <p role="alert">{message}</p>
        <button className="button primary" onClick={() => location.reload()}>
          {retry}
        </button>
      </main>,
    );
  },
);
if (
  "serviceWorker" in navigator &&
  import.meta.env.PROD &&
  !window.Capacitor?.isNativePlatform()
)
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(() => {}),
  );
