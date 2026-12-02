package app.mlibrary.reader;
import org.junit.Test;
import static org.junit.Assert.*;

public class ReaderComfortRulesTest {
    @Test public void legacyFocusRestoresPreviousPolicyButRespectsUserChanges() {
        assertEquals(2, ReaderComfortRules.restoreFilter(34, 2, 4));
        assertEquals(1, ReaderComfortRules.restoreFilter(26, 1, 4));
        assertEquals(0, ReaderComfortRules.restoreFilter(34, 1, 3));
        assertEquals(0, ReaderComfortRules.restoreFilter(34, 2, 1));
    }
    @Test public void modernFocusDeactivatesItsOwnRuleRatherThanRestoringGlobalPolicy() {
        assertEquals(1, ReaderComfortRules.restoreFilter(35, 3, 3));
        assertEquals(1, ReaderComfortRules.restoreFilter(36, 2, 4));
    }
    @Test public void brightnessKeepsASafeMinimumAndSupportsSystemDefault() {
        assertEquals(-1f, ReaderComfortRules.brightness(-1), 0);
        assertEquals(.1f, ReaderComfortRules.brightness(0), .001);
        assertEquals(.6f, ReaderComfortRules.brightness(.6), .001);
        assertEquals(1f, ReaderComfortRules.brightness(2), 0);
    }
}
