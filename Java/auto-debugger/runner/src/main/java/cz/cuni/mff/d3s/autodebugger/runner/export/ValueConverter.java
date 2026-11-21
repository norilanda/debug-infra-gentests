package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ObjectSnapshot;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ValueMarker;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Converts the values the collector recorded into the contract's value kinds (value.schema.json). */
@Slf4j
public final class ValueConverter {

    /** Integers beyond this don't survive a JSON parser that reads numbers as doubles (JavaScript's), so they're strings. */
    static final long MAX_SAFE_INTEGER = (1L << 53) - 1;

    /** Type name used when neither the declared type nor the value says more. */
    static final String UNKNOWN_TYPE = "java.lang.Object";

    /** Value kinds of the contract (value.schema.json). {@code array} and {@code ref} are never written by the Java backend. */
    private static final class ValueKind {
        static final String PRIMITIVE = "primitive";
        static final String STRING = "string";
        static final String NULL = "null";
        static final String OBJECT = "object";
        static final String TEXT = "text";
        static final String CYCLE = "cycle";
        static final String TRUNCATED = "truncated";
        static final String SKIPPED = "skipped";

        private ValueKind() {}
    }

    // Markers and keys of the collector's object JSON
    private static final String REF_PREFIX = "$ref:";
    private static final String CYCLE_PREFIX = "$cycle:";
    private static final String ID_KEY = "$id";
    private static final String VALUE_KEY = "$value";
    private static final String FIELD_TYPES_KEY = "$fieldTypes";

    private static final JsonNodeFactory NODES = JsonNodeFactory.instance;

    private ValueConverter() {}

    /**
     * Converts the values of one entry or exit event into a snapshot: captureId (as a decimal string) → value.
     *
     * <p>Every captured identifier gets a key, in {@code captured} order; a value the event doesn't have is written
     * as {@code skipped}. Values under a slot id that isn't captured are left out. E.g. with captured
     * {@code 1: arg0 String, 2: arg1 int} and values {@code {1: "ab"}}:
     * {@code {"1": {"kind":"string", ..., "value":"ab"}, "2": {"kind":"skipped","type":"int"}}}.
     *
     * @param valuesBySlotId the event's values, keyed by slot id (= captureId)
     * @param captured       the captured identifiers of the run, as in run.json
     */
    public static ObjectNode convertSnapshot(Map<Integer, Object> valuesBySlotId, List<CapturedIdentifiers.Captured> captured) {
        ObjectNode snapshot = NODES.objectNode();

        for (CapturedIdentifiers.Captured c : captured) {
            String key = Integer.toString(c.captureId());
            
            if (!valuesBySlotId.containsKey(c.captureId())) {
                snapshot.set(key, marker(ValueKind.SKIPPED, typeOrUnknown(c.type())));
                continue;
            }
            snapshot.set(key, convertValue(valuesBySlotId.get(c.captureId()), c.type()));
        }
        return snapshot;
    }

    /** Converts one top-level value: the value of one captured argument or field. */
    static ObjectNode convertValue(Object value, String declaredType) {
        String type = typeOrUnknown(declaredType);

        if (value instanceof ValueMarker marker) {
            return switch (marker) {
                case NULL -> marker(ValueKind.NULL, type);
                case SKIPPED -> marker(ValueKind.SKIPPED, type);
                case TRUNCATED -> marker(ValueKind.TRUNCATED, type);
            };
        }
        if (value == null) {
            // The collector writes ValueMarker.NULL for null, so a Java null here means the value is missing
            return marker(ValueKind.SKIPPED, type);
        }
        if (value instanceof String s) {
            return stringValue(s);
        }
        return convertPrimitiveOrObject(value, type);
    }

    /** A value inside an object snapshot. */
    private static ObjectNode convertNested(Object value, String declaredType) {
        String type = typeOrUnknown(declaredType);
        if (value == null) {
            return marker(ValueKind.NULL, type);
        }
        if (value instanceof String s) {
            // "$ref:com.example.Node" (cut off by the depth limit) → {"kind":"truncated","type":"com.example.Node"}
            if (s.startsWith(REF_PREFIX)) {
                return marker(ValueKind.TRUNCATED, s.substring(REF_PREFIX.length()));
            }
            // "$cycle:2" (back to the enclosing object with $id 2) → {"kind":"cycle","type":<field type>,"id":2}
            if (s.startsWith(CYCLE_PREFIX)) {
                ObjectNode cycle = marker(ValueKind.CYCLE, type);
                cycle.put("id", Long.parseLong(s.substring(CYCLE_PREFIX.length())));
                return cycle;
            }

            // Character grade = 'A' arrives as "A" → a primitive, not a string
            boolean isCharacterField = "char".equals(type) || "java.lang.Character".equals(type);
            return isCharacterField ? primitive(type, s) : stringValue(s);
        }
        return convertPrimitiveOrObject(value, type);
    }

    /** Numbers, booleans, characters and object snapshots, which read the same at the top level and inside objects. */
    private static ObjectNode convertPrimitiveOrObject(Object value, String type) {
        if (value instanceof Number || value instanceof Boolean || value instanceof Character) {
            return primitive(type, value);
        }
        if (value instanceof ObjectSnapshot snapshot) {
            return objectValue(snapshot);
        }
        log.warn("Value of unsupported class {} written as skipped", value.getClass().getName());
        return marker(ValueKind.SKIPPED, type);
    }

