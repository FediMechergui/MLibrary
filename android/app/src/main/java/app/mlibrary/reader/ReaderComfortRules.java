package app.mlibrary.reader;

/** Keep Android 15's app-owned DND rule separate from earlier global filters. */
final class ReaderComfortRules {
    static int restoreFilter(int sdk, int previous, int current) {
        if (sdk >= 35) return 1; // ALL deactivates only our implicit rule.
        if (current != 4) return 0; // The user changed DND during the session.
        return previous >= 1 && previous <= 4 ? previous : 1;
    }
    static float brightness(double value) {
        return value < 0 ? -1f : (float) Math.max(0.1, Math.min(1, value));
    }
}
