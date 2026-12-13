package cz.cuni.mff.d3s.autodebugger.runner.recording;

import com.fasterxml.jackson.databind.JsonNode;
import cz.cuni.mff.d3s.autodebugger.model.common.TargetLanguage;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.RecordingConfigurationJavaPart;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Turns a {@code record} request into the full run's {@link Arguments}, as if they had been given on the command
 * line. Paths in the {@code java} part are relative to the request's {@code baseDir}.
 */
final class RecordArgumentsMapper {

    static final String JAR_KEY = "jar";
    static final String SOURCE_KEY = "source";
    static final String PROGRAM_ARGS_KEY = "programArgs";
    static final String TRACE_MODE_KEY = "traceMode";
    static final String DISL_HOME_KEY = "dislHome";
    static final String DEFAULT_TRACE_MODE = "naive";
    static final String DEFAULT_TEST_STRATEGY = "trace-based-basic";

    // The capture keys describe-target gives: arguments as --parameters takes them, fields as --fields takes them
    private static final Pattern ARGUMENT_KEY = Pattern.compile("^\\d+:[^:]+$");
    private static final Pattern FIELD_KEY = Pattern.compile("^(static:)?[^:]+:[\\p{L}_$][\\p{L}\\p{N}_$]*$");

    private RecordArgumentsMapper() {}

    /**
     * @param dislHomeFromEnvironment the {@code DISL_HOME} environment variable, used when the request has no
     *                                {@code dislHome}; without either, {@code ~/disl}
     * @throws IllegalArgumentException when the java part or a capture key is wrong, or the jar lacks the method
     */
    static Arguments toArguments(RecordRequest request, Path runDirectory, String dislHomeFromEnvironment)
            throws IOException {
        RecordRequest.Target target = request.targets().get(0);
        JsonNode javaPart = request.javaPart();
        Path baseDir = request.baseDir();

        Path applicationJar = RecordingConfigurationJavaPart.resolve(
                singleText(javaPart, JAR_KEY, "the application jar"), baseDir);
        var sourceAndClasspath = RecordingConfigurationJavaPart.fromJavaPart(javaPart, baseDir);
        if (sourceAndClasspath.sourceFolders().size() != 1) {
            throw new IllegalArgumentException("The request's \"java." + SOURCE_KEY
                    + "\" must be one source folder (the full run takes one), got "
                    + sourceAndClasspath.sourceFolders().size());
        }

        Arguments arguments = new Arguments();
        arguments.language = TargetLanguage.JAVA;
        arguments.testGenerationStrategy = DEFAULT_TEST_STRATEGY;
        arguments.applicationJarPath = applicationJar.toString();
        arguments.classpath = sourceAndClasspath.classpath().stream().map(Path::toString).toList();
        arguments.sourceCodePath = sourceAndClasspath.sourceFolders().get(0).toString();
        arguments.outputDirectory = runDirectory.toString();
        arguments.runtimeArguments = programArgs(javaPart.path(PROGRAM_ARGS_KEY));
        arguments.traceMode = optionalText(javaPart, TRACE_MODE_KEY, DEFAULT_TRACE_MODE);
        arguments.dislHomePath = dislHome(javaPart, baseDir, dislHomeFromEnvironment).toString();

        arguments.targetMethodReference = target.signature();
        List<String> parameters = new ArrayList<>();
        List<String> fields = new ArrayList<>();
        for (String captureKey : target.captureKeys()) {
            if (ARGUMENT_KEY.matcher(captureKey).matches()) {
                parameters.add(captureKey);
            } else if (FIELD_KEY.matcher(captureKey).matches()) {
                fields.add(captureKey);
            } else {
                throw new IllegalArgumentException("Unknown captureKey \"" + captureKey + "\" of target "
                        + target.signature() + ": add the target again in the editor");
            }
        }
        arguments.targetParameters = parameters;
        arguments.targetFields = fields;

        CompiledTargetMethod method = CompiledTargetMethod.find(applicationJar,
                sourceAndClasspath.classpath(), target.signature());
        arguments.isStaticMethod = method.isStatic();
        arguments.isVoidMethod = method.isVoid();
        return arguments;
    }

    /** Missing gives none; each item is passed to the program as one argument, spaces and all. */
    private static List<String> programArgs(JsonNode value) {
        if (value.isMissingNode() || value.isNull()) {
            return List.of();
        }
        if (!value.isArray()) {
            throw new IllegalArgumentException("The request's \"java." + PROGRAM_ARGS_KEY
                    + "\" must be a list of strings");
        }
        List<String> programArgs = new ArrayList<>();
        for (JsonNode item : value) {
            if (!item.isTextual()) {
                throw new IllegalArgumentException("The request's \"java." + PROGRAM_ARGS_KEY
                        + "\" must be a list of strings, got " + item);
            }
            programArgs.add(item.asText());
        }
        return programArgs;
    }

    private static Path dislHome(JsonNode javaPart, Path baseDir, String dislHomeFromEnvironment) {
        String fromRequest = optionalText(javaPart, DISL_HOME_KEY, null);
        if (fromRequest != null) {
            return RecordingConfigurationJavaPart.resolve(fromRequest, baseDir);
        }
        if ((dislHomeFromEnvironment != null) && !dislHomeFromEnvironment.isBlank()) {
            return RecordingConfigurationJavaPart.resolve(dislHomeFromEnvironment, baseDir);
        }
        return Path.of(System.getProperty("user.home"), "disl");
    }

    private static String singleText(JsonNode javaPart, String key, String what) {
        List<String> texts = RecordingConfigurationJavaPart.textList(javaPart.path(key), key);
        // Said apart from a wrong value, since a recording configuration written by the extension starts without it
        if (texts.isEmpty()) {
            throw new IllegalArgumentException("The request has no \"java." + key + "\": add " + what
                    + " to the \"java\" part of the recording configuration, relative to the workspace folder");
        }
        if (texts.size() != 1) {
            throw new IllegalArgumentException("The request's \"java." + key + "\" must be one path: " + what);
        }
        return texts.get(0);
    }

    private static String optionalText(JsonNode javaPart, String key, String defaultValue) {
        JsonNode value = javaPart.path(key);
        if (value.isMissingNode() || value.isNull()) {
            return defaultValue;
        }
        if (!value.isTextual() || value.asText().isBlank()) {
            throw new IllegalArgumentException("The request's \"java." + key + "\" must be a non-empty string");
        }
        return value.asText();
    }
}