    /** An object snapshot: {@code text} if the collector recorded it through toString(), else {@code object}. */
    private static ObjectNode objectValue(ObjectSnapshot snapshot) {
        Map<String, Object> raw = snapshot.getFields();
        if (raw.containsKey(VALUE_KEY)) {
            return objectRecordedAsText(snapshot);
        }
        Object rawId = raw.get(ID_KEY);

        ObjectNode object = NODES.objectNode();
        object.put("kind", ValueKind.OBJECT);
        object.put("type", snapshot.getClassName());
        if (rawId instanceof Number n) {
            object.put("id", n.longValue());
        }

        // Keep only the object's own fields: the parsed map also holds the collector's keys, which start with $.
        // E.g. Point{x, label} arrives as keys [$id, x, label, $fieldTypes] → field names [x, label]
        List<String> fieldNames = new ArrayList<>();
        for (String name : raw.keySet()) {
            if (!name.startsWith("$")) {
                fieldNames.add(name);
            }
        }
        List<String> fieldTypes = parseFieldTypes(raw.get(FIELD_TYPES_KEY), fieldNames.size(), snapshot.getClassName());

        ObjectNode fields = object.putObject("fields");
        for (int i = 0; i < fieldNames.size(); i++) {
            Object fieldValue = raw.get(fieldNames.get(i));
            String fieldType = (fieldTypes != null) ? fieldTypes.get(i) : typeFromValue(fieldValue);
            fields.set(fieldNames.get(i), convertNested(fieldValue, fieldType));
        }
        return object;
    }

    /**
     * A JDK object (java.*, javax.*, ...: ArrayList, LocalDate), which the collector records through its toString(),
     * since its fields are often not accessible and mean nothing to the user:
     * <pre>
     *   collector:   {"$class":"java.util.ArrayList","$id":3,"$value":"[1, 2]"}
     *   trace.json:  {"kind":"text","type":"java.util.ArrayList","id":3,"text":"[1, 2]"}
     * </pre>
     */
    private static ObjectNode objectRecordedAsText(ObjectSnapshot snapshot) {
        Map<String, Object> raw = snapshot.getFields();
        ObjectNode text = NODES.objectNode();
        text.put("kind", ValueKind.TEXT);
        text.put("type", snapshot.getClassName());
        if (raw.get(ID_KEY) instanceof Number n) {
            text.put("id", n.longValue());
        }
        text.put("text", String.valueOf(raw.get(VALUE_KEY)));
        return text;
    }

    /** The declared field types in field order, or null if they're missing or don't match the fields. */
    private static List<String> parseFieldTypes(Object rawFieldTypes, int fieldCount, String className) {
        if (!(rawFieldTypes instanceof String s)) {
            return null;
        }
        List<String> types = s.isEmpty() ? List.of() : List.of(s.split(","));
        if (types.size() != fieldCount) {
            log.warn("{} has {} fields but {} field types; types are taken from the values", className, fieldCount, types.size());
            return null;
        }
        return types;
    }

    /** Best guess at a field's type when the declared one is unknown (no usable $fieldTypes), e.g. 7 → int, "t" → String. */
    private static String typeFromValue(Object value) {
        if (value instanceof Integer) {
            return "int";
        }
        if (value instanceof Long) {
            return "long";
        }
        if (value instanceof Double) {
            return "double";
        }
        if (value instanceof Boolean) {
            return "boolean";
        }
        if (value instanceof ObjectSnapshot snapshot) {
            return snapshot.getClassName();
        }
        if ((value instanceof String s) && !s.startsWith(REF_PREFIX) && !s.startsWith(CYCLE_PREFIX)) {
            return "java.lang.String";
        }
        return UNKNOWN_TYPE;
    }

    private static ObjectNode primitive(String type, Object value) {
        ObjectNode node = NODES.objectNode();
        node.put("kind", ValueKind.PRIMITIVE);
        node.put("type", type);

        if (value instanceof Boolean b) {
            node.put("value", b);
        } else if (value instanceof Character c) {
            node.put("value", c.toString());
        } else if (value instanceof String s) {
            node.put("value", s);
        } else if ((value instanceof Double) || (value instanceof Float)
                || ("float".equals(type) || "double".equals(type))) {
            // The type check catches a whole-number float or double inside an object JSON, which may be parsed as Integer or Long
            // (e.g. a double field written as 2 → 2.0)
            putFloatingPoint(node, (Number) value);
        } else {
            long v = ((Number) value).longValue();
            // E.g. 9007199254740993L → "9007199254740993".
            // Not Math.abs: it overflows for Long.MIN_VALUE
            if ((v > MAX_SAFE_INTEGER) || (v < -MAX_SAFE_INTEGER)) {
                node.put("value", Long.toString(v));
            } else {
                node.put("value", v);
            }
        }
        return node;
    }

    private static void putFloatingPoint(ObjectNode node, Number value) {
        // Float through its decimal string, so 0.1f is written as 0.1 and not 0.10000000149011612
        double d = (value instanceof Float f) ? Double.parseDouble(Float.toString(f)) : value.doubleValue();
        if (Double.isNaN(d) || Double.isInfinite(d)) {
            node.put("value", Double.toString(d));   // "NaN", "Infinity", "-Infinity"
        } else {
            node.put("value", d);
        }
    }

    private static ObjectNode stringValue(String s) {
        ObjectNode node = NODES.objectNode();
        node.put("kind", ValueKind.STRING);
        node.put("type", "java.lang.String");
        node.put("value", s);
        return node;
    }

    /** A value of a kind that has only {@code kind} and {@code type}: null, skipped, truncated (and cycle before its id). */
    private static ObjectNode marker(String kind, String type) {
        ObjectNode node = NODES.objectNode();
        node.put("kind", kind);
        node.put("type", type);
        return node;
    }

    private static String typeOrUnknown(String type) {
        return ((type == null) || type.isBlank()) ? UNKNOWN_TYPE : type;
    }
}
