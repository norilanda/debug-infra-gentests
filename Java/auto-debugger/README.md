# Auto-Debugger: Automated Test Generation via Dynamic Analysis

## Overview

The `auto-debugger` is a thesis project exploring automated test generation through dynamic program analysis and instrumentation.
Building upon established techniques in runtime analysis, this framework investigates how captured execution traces can be systematically transformed into meaningful test suites.
The project extends existing approaches by integrating multiple test generation strategies, from traditional trace-based methods to modern AI-assisted techniques.

Developed as part of academic research, this system demonstrates practical applications of dynamic analysis for test automation.
The implementation leverages the DiSL framework for bytecode instrumentation.
The technology stack includes Gradle for build automation, JUnit 5 for test execution, and IntelliJ Plugin SDK for IDE integration.

The project aims to advance understanding of how runtime behavior analysis can complement traditional testing approaches, exploring the trade-offs between different generation strategies and investigating the practical challenges of automated test creation in real-world Java applications.

## Dependencies and Platform Support

### System Requirements

The Auto-Debugger supports **Linux**, **OS X**, and **macOS** platforms, inheriting platform limitations from the DiSL framework dependency.
Windows is not currently supported.

**Note for macOS users**: While macOS is supported, DiSL may require modifications to build scripts, as `gcc` and `ld` is not present in favor of `clang`.

### Core Dependencies

- **Java 21**: Required for compilation and runtime
- **Gradle 8.5+**: Build automation and dependency management

### Runtime Dependencies (Optional)

The following dependencies are required only for specific functionalities:

- **DiSL Framework**: Required for instrumentation and dynamic analysis features
    - Without DiSL: Test generation from pre-existing traces still functions
    - Mock instrumentation can be used for development and testing
    - Patches for DiSL, available in the [patches/disl](./patches/disl) directory, need to be applied especially on the **macOS** platform (see the [README](./patches/disl/README.md) for details)

- **Anthropic API Key**: Required for LLM-based test generation
    - Without API key: Trace-based and naive generation strategies remain fully functional
    - Set via `ANTHROPIC_API_KEY` environment variable or `--api-key` command line option

## Building and Running

### Quick Start

1. **Clone the repository**:
   ```bash
   git clone <repository-url>
   cd auto-debugger
   ```

2. **Build the project**:
   ```bash
   ./gradlew build
   ```

3. **Run the application**:
   ```bash
   ./gradlew :runner:run --args="--help"
   ```

### Demo Examples

Four demo apps are provided in `demo/apps/`. Build them first:

```bash
./gradlew -PincludeDemo :demo:buildDemoApps
```

Set your DiSL installation path:
```bash
export DISL_HOME=/path/to/disl
```

**1. Calculator (argument capture):**
```bash
./gradlew :runner:run --args="--jar $(pwd)/demo/apps/args/calc-app.jar --source $(pwd)/demo/apps/args/src --output-dir $(pwd)/demo/output/args --method com.example.Calculator.add(int,int) --parameters 0:int --parameters 1:int --disl-home $DISL_HOME --trace-mode naive --test-strategy trace-based-basic"
```

**2. Counter (instance field capture):**
```bash
./gradlew :runner:run --args="--jar $(pwd)/demo/apps/fields/fields-app.jar --source $(pwd)/demo/apps/fields/src --output-dir $(pwd)/demo/output/fields --method com.example.Counter.increment() --fields int:value --disl-home $DISL_HOME --trace-mode naive --test-strategy trace-based-basic"
```

**3. Globals (static field capture):**
```bash
./gradlew :runner:run --args="--jar $(pwd)/demo/apps/static/static-app.jar --source $(pwd)/demo/apps/static/src --output-dir $(pwd)/demo/output/static --method com.example.Globals.bump() --fields static:int:X --disl-home $DISL_HOME --trace-mode naive --test-strategy trace-based-basic"
```

**4. Person (object parameter capture):**
```bash
./gradlew :runner:run --args="--jar $(pwd)/demo/apps/objects/objects-app.jar --source $(pwd)/demo/apps/objects/src --output-dir $(pwd)/demo/output/objects --method com.example.PersonService.greet(com.example.Person) --parameters 0:com.example.Person --disl-home $DISL_HOME --trace-mode naive --test-strategy trace-based-basic"
```

See `demo/README.md` for detailed instructions and troubleshooting.

### IntelliJ Plugin Development

To work with the IntelliJ plugin:

