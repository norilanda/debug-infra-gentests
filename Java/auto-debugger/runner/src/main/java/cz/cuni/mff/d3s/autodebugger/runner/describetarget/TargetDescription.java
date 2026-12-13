package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import java.util.List;
import java.util.Map;

/**
 * The method at a line of a source file, as {@code describe-target} prints it.
 *
 * @param signature  as the full run's {@code --method} takes it, e.g. {@code com.example.Outer$Inner.add(int,int)}
 * @param file       the {@code --file} path, unchanged
 * @param line       where the declaration starts, counted from 1
 * @param isStatic   not printed (the contract has no key for it), kept for the full run's {@code --static-method}
 * @param isVoid     not printed, kept for the full run's {@code --void-method}
 * @param typeNames  full type name to display name, only for types whose display name is shorter
 */
public record TargetDescription(
        String signature,
        String displayName,
        String file,
        int line,
        boolean isStatic,
        boolean isVoid,
        List<CapturableValue> capturable,
        Map<String, String> typeNames) {

    /**
     * An argument or field that can be recorded.
     *
     * @param captureKey as the full run's {@code --parameters} / {@code --fields} take it: {@code 0:int},
     *                   {@code int:value} or {@code static:int:count}
     * @param isStatic   {@code null} for arguments
     */
    public record CapturableValue(String captureKey, Kind kind, String name, String type, Boolean isStatic) {
    }

    public enum Kind {
        ARGUMENT("argument"),
        FIELD("field");

        public final String jsonName;

        Kind(String jsonName) {
            this.jsonName = jsonName;
        }
    }
}
