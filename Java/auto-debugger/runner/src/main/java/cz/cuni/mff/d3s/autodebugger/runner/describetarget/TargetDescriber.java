package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.github.javaparser.JavaParser;
import com.github.javaparser.ParseResult;
import com.github.javaparser.ParserConfiguration;
import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.resolution.TypeSolver;
import com.github.javaparser.resolution.UnsolvedSymbolException;
import com.github.javaparser.resolution.declarations.ResolvedFieldDeclaration;
import com.github.javaparser.resolution.types.ResolvedType;
import com.github.javaparser.symbolsolver.JavaSymbolSolver;
import com.github.javaparser.symbolsolver.resolution.typesolvers.ClassLoaderTypeSolver;
import com.github.javaparser.symbolsolver.resolution.typesolvers.CombinedTypeSolver;
import com.github.javaparser.symbolsolver.resolution.typesolvers.JarTypeSolver;
import com.github.javaparser.symbolsolver.resolution.typesolvers.JavaParserTypeSolver;
import com.github.javaparser.symbolsolver.resolution.typesolvers.ReflectionTypeSolver;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.NoRecordableTargetException.Kind;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.TargetDescription.CapturableValue;

import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * Finds the method at a line of a Java source file and describes it for recording. Works from the source alone, with
 * JavaParser's symbol solver resolving types from the source folders, the JDK and the classpath, so the application
 * needn't be built yet.
 */
public class TargetDescriber {

    private final List<Path> sourceFolders;
    private final List<Path> classpath;
    private final ParserConfiguration parserConfiguration =
            new ParserConfiguration().setLanguageLevel(ParserConfiguration.LanguageLevel.JAVA_21);

    /** @param sourceFolders empty to infer the one folder from the file's package declaration */
    public TargetDescriber(List<Path> sourceFolders, List<Path> classpath) {
        this.sourceFolders = sourceFolders;
        this.classpath = classpath;
    }

    /**
     * @throws NoRecordableTargetException when there is no method at the line, it can't be recorded, or a type can't
     *                                     be resolved
     * @throws IOException                 when a file can't be read
     * @throws IllegalArgumentException    when the file doesn't parse or the source folder can't be inferred
     */
    public TargetDescription describe(Path file, int line) throws IOException, NoRecordableTargetException {
        CompilationUnit unit = parseWithSymbolSolver(file);
        RecordableMethod method = RecordableMethodFinder.find(unit, line, file.getFileName().toString());
        MethodDeclaration declaration = method.declaration();

        List<ErasedTypeNames> parameterTypes = resolveParameterTypes(method);
        List<ResolvedFieldDeclaration> fields = CapturableFieldSelector.select(method);
        List<ErasedTypeNames> fieldTypes = resolveFieldTypes(fields, method);

        List<CapturableValue> capturable = new ArrayList<>(argumentValues(declaration, parameterTypes));
        capturable.addAll(fieldValues(fields, fieldTypes));
        String methodName = declaration.getNameAsString();
        return new TargetDescription(
                method.binaryClassName() + "." + methodName + parameterList(parameterTypes, ErasedTypeNames::binaryName),
                method.displayClassName() + "." + methodName
                        + parameterList(parameterTypes, ErasedTypeNames::displayName),
                file.toString(),
                declaration.getBegin().orElseThrow().line,
                declaration.isStatic(),
                declaration.getType().isVoidType(),
                capturable,
                shortTypeNames(Stream.concat(parameterTypes.stream(), fieldTypes.stream()).toList()));
    }

    private CompilationUnit parseWithSymbolSolver(Path file) throws IOException {
        if (!Files.isRegularFile(file)) {
            throw new IllegalArgumentException("No file at " + file);
        }
        ParseResult<CompilationUnit> result = new JavaParser(parserConfiguration).parse(file);
        if (!result.isSuccessful() || result.getResult().isEmpty()) {
            String firstProblem = result.getProblems().isEmpty() ? "" : ": " + result.getProblems().get(0).getVerboseMessage();
            throw new IllegalArgumentException(file + " doesn't parse" + firstProblem);
        }
        CompilationUnit unit = result.getResult().get();

        String packageName = unit.getPackageDeclaration().map(declaration -> declaration.getNameAsString()).orElse("");
        List<Path> folders = sourceFolders.isEmpty() ? List.of(inferSourceFolder(file, packageName)) : sourceFolders;
        new JavaSymbolSolver(createTypeSolver(folders)).inject(unit);
        return unit;
    }

    /** {@code /home/me/calc/src/com/example/Calculator.java} with {@code package com.example;} gives {@code /home/me/calc/src}. */
    private static Path inferSourceFolder(Path file, String packageName) {
        Path folder = file.toAbsolutePath().normalize().getParent();
        if (!packageName.isEmpty()) {
            String[] packageParts = packageName.split("\\.");
            for (int i = packageParts.length - 1; i >= 0; i--) {
                if ((folder == null) || (folder.getFileName() == null)
                        || !folder.getFileName().toString().equals(packageParts[i])) {
                    throw new IllegalArgumentException("Can't infer the source folder: " + file
                            + " isn't in a folder that matches its package " + packageName + ". Pass --source.");
                }
                folder = folder.getParent();
            }
        }
        return folder;
    }

