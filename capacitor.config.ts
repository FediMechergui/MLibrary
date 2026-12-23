import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "app.mlibrary.reader",
  appName: "MLibrary",
  webDir: "dist",
  // Native calls carry private book chunks, quotes and reading positions.
  loggingBehavior: "none",
  android: { allowMixedContent: false },
  server: { androidScheme: "https" },
};
export default config;
