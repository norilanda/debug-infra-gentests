package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import cz.cuni.mff.d3s.autodebugger.runner.describetarget.NoRecordableTargetException.Kind;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.TargetDescription.CapturableValue;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import javax.tools.ToolProvider;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.jar.JarEntry;
import java.util.jar.JarOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TargetDescriberTest {

    private static final TargetDescriber INFERRING_SOURCE_FOLDER = new TargetDescriber(List.of(), List.of());

    @TempDir
    Path tempDir;

    @Test
    void describesInstanceMethodWithArgumentsAndOwnAndInheritedFields() throws Exception {
        Path file = exampleFile("Calculator.java");

        TargetDescription description = describeAt(file, "public int add(");

        assertEquals("com.example.Calculator.add(int,int)", description.signature());
        assertEquals("Calculator.add(int,int)", description.displayName());
        assertEquals(file.toString(), description.file());
        assertEquals(lineOf(file, "@Deprecated"), description.line());
        assertFalse(description.isStatic());
        assertFalse(description.isVoid());
        // BaseCalculator's private `secret` is left out, and its `hidden` is hidden by Calculator's
        assertEquals(List.of(
                new CapturableValue("0:int", TargetDescription.Kind.ARGUMENT, "a", "int", null),
                new CapturableValue("1:int", TargetDescription.Kind.ARGUMENT, "b", "int", null),
                field("int:total", "total", "int", false),
                field("java.lang.String:label", "label", "java.lang.String", false),
                field("static:int:instances", "instances", "int", true),
                field("int:hidden", "hidden", "int", false),
                field("int:memory", "memory", "int", false),
                field("int:packageCounter", "packageCounter", "int", false),
                field("static:int:MAX", "MAX", "int", true)
        ), description.capturable());
        assertEquals(Map.of("java.lang.String", "String"), description.typeNames());
    }

    @Test
    void selectsMethodFromAnyLineOfItsDocCommentAnnotationsOrBody() throws Exception {
        Path file = exampleFile("Calculator.java");

        for (String text : List.of("Adds two numbers.", "@Deprecated", "return a + b;", "System.out.println(a)")) {
            assertEquals("com.example.Calculator.add(int,int)", describeAt(file, text).signature(), text);
        }
    }

    @Test
    void staticMethodListsOnlyStaticFields() throws Exception {
        TargetDescription description = describeAt(exampleFile("Calculator.java"), "return 2 * x;");

        assertEquals("com.example.Calculator.twice(int)", description.signature());
        assertTrue(description.isStatic());
        assertEquals(List.of("0:int", "static:int:instances", "static:int:MAX"), captureKeys(description));
    }

    @Test
    void voidMethodIsMarked() throws Exception {
        assertTrue(describeAt(exampleFile("Calculator.java"), "public void overloaded(int x)").isVoid());
    }

    @Test
    void overloadsAreToldApartByTheLine() throws Exception {
        Path file = exampleFile("Calculator.java");

        assertEquals("com.example.Calculator.overloaded(int)",
                describeAt(file, "public void overloaded(int x)").signature());
        assertEquals("com.example.Calculator.overloaded(long)",
                describeAt(file, "public void overloaded(long x)").signature());
        assertEquals("com.example.Calculator.sameLine(int)", describeAt(file, "public void sameLine(").signature());
    }

    @Test
    void resolvesTypesFromSamePackageImportWildcardImportAndJavaLang() throws Exception {
        TargetDescription description = describeAt(exampleFile("Calculator.java"), "public void types(");

        assertEquals("com.example.Calculator.types(com.example.Person,java.util.List,java.util.Map,java.lang.String,"
                + "java.lang.Integer)", description.signature());
        assertEquals("Calculator.types(Person,List,Map,String,Integer)", description.displayName());
        assertEquals(List.of("0:com.example.Person", "1:java.util.List", "2:java.util.Map", "3:java.lang.String",
                "4:java.lang.Integer"), captureKeys(description).subList(0, 5));
        assertEquals("Person", description.typeNames().get("com.example.Person"));
        assertEquals("List", description.typeNames().get("java.util.List"));
    }

    @Test
    void erasesGenericTypesAndTypeVariables() throws Exception {
        Path file = exampleFile("Calculator.java");

        assertEquals("com.example.Calculator.generic(java.lang.Number,java.util.List)",
                describeAt(file, "public <T extends Number> T generic(").signature());
        assertEquals("com.example.Calculator.unboundedGeneric(java.lang.Object)",
                describeAt(file, "public <T> void unboundedGeneric(").signature());
    }

    @Test
    void staticNestedClassIsWrittenWithDollarInSignatureAndWithDotInTypes() throws Exception {
        TargetDescription description = describeAt(exampleFile("Calculator.java"), "public void nestedMethod(");

        assertEquals("com.example.Calculator$StaticNested.nestedMethod(com.example.Person)", description.signature());
        assertEquals("Calculator.StaticNested.nestedMethod(Person)", description.displayName());
        assertEquals(List.of("0:com.example.Person", "int:depth", "static:java.lang.String:name"),
                captureKeys(description));
    }

    @Test
    void innerClassParameterOfNestedTypeUsesBinaryNameInSignature() throws Exception {
        TargetDescription description = describeAt(exampleFile("Calculator.java"), "public void innerMethod(");

        assertEquals("com.example.Calculator$Inner.innerMethod(com.example.Calculator$StaticNested)",
                description.signature());
        assertEquals(List.of("0:com.example.Calculator.StaticNested"), captureKeys(description));
        assertEquals(Map.of("com.example.Calculator.StaticNested", "Calculator.StaticNested"),
                description.typeNames());
    }

    @Test
    void interfaceDefaultMethodIsDescribed() throws Exception {
        assertEquals("com.example.Shape.describe()", describeAt(exampleFile("Shape.java"), "return \"shape\";")
                .signature());
    }

    @Test
    void enumConstantsAreNotCapturableFields() throws Exception {
        assertEquals(List.of("int:code"), captureKeys(describeAt(exampleFile("Color.java"), "return code;")));
    }

    @Test
    void lineOutsideAnyMethodIsNoTarget() {
        Path file = exampleFile("BaseCalculator.java");

        assertError(Kind.NO_TARGET, file, "private int secret;");
        assertError(Kind.NO_TARGET, file, "package com.example;");
    }

    @Test
    void lambdaOutsideAnyMethodIsUnsupported() {
        assertError(Kind.UNSUPPORTED, exampleFile("BaseCalculator.java"), "() -> System.out.println(\"in a field\")");
    }

    @Test
    void constructorAndInitializerAreUnsupported() {
        Path file = exampleFile("Calculator.java");

        assertError(Kind.UNSUPPORTED, file, "total = 0;");
        assertError(Kind.UNSUPPORTED, file, "instances = 0;");
    }

    @Test
    void methodsOfAnonymousAndLocalClassesAreUnsupported() {
        Path file = exampleFile("Calculator.java");

        assertError(Kind.UNSUPPORTED, file, "System.out.println(\"anonymous\");");
        assertError(Kind.UNSUPPORTED, file, "void localMethod()");
    }

    @Test
    void arrayAndVarargsParametersAreUnsupported() {
        Path file = exampleFile("Calculator.java");

        String message = assertError(Kind.UNSUPPORTED, file, "public void withArray(");
        assertTrue(message.contains("Calculator.withArray(int[])"), message);
        assertError(Kind.UNSUPPORTED, file, "public void withVarargs(");
    }

    @Test
    void methodsWithoutBodyAreUnsupported() {
        Path file = exampleFile("BaseCalculator.java");

        assertTrue(assertError(Kind.UNSUPPORTED, file, "public abstract void reset();").contains("abstract"));
        assertTrue(assertError(Kind.UNSUPPORTED, file, "public native long nativeCall();").contains("native"));
        assertError(Kind.UNSUPPORTED, exampleFile("Shape.java"), "double area();");
    }

    @Test
    void unknownSuperclassIsUnresolved() {
        String message = assertError(Kind.UNRESOLVED, exampleFile("Special.java"), "public void run()");

        assertTrue(message.contains("Base"), message);
    }

    @Test
    void libraryTypeIsUnresolvedWithoutClasspathAndMessageNamesTheTypeAndTheFix() {
        String message = assertError(Kind.UNRESOLVED, exampleFile("Wallet.java"), "public void pay(");

        assertTrue(message.contains("Money"), message);
        assertTrue(message.contains("classpath of the recording configuration"), message);
    }

    @Test
    void libraryTypeIsResolvedFromJarOnClasspath() throws Exception {
        Path jar = compileMoneyJar();

        TargetDescription description = new TargetDescriber(List.of(), List.of(jar))
                .describe(exampleFile("Wallet.java"), lineOf(exampleFile("Wallet.java"), "public void pay("));

        assertEquals("com.example.Wallet.pay(lib.Money)", description.signature());
    }

    @Test
    void libraryTypeIsResolvedFromClassFolderOnClasspath() throws Exception {
        Path classFolder = compileMoneyClasses();

        TargetDescription description = new TargetDescriber(List.of(), List.of(classFolder))
                .describe(exampleFile("Wallet.java"), lineOf(exampleFile("Wallet.java"), "public void pay("));

        assertEquals("com.example.Wallet.pay(lib.Money)", description.signature());
    }

    @Test
    void superclassUsingClassMissingFromClassFolderIsUnresolved() throws Exception {
        Path classFolder = compileToClassFolder(Map.of(
                "dep/Missing.java", "package dep; public class Missing { }",
                "lib/Base.java", "package lib; public class Base { protected dep.Missing missing; }"));
        Files.delete(classFolder.resolve("dep/Missing.class"));
        Path child = writeChildSource("lib.Base");

        var error = assertThrows(NoRecordableTargetException.class, () -> new TargetDescriber(List.of(),
                List.of(classFolder)).describe(child, lineOf(child, "public void run()")));

        assertEquals(Kind.UNRESOLVED, error.getKind());
        assertTrue(error.getMessage().contains("dep/Missing"), error.getMessage());
    }

    @Test
    void classFromClassFolderSeesTypesInJarsAndJdkModules() throws Exception {
        Path classFolder = compileToClassFolder(Map.of(
                "lib/Money.java", "package lib; public class Money { long cents; }",
                "base/Base.java", "package base; public class Base { protected lib.Money money;"
                        + " protected java.sql.Timestamp stamp; }"));
        Path jar = moveClassToJar(classFolder, "lib/Money.class");
        Path child = writeChildSource("base.Base");

        TargetDescription description = new TargetDescriber(List.of(), List.of(classFolder, jar))
                .describe(child, lineOf(child, "public void run()"));

        assertEquals(Set.of("lib.Money:money", "java.sql.Timestamp:stamp"), Set.copyOf(captureKeys(description)));
    }

    @Test
    void interfaceConstantsAreStaticAndInheritedFromAnotherPackage() throws Exception {
        Path file = exampleFile("Gauge.java");

        TargetDescription instanceMethod = describeAt(file, "public int read()");
        assertEquals(List.of("int:reading", "static:int:LIMIT"), captureKeys(instanceMethod));
        assertEquals(true, instanceMethod.capturable().get(1).isStatic());
        assertEquals(List.of("static:int:LIMIT"), captureKeys(describeAt(file, "public static int max()")));
    }

    @Test
    void givenSourceFolderIsUsedInsteadOfInferringIt() throws Exception {
        Path calculator = Files.copy(exampleFile("Calculator.java"), tempDir.resolve("Calculator.java"));

        TargetDescription description = new TargetDescriber(List.of(resource("describe-target/src")), List.of())
                .describe(calculator, lineOf(calculator, "public void nestedMethod("));

        assertEquals("com.example.Calculator$StaticNested.nestedMethod(com.example.Person)", description.signature());
    }

    @Test
    void defaultPackageUsesTheFilesFolder() throws Exception {
        Path file = resource("describe-target/default-package/Main.java");

        TargetDescription description = describeAt(file, "public static void greet(");

        assertEquals("Main.greet(Helper)", description.signature());
        assertEquals(List.of("0:Helper"), captureKeys(description));
    }

    @Test
    void fileOutsideItsPackageFolderFailsWithoutSourceFolder() throws IOException {
        Path calculator = Files.copy(exampleFile("Calculator.java"), tempDir.resolve("Calculator.java"));

        assertThrows(IllegalArgumentException.class,
                () -> INFERRING_SOURCE_FOLDER.describe(calculator, lineOf(calculator, "public int add(")));
    }

    private static TargetDescription describeAt(Path file, String textOnLine) throws Exception {
        return INFERRING_SOURCE_FOLDER.describe(file, lineOf(file, textOnLine));
    }

    /** Asserts the error's kind and returns its message. */
    private static String assertError(Kind kind, Path file, String textOnLine) {
        var error = assertThrows(NoRecordableTargetException.class,
                () -> INFERRING_SOURCE_FOLDER.describe(file, lineOf(file, textOnLine)));
        assertEquals(kind, error.getKind(), error.getMessage());
        return error.getMessage();
    }

    private static CapturableValue field(String captureKey, String name, String type, boolean isStatic) {
        return new CapturableValue(captureKey, TargetDescription.Kind.FIELD, name, type, isStatic);
    }

    private static List<String> captureKeys(TargetDescription description) {
        return description.capturable().stream().map(CapturableValue::captureKey).toList();
    }

    /** The first line, counted from 1, that contains the text, so tests don't break when a resource gets a line. */
    static int lineOf(Path file, String text) throws IOException {
        List<String> lines = Files.readAllLines(file);
        for (int i = 0; i < lines.size(); i++) {
            if (lines.get(i).contains(text)) {
                return i + 1;
            }
        }
        throw new IllegalArgumentException("No line with " + text + " in " + file);
    }

    static Path exampleFile(String fileName) {
        return resource("describe-target/src/com/example/" + fileName);
    }

    static Path resource(String path) {
        try {
            return Path.of(TargetDescriberTest.class.getClassLoader().getResource(path).toURI());
        } catch (URISyntaxException e) {
            throw new IllegalStateException(e);
        }
    }

    private Path compileMoneyClasses() throws IOException {
        return compileToClassFolder(Map.of("lib/Money.java", "package lib; public class Money { long cents; }"));
    }

    /** Compiles the sources, given by their path under the source folder, and returns the folder of the classes. */
    private Path compileToClassFolder(Map<String, String> sourceByPath) throws IOException {
        Path sourceFolder = Files.createTempDirectory(tempDir, "src");
        Path classFolder = Files.createTempDirectory(tempDir, "classes");
        List<String> compilerArgs = new ArrayList<>(List.of("-d", classFolder.toString()));
        for (var source : sourceByPath.entrySet()) {
            Path file = sourceFolder.resolve(source.getKey());
            Files.createDirectories(file.getParent());
            compilerArgs.add(Files.writeString(file, source.getValue()).toString());
        }
        int exitCode = ToolProvider.getSystemJavaCompiler().run(null, null, null, compilerArgs.toArray(String[]::new));
        assertEquals(0, exitCode);
        return classFolder;
    }

    private Path compileMoneyJar() throws IOException {
        return moveClassToJar(compileMoneyClasses(), "lib/Money.class");
    }

    /** Moves one class file from the folder into a new jar, so the class is found only in the jar. */
    private Path moveClassToJar(Path classFolder, String classFile) throws IOException {
        Path jar = Files.createTempFile(tempDir, "classes", ".jar");
        try (OutputStream out = Files.newOutputStream(jar); JarOutputStream jarOut = new JarOutputStream(out)) {
            jarOut.putNextEntry(new JarEntry(classFile));
            jarOut.write(Files.readAllBytes(classFolder.resolve(classFile)));
            jarOut.closeEntry();
        }
        Files.delete(classFolder.resolve(classFile));
        return jar;
    }

    /** A class {@code com.example.Child} extending the given class, with a method {@code run()}. */
    private Path writeChildSource(String superclass) throws IOException {
        Path child = Files.createDirectories(tempDir.resolve("app/com/example")).resolve("Child.java");
        return Files.writeString(child, "package com.example;\n\npublic class Child extends " + superclass + " {\n"
                + "    public void run() {\n    }\n}\n");
    }
}