```bash
# Run IntelliJ IDEA with the plugin
./gradlew :intellij-plugin:runIde

# Build plugin distribution
./gradlew :intellij-plugin:buildPlugin
```

### Testing

Run the complete test suite:

```bash
# Run all tests
./gradlew test

# Run tests for specific modules
./gradlew :test-generator-java:test
./gradlew :instrumentor-java:test
```
### Trace mode and Collector context

- The runner accepts a trace mode argument to control how traces are collected and how tests are generated:
  - -r, --trace-mode naive|temporal (default: naive)
- In temporal mode, instrumentation inserts event boundaries and the analysis Collector builds a TemporalTrace in addition to the classic Trace.
- The generated Collector constructs a TestGenerationContext using injected placeholders:
  - ${TARGET_PACKAGE}, ${TARGET_CLASS}, ${TARGET_METHOD}, ${TARGET_RETURN}
  - Construction is done via TestGenerationContextFactory.createFromStrings(...), ensuring consistent metadata for generators.

### Test Generation Limits

By default, the auto-debugger generates tests for **all captured argument combinations** to ensure no important test cases are missed (e.g., bug-triggering inputs).

If you have a large number of captured values and want to limit test generation, use:

```bash
--max-argument-combinations COUNT
```

**Examples:**

```bash
# Generate tests for ALL captured values (default behavior)
./gradlew :runner:run --args="--jar app.jar --source src --method com.example.Method(String)"

# Limit to 50 argument combinations (useful for large traces)
./gradlew :runner:run --args="--jar app.jar --source src --method com.example.Method(String) --max-argument-combinations 50"
```

**Note:** When working with Defects4J or similar benchmarks, keeping the default (no limit) ensures that bug-triggering inputs at any position in the trace are included in the generated tests.

### Running selected tests again (`run-tests`)

`run-tests` runs tests of an existing run directory again and updates its `results.json`. It needs no DiSL, so it can
run while an analysis is running. The VS Code extension calls it with the command line below.

```bash
./gradlew :runner:installDist
runner/build/install/runner/bin/runner run-tests --run-dir <absolute run dir> \
  --test com.example.LineCounterTest#testLineCount_Scenario10 [--test <testId>]...
```

- Without `--test`, every test in `tests.json` runs. `--test` takes a `testId` from `tests.json` and runs exactly that
  method, not every test whose name contains it.
- Each test runs in its own JVM with a time limit (`--timeout-seconds`, default 10), so a test that hangs gets
  `timeout`, one that calls `System.exit` gets `error`, and the other tests still get their results.
- `results.json` is updated after each test, so if `run-tests` is stopped, the tests that finished keep their results.
- Results of the tests that ran replace their old results; the others are kept. A compile error is written as an
  `error` result of each selected test, and an unknown `testId` as the top-level `error`; the exit code is then 1.
  Otherwise the exit code is 0, whatever the results.
- It reads the classpath from `java-test-classpath.json`, which the full run writes into the run directory.

### Finding the method at a line (`describe-target`)

`describe-target` prints, as JSON, the method at a line of a Java source file and the arguments and fields it can
record. The VS Code extension calls it when the user picks a target in the editor. It reads only the source (no build,
no DiSL), and the jars of the workspace folder when it proposes a `java` part (below); it writes no files.

```bash
runner/build/install/runner/bin/runner describe-target --file <absolute path>/Calculator.java --line 4 \
  [--config <workspace>/.vscode/auto-debugger.json --configuration <name>] [--workspace-folder <workspace>] \
  [--source <source folder>]... [--classpath <jars and class folders>]
```

- `--config` / `--configuration` (what the extension passes): the source folders and classpath come from the
  configuration's `java` part, `"java": { "source": "src", "classpath": ["lib/a.jar"] }` (a path or a list; relative
  to the folder that holds `.vscode/`). `--source` / `--classpath` add to them, for running the command by hand.

- The output gives the values the full run takes: `signature` for `--method` (`com.example.Calculator.add(int,int)`)
  and a `captureKey` per value for `--parameters` / `--fields` (`0:int`, `int:total`, `static:int:count`).
