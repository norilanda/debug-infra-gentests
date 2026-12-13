package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.TargetDescription.CapturableValue;
import cz.cuni.mff.d3s.autodebugger.runner.export.ContractConstants;
import picocli.CommandLine;
import picocli.CommandLine.Command;
import picocli.CommandLine.Option;

import java.io.File;
import java.io.PrintStream;
import java.io.PrintWriter;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.Callable;

/**
 * {@code describe-target --file <path> --line <n> [--config <file> --configuration <name>]}: prints, as the contract's JSON, which method is at a line of a Java
 * source file and which of its arguments and fields can be recorded. Reads only the source, the JDK and the classpath;
 * needs no DiSL and writes no files.
 *
 * <p>Exit code 0 with a target description, 1 with an error document (no method there, it can't be recorded, or a
 * type can't be resolved), 2 for any other failure, with the message on stderr. Logs must not go to stdout here.
 */
@Command(name = DescribeTargetCommand.COMMAND_NAME, mixinStandardHelpOptions = true,
        description = "Prints, as JSON, which method is at a line of a Java source file.")
public class DescribeTargetCommand implements Callable<Integer> {

    public static final String COMMAND_NAME = "describe-target";
    static final int EXIT_DESCRIPTION = 0;
    static final int EXIT_ERROR_DOCUMENT = 1;
    static final int EXIT_FAILURE = 2;

    @Option(names = "--file", required = true, description = "Absolute path of the Java source file.")
    Path file;

    @Option(names = "--line", required = true, description = "Line in the file, counted from 1.")
    int line;

    @Option(names = "--config", paramLabel = "<file>",
            description = "The extension's recording configuration file (.vscode/auto-debugger.json); its"
                    + " configuration --configuration gives source folders and classpath in its java part.")
    Path configFile;

    @Option(names = "--configuration", paramLabel = "<name>",
            description = "Name of the configuration in --config.")
    String configurationName;

    // --source and --classpath are not part of the contract: the extension passes --config and --configuration,
    // these are for running the command by hand
    @Option(names = "--source", paramLabel = "<folder>",
            description = "A source folder (the one with the package folders); repeat for more. Without it, the"
                    + " folder is inferred from the file's package declaration.")
    List<Path> sourceFolders = new ArrayList<>();

    @Option(names = "--classpath", paramLabel = "<classpath>",
            description = "Jars and class folders of the application and its libraries, separated by the system's"
                    + " path separator; repeat for more.")
    List<String> classpaths = new ArrayList<>();

    private final PrintStream jsonOut;

    DescribeTargetCommand(PrintStream jsonOut) {
        this.jsonOut = jsonOut;
    }

    public static int execute(String[] args) {
        PrintStream jsonOut = System.out;
        System.setOut(System.err);
        return execute(args, jsonOut);
    }

    static int execute(String[] args, PrintStream jsonOut) {
        return new CommandLine(new DescribeTargetCommand(jsonOut))
                .setOut(new PrintWriter(System.err, true))
                .execute(args);
    }

    @Override
    public Integer call() {
        try {
            if (line < 1) {
                throw new IllegalArgumentException("--line counts from 1, got " + line);
            }
            if ((configFile == null) != (configurationName == null)) {
                throw new IllegalArgumentException("--config and --configuration must be given together");
            }
            List<Path> classpath = new ArrayList<>(classpaths.stream()
                    .flatMap(entries -> Arrays.stream(entries.split(File.pathSeparator)))
                    .filter(entry -> !entry.isBlank())
                    .map(Path::of)
                    .toList());
            if (configFile != null) {
                var javaPart = RecordingConfigurationJavaPart.read(configFile, configurationName);
                sourceFolders.addAll(javaPart.sourceFolders());
                classpath.addAll(javaPart.classpath());
            }
            TargetDescription description = new TargetDescriber(sourceFolders, classpath).describe(file, line);
            printJson(toJson(description));
            return EXIT_DESCRIPTION;
        } catch (NoRecordableTargetException e) {
            ObjectNode document = newDocument();
            document.putObject("error").put("kind", e.getKind().jsonName).put("message", e.getMessage());
            printJson(document);
            return EXIT_ERROR_DOCUMENT;
        } catch (Exception | LinkageError e) {
            System.err.println("Error: " + e);
            return EXIT_FAILURE;
        }
    }

    static ObjectNode toJson(TargetDescription description) {
        ObjectNode document = newDocument();
        document.put("signature", description.signature());
        document.put("displayName", description.displayName());
        document.putObject("location").put("file", description.file()).put("line", description.line());
        var capturable = document.putArray("capturable");

        for (CapturableValue value : description.capturable()) {
            ObjectNode valueJson = capturable.addObject()
                    .put("captureKey", value.captureKey())
                    .put("kind", value.kind().jsonName)
                    .put("name", value.name())
                    .put("type", value.type());
            if (value.isStatic() != null) {
                valueJson.put("static", value.isStatic());
            }
        }

        if (!description.typeNames().isEmpty()) {
            ObjectNode typeNames = document.putObject("typeNames");
            description.typeNames().forEach(typeNames::put);
        }
        return document;
    }

    private static ObjectNode newDocument() {
        return new ObjectMapper().createObjectNode().put("schemaVersion", ContractConstants.SCHEMA_VERSION);
    }

    private void printJson(ObjectNode document) {
        jsonOut.println(document.toPrettyString());
        jsonOut.flush();
    }
}
