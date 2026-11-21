package cz.cuni.mff.d3s.autodebugger.runner.export;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ObjectSnapshot;
import cz.cuni.mff.d3s.autodebugger.model.common.trace.ValueMarker;
import cz.cuni.mff.d3s.autodebugger.runner.export.CapturedIdentifiers.Captured;
import cz.cuni.mff.d3s.autodebugger.runner.export.CapturedIdentifiers.Kind;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

class ValueConverterTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** Parses the expected value, so tests compare whole JSON values written in readable form. */
    private static JsonNode json(String text) {
        try {
            return MAPPER.readTree(text.replace('\'', '"'));
        } catch (Exception e) {
            throw new IllegalArgumentException(text, e);
        }
    }

    private static JsonNode converted(Object value, String declaredType) {
        return readBack(ValueConverter.convertValue(value, declaredType));
    }

    private static JsonNode convertedSnapshot(Map<Integer, Object> values, List<Captured> captured) {
        return readBack(ValueConverter.convertSnapshot(values, captured));
    }

    private static JsonNode readBack(JsonNode node) {
        try {
            return MAPPER.readTree(MAPPER.writeValueAsString(node));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** An object as the collector writes it, parsed the way the collector's reader parses it. */
    private static ObjectSnapshot object(String collectorJson) {
        return ObjectSnapshot.fromJson(collectorJson.replace('\'', '"'));
    }

    // --- Top-level values ---

    @Test
    void integersArePrimitivesWithTheDeclaredType() {
        assertEquals(json("{'kind':'primitive','type':'int','value':5}"), converted(5, "int"));
        assertEquals(json("{'kind':'primitive','type':'short','value':-3}"), converted((short) -3, "short"));
        assertEquals(json("{'kind':'primitive','type':'long','value':9007199254740991}"),
                converted(ValueConverter.MAX_SAFE_INTEGER, "long"));
    }

    @Test
    void longsBeyondTheSafeIntegerRangeAreStrings() {
        assertEquals(json("{'kind':'primitive','type':'long','value':'9007199254740992'}"),
                converted(ValueConverter.MAX_SAFE_INTEGER + 1, "long"));
        assertEquals(json("{'kind':'primitive','type':'long','value':'-9223372036854775808'}"),
                converted(Long.MIN_VALUE, "long"));
    }

    @Test
    void floatingPointValuesAreNumbersAndNonFiniteOnesAreStrings() {
        assertEquals(json("{'kind':'primitive','type':'double','value':2.5}"), converted(2.5, "double"));
        assertEquals(json("{'kind':'primitive','type':'float','value':0.1}"), converted(0.1f, "float"));
        assertEquals(json("{'kind':'primitive','type':'double','value':'NaN'}"), converted(Double.NaN, "double"));
        assertEquals(json("{'kind':'primitive','type':'float','value':'-Infinity'}"),
                converted(Float.NEGATIVE_INFINITY, "float"));
    }

    @Test
    void booleansAndCharactersArePrimitives() {
        assertEquals(json("{'kind':'primitive','type':'boolean','value':true}"), converted(true, "boolean"));
        assertEquals(json("{'kind':'primitive','type':'char','value':'x'}"), converted('x', "char"));
    }

    @Test
    void stringsAreStrings() {
        assertEquals(json("{'kind':'string','type':'java.lang.String','value':'a b'}"),
                converted("a b", "java.lang.String"));
    }

    @Test
    void markersBecomeTheirKindsWithTheDeclaredType() {
        assertEquals(json("{'kind':'null','type':'java.lang.String'}"),
                converted(ValueMarker.NULL, "java.lang.String"));
        assertEquals(json("{'kind':'skipped','type':'com.example.Big'}"),
                converted(ValueMarker.SKIPPED, "com.example.Big"));
        assertEquals(json("{'kind':'truncated','type':'com.example.Big'}"),
                converted(ValueMarker.TRUNCATED, "com.example.Big"));
    }

    // --- Objects ---

    @Test
    void objectFieldsGetTheirDeclaredTypesAndDollarKeysAreDropped() {
        ObjectSnapshot point = object("{'$class':'com.example.Point','$id':0,'x':3,'scale':2.0,'visible':true,"
                + "'label':'p','$fieldTypes':'int,double,boolean,java.lang.String'}");

        assertEquals(json("{'kind':'object','type':'com.example.Point','id':0,'fields':{"
                        + "'x':{'kind':'primitive','type':'int','value':3},"
                        + "'scale':{'kind':'primitive','type':'double','value':2.0},"
                        + "'visible':{'kind':'primitive','type':'boolean','value':true},"
                        + "'label':{'kind':'string','type':'java.lang.String','value':'p'}}}"),
                converted(point, "com.example.Shape"));
    }

    @Test
    void characterFieldIsAPrimitiveAndObjectFieldHoldingTextIsAString() {
        // How the collector writes a Character field and an Object field: both as a quoted string
        ObjectSnapshot grade = object("{'$class':'com.example.Grade','$id':0,'letter':'A','note':'B',"
                + "'$fieldTypes':'java.lang.Character,java.lang.Object'}");

        JsonNode fields = converted(grade, "com.example.Grade").get("fields");

        assertEquals(json("{'kind':'primitive','type':'java.lang.Character','value':'A'}"), fields.get("letter"));
        assertEquals(json("{'kind':'string','type':'java.lang.String','value':'B'}"), fields.get("note"));
    }

    @Test
    void wholeNumberInADoubleFieldIsWrittenAsAFloatingPointNumber() {
        ObjectSnapshot box = object("{'$class':'com.example.Box','$id':0,'weight':2,'$fieldTypes':'double'}");

        JsonNode weight = converted(box, "com.example.Box").get("fields").get("weight");

        assertEquals("double", weight.get("type").asText());
        assertTrue(weight.get("value").isDouble());
        assertEquals(2.0, weight.get("value").asDouble());
    }

    @Test
    void nestedNullRefAndCycleBecomeNullTruncatedAndCycle() {
        ObjectSnapshot node = object("{'$class':'com.example.Node','$id':0,'next':null,"
                + "'child':{'$class':'com.example.Node','$id':1,'parent':'$cycle:0','deep':'$ref:com.example.Node',"
                + "'$fieldTypes':'com.example.Node,com.example.Node'},"
                + "'$fieldTypes':'com.example.Node,com.example.Node'}");

        assertEquals(json("{'kind':'object','type':'com.example.Node','id':0,'fields':{"
                        + "'next':{'kind':'null','type':'com.example.Node'},"
                        + "'child':{'kind':'object','type':'com.example.Node','id':1,'fields':{"
                        + "  'parent':{'kind':'cycle','type':'com.example.Node','id':0},"
                        + "  'deep':{'kind':'truncated','type':'com.example.Node'}}}}}"),
                converted(node, "com.example.Node"));
    }

    @Test
    void jdkObjectsRecordedThroughToStringAreText() {
        ObjectSnapshot list = object("{'$class':'java.util.ArrayList','$id':0,'$value':'[1, 2]'}");

        assertEquals(json("{'kind':'text','type':'java.util.ArrayList','id':0,'text':'[1, 2]'}"),
                converted(list, "java.util.List"));
    }

    @Test
    void fieldTypesThatDontMatchTheFieldsFallBackToTypesFromTheValues() {
        ObjectSnapshot odd = object("{'$class':'com.example.Odd','$id':0,'n':7,'s':'t','$fieldTypes':'int'}");

        JsonNode fields = converted(odd, "com.example.Odd").get("fields");

        assertEquals("int", fields.get("n").get("type").asText());
        assertEquals("java.lang.String", fields.get("s").get("type").asText());
    }

    // --- Snapshots ---

    private static final List<Captured> TWO_OBJECT_ARGUMENTS = List.of(
            new Captured(1, Kind.ARGUMENT, "arg0", "com.example.Node"),
            new Captured(2, Kind.ARGUMENT, "arg1", "com.example.Node"));

    @Test
    void objectIdsAndCycleTargetsAreKeptAsTheCollectorNumberedThem() {
        // The collector numbers the objects of one event from 0 across its values: arg0 has ids 0 and 1, arg1 has id 2
        // and a cycle back to itself.
        Map<Integer, Object> values = new LinkedHashMap<>();
        values.put(1, object("{'$class':'com.example.Node','$id':0,'next':{'$class':'com.example.Node','$id':1,"
                + "'$fieldTypes':''},'$fieldTypes':'com.example.Node'}"));
        values.put(2, object("{'$class':'com.example.Node','$id':2,'next':'$cycle:2','$fieldTypes':'com.example.Node'}"));

        JsonNode snapshot = convertedSnapshot(values, TWO_OBJECT_ARGUMENTS);

        assertEquals(0, snapshot.get("1").get("id").asInt());
        assertEquals(1, snapshot.get("1").get("fields").get("next").get("id").asInt());
        assertEquals(2, snapshot.get("2").get("id").asInt());
        assertEquals(json("{'kind':'cycle','type':'com.example.Node','id':2}"), snapshot.get("2").get("fields").get("next"));
    }

    @Test
    void everyCapturedIdentifierHasAKeyAndUncapturedSlotsAreLeftOut() {
        List<Captured> captured = List.of(
                new Captured(1, Kind.ARGUMENT, "arg0", "int"),
                new Captured(3, Kind.FIELD, "count", "long"));
        Map<Integer, Object> values = new LinkedHashMap<>();
        values.put(1, 4);
        values.put(9, "not captured");

        JsonNode snapshot = convertedSnapshot(values, captured);

        assertEquals(json("{'1':{'kind':'primitive','type':'int','value':4},'3':{'kind':'skipped','type':'long'}}"),
                snapshot);
    }
}