- Types are resolved with the [JavaParser](https://javaparser.org/) symbol solver. Without `--source`, the source
  folder is inferred from the file's `package` line. Library types need `--classpath`.
- `suggestedOptions`: when there is no `--config`, or its configuration has no `java` part, the output proposes one,
  relative to `--workspace-folder` (or to the folder that holds `.vscode/`): `source`, the file's source folder, and
  `jar`, a jar in the workspace folder that contains the target's class. Runnable jars (with a `Main-Class`) come first,
  then the one nearest the source folder, then the newest; hidden folders and `node_modules` are skipped.
  `suggestedOptionsNotes` says what couldn't be filled in, e.g. no jar found because the program isn't built. The
  extension stores the proposal in the configuration, so the first recording needs no hand-written `java` part.
- Exit code 0: the description. 1: an error document (`noTarget`, `unsupported` or `unresolved`) whose message says
  what to do. 2: any other failure, with the message on stderr.

Limits: types the solver can't find (generated sources such as Lombok, libraries missing from the classpath) give
`unresolved`; methods the compiler adds (synthetic, bridge, Kotlin) can't be picked; if the source changed after the
last build, the recording finds no calls until the application is rebuilt.

### Recording from a request file (`record`)

`record` runs the full pipeline for the target in a request file (the format is the extension contract's
`request.schema.json`). The VS Code extension calls it when the user clicks Record. It does the same as the full run's
command line, which still works unchanged.

```bash
runner/build/install/runner/bin/runner record --request <absolute file> --run-dir <absolute dir>
```

The request's `java` part says how to start the program. Relative paths are resolved against the request's `baseDir`
(the workspace folder), and `~` is the home folder:

```json
"java": {
    "jar": "build/libs/calc.jar",
    "classpath": ["lib/commons-lang3-3.14.0.jar"],
    "source": "src/main/java",
    "programArgs": ["input.txt", "--verbose"],
    "traceMode": "naive",
    "dislHome": "~/disl"
}
```

| Key           | Full-run option | Meaning                                                                                  |
| ------------- | --------------- | ---------------------------------------------------------------------------------------- |
| `jar`         | `--jar`         | The application jar (or class folder). Required                                          |
| `classpath`   | `--classpath`   | Extra jars and class folders: a path or a list of paths. Default: none                   |
| `source`      | `--source`      | The source folder (the one with the package folders): one path. Required                 |
| `programArgs` | `--args`        | The program's arguments, a list; each item is one argument, spaces included. Default: none |
| `traceMode`   | `--trace-mode`  | `naive` or `temporal`. Default: `naive`                                                  |
| `dislHome`    | `--disl-home`   | The DiSL folder. Default: the `DISL_HOME` environment variable, else `~/disl`            |

- Each target's `signature` becomes `--method` and its `capture` keys (as `describe-target` gave them) become
  `--parameters` (`0:int`) and `--fields` (`int:total`, `static:int:count`). `--static-method` and `--void-method` are
  read from the compiled method in the jar, so the jar must be built from the current source; otherwise the command
  says to rebuild the application.
- One target per run: a request with more targets is refused.
- The run directory is created, or emptied if it is empty or holds an earlier run (`run.json` or `request.json`). Any
  other folder is refused and left as it is. The request is copied into it as `request.json` first.
- One recording at a time per machine (DiSL uses fixed ports): while another one runs, `record` is refused at once.
  The lock is `auto-debugger-record.lock` in the temporary folder; a lock left by a recording that was killed is taken
  over.
- Exit code 0 when the full run finished, whatever the test results; 1 otherwise. A failure before the run starts (bad
  request, wrong folder, missing jar or DiSL, another recording) writes no `run.json`, and the reason is on stderr.

## Output artifacts and directories

The auto-debugger uses a simplified configuration approach where all output paths are derived from the run configuration:

- **Output Directory**: Specified via `--output-dir` command line option or `JavaRunConfiguration.outputDirectory`
  - Default: `auto-debugger-output` in the current working directory
  - Contains all generated artifacts: identifier mappings, test files, and results lists

- **Identifier Mapping Files**: Serialized Java objects with `.ser` extension
  - Location: `<outputDirectory>/identifiers/`
  - Used by test generators to map runtime values to source code elements

- **Generated Test Files**: Java source files created by test generators
  - Location: `<outputDirectory>/stub-tests/` (for test stubs) or generator-specific subdirectories
  - Listed in results files for orchestrator coordination

- **Results List Files**: Text files listing paths to generated test files
  - Format: `generated-tests-<runId>.lst` or `generated-tests.lst`
  - Location: `<outputDirectory>/`
  - One test file path per line

- **Test classpath file**: `java-test-classpath.json` in `<outputDirectory>/`
  - The application jar and extra classpath entries, as absolute paths, so `run-tests` can compile and run the tests
    from the run directory alone

- **Environment Variables**: Used only for sensitive configuration
  - `ANTHROPIC_API_KEY`: API key for LLM-based test generation (preferred)
  - `AUTODEBUGGER_STUB`: Set to "1" or "true" for test stub mode (testing only)

Note: Older builds may have left `identifierMapping*.json` files under `auto-debugger/identifiers`; these were an earlier format and are no longer produced.

### Development Without DiSL

Developing and running certain parts of the pipeline is possible.
When working on new languages or debating a switch to another dynamic analysis framework (RoadRunner, ASM), create new modules and strategies for selecting them.

## Architecture

The `auto-debugger` follows a modular, language-extensible architecture organized around four core phases:

1. **Instrumentation**: Code instrumentation using DiSL framework for runtime data collection
2. **Analysis**: Execution of instrumented applications with trace collection
3. **Test Generation**: Transformation of traces into test cases using various strategies
4. **Test Execution**: Compilation and execution of generated tests with result analysis

The system is designed with language extensibility in mind, currently supporting Java with a clear path for adding support for other programming languages.

## Module Overview

### Core Modules

#### `runner`
The orchestration layer that coordinates the entire `auto-debugger` workflow. Contains the main entry point and factory classes for creating language-specific components.

**Key Classes:**
- `Runner`: Main application entry point with command-line interface
- `Orchestrator`: Central coordinator managing the four-phase workflow
- `Arguments`: Command-line argument parser with PicoCLI integration
- `RunTestsCommand`, `DescribeTargetCommand`, `RecordCommand`: the `run-tests`, `describe-target` and `record` commands
- Factory classes (`RunConfigurationFactory`, `InstrumentorFactory`, `AnalyzerFactory`, etc.)

#### `model-common` & `model-java`
Language-agnostic and Java-specific data models for representing program elements, configurations, and traces.

**Key Classes:**
- `RunConfiguration`: Interface for language-specific execution configurations
- `TargetLanguage`: Enumeration of supported programming languages
- `TemporalTrace`: Event-based trace representation following temporal semantics
- `JavaRunConfiguration`: Java-specific implementation with classpath and method targeting
- `JavaMethodIdentifier`, `JavaValueIdentifier`: Java-specific identifier implementations

#### `instrumentor-common` & `instrumentor-java`
Code instrumentation components responsible for generating instrumentation artifacts.

**Key Classes:**
- `Instrumentor`: Interface for language-specific instrumentors
- `DiSLInstrumentor`: Java implementation using DiSL framework
- `DiSLCompiler`: Compiler for DiSL instrumentation classes
- `InstrumentationModel`: Abstract representation of instrumentation logic

#### `analyzer-common` & `analyzer-java`
Runtime analysis components that execute instrumented applications and collect traces.

**Key Classes:**
- `Analyzer`: Interface for executing instrumented applications
- `DiSLAnalyzer`: Java-specific analyzer with process management and trace deserialization

#### `test-generator-common` & `test-generator-java`
Test generation engines supporting multiple strategies from simple trace replay to AI-powered generation.

**Key Classes:**
- `TestGenerator`: Interface for trace-to-test transformation
- `NaiveTraceBasedGenerator`: Simple trace replay test generation
- `TemporalTraceBasedGenerator`: Enhanced generator using temporal trace semantics
- `LLMBasedTestGenerator`: AI-powered test generation using large language models
- `CodeValidator`: Validation of generated test code for compilation and JUnit compliance

#### `test-runner-common` & `test-runner-java`
Test execution components for compiling and running generated tests.

**Key Classes:**
- `TestRunner`: Interface for test execution
- `JUnitTestRunner`: JUnit 5 test execution with instrumentation support
- `TestCompiler`: Eclipse JDT-based compilation of generated test sources

#### `intellij-plugin`
IntelliJ IDEA plugin providing IDE integration with graphical configuration and execution.

**Key Classes:**
- `DebuggerToolWindowContent`: Main plugin UI with run configuration selection and method targeting
- `DebuggerToolWindowFactory`: Tool window factory for IDE integration
- Service classes for settings persistence, output management, and instrumentation coordination

## Interesting Test Examples

### Generated Test Output

The system generates comprehensive test suites from runtime traces. Here's an example of automatically generated test code:

```java
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import static org.junit.jupiter.api.Assertions.*;

/**
 * Generated test class for unknownMethod
 * Generated on: 2025-07-16T19:38:55.079954
 * Generation strategy: Naive Trace-Based
 */
public class UnknownClassTest {

    private UnknownClass unknownclass;

    @BeforeEach
    void setUp() {
        unknownclass = new UnknownClass();
    }

    @Test
    void testUnknownMethod_Scenario1() {
        // Arrange
        int param1 = 20;
        int param2 = 2;

        // Act
        var result = unknownclass.unknownMethod(param1, param2);

        // Assert
        assertEquals(22, result);
    }

    @Test
    void testUnknownMethod_Scenario2() {
        // Arrange
        int param1 = 20;
        int param2 = 4;

        // Act
        var result = unknownclass.unknownMethod(param1, param2);

        // Assert
        assertEquals(24, result);
    }

    @Test
    void testUnknownMethod_Scenario3() {
        // Arrange
        int param1 = 10;
        int param2 = 2;

        // Act
        var result = unknownclass.unknownMethod(param1, param2);

        // Assert
        assertEquals(12, result);
    }

    @Test
    void testUnknownMethod_Scenario4() {
        // Arrange
        int param1 = 10;
        int param2 = 4;

        // Act
        var result = unknownclass.unknownMethod(param1, param2);

        // Assert
        assertEquals(14, result);
    }
}
```

### DiSL Instrumentor Integration Test

The system includes comprehensive integration tests demonstrating the complete instrumentation workflow:

```java
@Test
public void givenValidInstrumentationModel_whenGeneratingInstrumentation_thenInstrumentationJarIsGenerated() {
    // given - Complex instrumentation model with multiple target methods and exportable values
    JavaRunConfiguration runConfiguration = JavaRunConfiguration.builder()
        .applicationPath(Constants.targetJarPath)
        .sourceCodePath(Path.of("src/test/resources/targets/extraction"))
        .targetMethod(Constants.testMethodIdentifier)
        .exportableValues(List.of(
            Constants.stringArgumentIdentifier,
            Constants.integerArgumentIdentifier,
            Constants.stringFieldIdentifier,
            Constants.integerFieldIdentifier
        ))
        .build();

    DiSLModel model = new DiSLModel();
    model.buildInstrumentationModel(runConfiguration);

    Path instrumentationJarPath = Path.of("../analyzer-disl/build/libs/instrumentation.jar");
    DiSLInstrumentor instrumentor = DiSLInstrumentor.builder()
        .instrumentationClassName(new JavaClassIdentifier(
                ClassIdentifierParameters.builder()
                        .packageIdentifier(JavaPackageIdentifier.DEFAULT_PACKAGE)
                        .className("DiSLClass")
                        .build()))
        .runConfiguration(runConfiguration)
        .generatedCodeOutputDirectory(
            Path.of("../analyzer-disl/src/main/java/cz/cuni/mff/d3s/autodebugger/analyzer/disl/"))
        .jarOutputPath(instrumentationJarPath)
        .build();

    // when - Generate complete instrumentation package
    var resultPaths = instrumentor.generateInstrumentation(model);

    // then - Verify instrumentation JAR is created with proper DiSL configuration
    assertEquals(1, resultPaths.size());
    assertEquals(instrumentationJarPath, resultPaths.getFirst());
    assertTrue(Files.exists(instrumentationJarPath));

    System.out.println("✅ Generated instrumentation JAR: " + instrumentationJarPath);
    System.out.println("📦 JAR size: " + Files.size(instrumentationJarPath) + " bytes");
    System.out.println("🔧 Instrumentation includes: method entry/exit hooks, field access tracking, parameter capture");
}
```

### DiSL Instrumentation Example

The system generates DiSL instrumentation classes for runtime data collection:

```java
import ch.usi.dag.disl.annotation.After;
import ch.usi.dag.disl.marker.BodyMarker;

public class DiSLClass {

  @After(marker = BodyMarker.class, scope = "Main.main")
  public static void aftermain() {
    System.out.println("Instrumentation: After method main");
    CollectorRE.testingBasic(true, (byte) 125, 's', (short) 50000, 100000, 10000000000L);
    CollectorRE.testingAdvanced(
        "Correct transfer of String", "test", Object.class, Thread.currentThread());
  }
}
```

## Test Generation Strategies

The framework currently supports three test generation approaches:

1. **Trace-Based Basic (Naive)**: Direct replay of observed method calls with captured parameters
2. **Trace-Based Advanced (Temporal)**: Sophisticated generation using temporal trace semantics with state reconstruction
3. **AI-Assisted (LLM-Powered)**: AI-assisted test generation using large language models for semantic understanding

Future strategies under consideration include property-based testing, mutation-based testing, symbolic execution, and hybrid approaches combining multiple techniques.