    private TypeSolver createTypeSolver(List<Path> folders) throws IOException {
        // jreOnly (the default), so the runner's own libraries can't stand in for the application's classpath
        CombinedTypeSolver typeSolver = new CombinedTypeSolver(new ReflectionTypeSolver());
        for (Path folder : folders) {
            if (!Files.isDirectory(folder)) {
                throw new IllegalArgumentException("Source folder not found: " + folder);
            }
            typeSolver.add(new JavaParserTypeSolver(folder, parserConfiguration));
        }

        List<URL> classpathUrls = new ArrayList<>();
        boolean hasClassFolder = false;
        for (Path entry : classpath) {
            if (Files.isDirectory(entry)) {
                hasClassFolder = true;
            } else if (Files.isRegularFile(entry)) {
                typeSolver.add(new JarTypeSolver(entry));
            } else {
                throw new IllegalArgumentException("Classpath entry not found: " + entry);
            }
            classpathUrls.add(entry.toUri().toURL());
        }
        if (hasClassFolder) {
            // Class folders are read by loading their classes. One loader over every entry, so a class can load the
            // jars and other folders it uses
            typeSolver.add(new ClassLoaderTypeSolver(new URLClassLoader(classpathUrls.toArray(URL[]::new),
                    ClassLoader.getPlatformClassLoader())));
        }
        return typeSolver;
    }

    private static List<ErasedTypeNames> resolveParameterTypes(RecordableMethod method)
            throws NoRecordableTargetException {
        List<ErasedTypeNames> parameterTypes = new ArrayList<>();
        for (var parameter : method.declaration().getParameters()) {
            parameterTypes.add(resolveTypeNames(parameter.getType()::resolve, () -> "The type "
                    + parameter.getType().asString() + " of " + method.writtenSignature() + " couldn't be resolved. "
                    + NoRecordableTargetException.UNRESOLVED_TYPE_HINT));
        }
        return parameterTypes;
    }

    private static List<ErasedTypeNames> resolveFieldTypes(List<ResolvedFieldDeclaration> fields,
                                                           RecordableMethod method)
            throws NoRecordableTargetException {
        List<ErasedTypeNames> fieldTypes = new ArrayList<>();
        for (ResolvedFieldDeclaration field : fields) {
            fieldTypes.add(resolveTypeNames(field::getType, () -> "The type of field " + field.getName() + " of "
                    + method.displayClassName() + " couldn't be resolved. "
                    + NoRecordableTargetException.UNRESOLVED_TYPE_HINT));
        }
        return fieldTypes;
    }

    private static ErasedTypeNames resolveTypeNames(Supplier<ResolvedType> resolve, Supplier<String> unresolvedMessage)
            throws NoRecordableTargetException {
        try {
            return ErasedTypeNames.of(resolve.get());
        } catch (UnsolvedSymbolException | UnsupportedOperationException | IllegalStateException | LinkageError e) {
            throw new NoRecordableTargetException(Kind.UNRESOLVED, unresolvedMessage.get());
        }
    }

    /** Capture keys in the full run's {@code --parameters} form: {@code <slot>:<type>}. */
    private static List<CapturableValue> argumentValues(MethodDeclaration declaration,
                                                        List<ErasedTypeNames> parameterTypes) {
        List<CapturableValue> arguments = new ArrayList<>();
        for (int slot = 0; slot < parameterTypes.size(); slot++) {
            String type = parameterTypes.get(slot).sourceName();
            arguments.add(new CapturableValue(slot + ":" + type, TargetDescription.Kind.ARGUMENT,
                    declaration.getParameter(slot).getNameAsString(), type, null));
        }
        return arguments;
    }

    /** Capture keys in the full run's {@code --fields} form: {@code <type>:<name>} or {@code static:<type>:<name>}. */
    private static List<CapturableValue> fieldValues(List<ResolvedFieldDeclaration> fields,
                                                     List<ErasedTypeNames> fieldTypes) {
        List<CapturableValue> fieldValues = new ArrayList<>();
        for (int i = 0; i < fields.size(); i++) {
            ResolvedFieldDeclaration field = fields.get(i);
            String type = fieldTypes.get(i).sourceName();
            boolean isStatic = CapturableFieldSelector.isStaticField(field);
            String captureKey = (isStatic ? "static:" : "") + type + ":" + field.getName();
            fieldValues.add(new CapturableValue(captureKey, TargetDescription.Kind.FIELD, field.getName(), type,
                    isStatic));
        }
        return fieldValues;
    }

    private static String parameterList(List<ErasedTypeNames> parameterTypes, Function<ErasedTypeNames, String> name) {
        return parameterTypes.stream().map(name).collect(Collectors.joining(",", "(", ")"));
    }

    /** Full name to display name, only for types whose display name is shorter: {@code java.lang.String} → {@code String}. */
    private static Map<String, String> shortTypeNames(List<ErasedTypeNames> types) {
        Map<String, String> typeNames = new LinkedHashMap<>();
        for (ErasedTypeNames type : types) {
            if (!type.displayName().equals(type.sourceName())) {
                typeNames.put(type.sourceName(), type.displayName());
            }
        }
        return typeNames;
    }
}
