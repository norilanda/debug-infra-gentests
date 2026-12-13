package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import lombok.Getter;

/** Why there is no method to record at the line; printed as the contract's error document with exit code 1. */
@Getter
public class NoRecordableTargetException extends Exception {

    public enum Kind {
        NO_TARGET("noTarget"),
        UNSUPPORTED("unsupported"),
        UNRESOLVED("unresolved");

        public final String jsonName;

        Kind(String jsonName) {
            this.jsonName = jsonName;
        }
    }

    static final String UNRESOLVED_TYPE_HINT = "Add the source folder or the jar that has it to the source folders"
            + " or the classpath of the recording configuration.";

    private final Kind kind;

    /** @param message shown to the user, so it says what to do */
    public NoRecordableTargetException(Kind kind, String message) {
        super(message);
        this.kind = kind;
    }
}
