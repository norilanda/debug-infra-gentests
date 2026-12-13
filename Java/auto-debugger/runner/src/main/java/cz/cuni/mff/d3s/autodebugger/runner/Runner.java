package cz.cuni.mff.d3s.autodebugger.runner;

import cz.cuni.mff.d3s.autodebugger.analyzer.common.AnalysisResult;
import cz.cuni.mff.d3s.autodebugger.runner.args.Arguments;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.DescribeTargetCommand;
import cz.cuni.mff.d3s.autodebugger.model.common.tests.TestSuite;
import cz.cuni.mff.d3s.autodebugger.runner.export.RunExporter;
import cz.cuni.mff.d3s.autodebugger.runner.orchestrator.Orchestrator;
import cz.cuni.mff.d3s.autodebugger.runner.recording.RecordCommand;
import cz.cuni.mff.d3s.autodebugger.runner.runtests.RunTestsCommand;
import cz.cuni.mff.d3s.autodebugger.testrunner.common.TestExecutionResult;
import lombok.extern.slf4j.Slf4j;
import picocli.CommandLine;

import java.time.Instant;
import java.util.List;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Map;
import java.util.function.ToIntFunction;

/**
 * Main entry point for the auto-debugger application.
 * Handles command-line argument parsing using PicoCLI and delegates execution
 * to the orchestrator for the complete instrumentation-analysis-testing workflow.
 */
@Slf4j
public class Runner {

  private static final Map<String, ToIntFunction<String[]>> COMMANDS_BY_NAME = Map.of(
      RunTestsCommand.COMMAND_NAME, RunTestsCommand::execute,
      DescribeTargetCommand.COMMAND_NAME, DescribeTargetCommand::execute,
      RecordCommand.COMMAND_NAME, RecordCommand::execute);

  public static void main(String[] args) {
    if ((args.length > 0) && COMMANDS_BY_NAME.containsKey(args[0])) {
      System.exit(COMMANDS_BY_NAME.get(args[0]).applyAsInt(Arrays.copyOfRange(args, 1, args.length)));
    }

    try {
      // Parse command line arguments
      Arguments arguments = new Arguments();
      CommandLine commandLine = new CommandLine(arguments);
      commandLine.parseArgs(args);

      // Check if help was requested
      if (commandLine.isUsageHelpRequested()) {
        commandLine.usage(System.out);
        return;
      }

      // application arguments that start with '-' have to be put inside double quotes (""), otherwise the picocli.CommandLine library refuses to handle them
      // here we need to strip the double quotes if present (a single pair) from the parsed values of application arguments, before we give the argument values to the application main class
      postprocessApplicationArguments(arguments);

      run(arguments);

    } catch (CommandLine.ParameterException e) {
      log.error("Invalid command line arguments: {}", e.getMessage());
      System.err.println("Error: " + e.getMessage());
      new CommandLine(new Arguments()).usage(System.err);
      System.exit(1);
    } catch (Exception e) {
      log.error("Failed to run auto-debugger", e);
      System.err.println("Error: " + e.getMessage());
      System.exit(1);
    }
  }

  /**
   * Postprocesses the parsed application runtime arguments.
   * If an argument value starts and ends with the double quote character, then it is removed from both sides.
   * For explanation, see the comment at the call site of this method.
   */
  private static void postprocessApplicationArguments(Arguments arguments) {
    List<String> newRunArgs = new ArrayList<>();

    for (String arg : arguments.runtimeArguments) {
      if (arg.startsWith("\"") && arg.endsWith("\"")) {
        newRunArgs.add(arg.substring(1, arg.length()-1));
      }
      else {
        // nothing has to be done in this case
        newRunArgs.add(arg);
      }
    }

    arguments.runtimeArguments = newRunArgs;
  }

  /**
   * Executes the complete auto-debugger workflow using the provided arguments.
   * Orchestrates instrumentation, analysis, test generation, and test execution
   * in sequence, with comprehensive logging at each stage.
   */
  public static void run(Arguments arguments) {
    log.info("Starting auto-debugger with arguments:");
    log.info("  Application JAR: {}", arguments.applicationJarPath);
    log.info("  Application arguments: {}", arguments.runtimeArguments);
    log.info("  Source code path: {}", arguments.sourceCodePath);
    log.info("  Target method: {}", arguments.targetMethodReference);
    log.info("  Target parameters: {}", arguments.targetParameters);
    log.info("  Target fields: {}", arguments.targetFields);
    log.info("  Language: {}", arguments.language.getDisplayName());
    log.info("  Test generation strategy: {}", arguments.testGenerationStrategy);
    log.info("  API key provided: {}", arguments.apiKey != null && !arguments.apiKey.isBlank());
    log.info("  Classpath: {}", arguments.classpath);
    log.info("  DiSL home: {}", arguments.dislHomePath);

    // Validate arguments early with clear error messages
    log.info("Validating arguments...");
    arguments.validateOrThrow();
    log.info("Arguments validated successfully");

    // run.json is written whether the run succeeds or fails; test execution below is not part of its status
    Instant createdAt = Instant.now();
    Orchestrator orchestrator = null;
    Throwable failure = null;
    TestSuite testSuite = null;
    Integer tracedCallCount = null;
    Integer exportedTestCount = null;
    try {
      orchestrator = new Orchestrator(arguments);
      log.info("Created orchestrator for language: {}", arguments.language.getDisplayName());
      RunExporter.writeTestClasspathFile(orchestrator.getRunConfiguration());

      var instrumentationModel = orchestrator.buildInstrumentationModel();
      log.info("Built instrumentation model");

      var instrumentation = orchestrator.createInstrumentation(instrumentationModel);
      log.info("Created instrumentation: {}", instrumentation);

      log.info("Running analysis...");
      var analysisResult = orchestrator.executeAnalysis(instrumentation);
      log.info("Analysis completed. Trace at: {}", analysisResult.getTraceFilePath());

      tracedCallCount = RunExporter.writeTraceJson(orchestrator.getRunConfiguration(), instrumentation.getCallsFilePath());

      log.info("Generating tests...");
      testSuite = orchestrator.generateTests(analysisResult);
      log.info("Test generation completed. {} test files: {}", testSuite.getTestFiles().size(), testSuite.getTestFiles());

      exportedTestCount = RunExporter.writeTestsJson(
        orchestrator.getRunConfiguration(), instrumentation.getCallsFilePath(), testSuite);
    } catch (Throwable e) {
      failure = e;
      throw e;
    } finally {
      RunExporter.writeRunJson(arguments,
        orchestrator != null ? orchestrator.getRunConfiguration() : null,
        createdAt,
        failure,
        tracedCallCount,
        exportedTestCount);
    }

    TestExecutionResult testResults;
    try {
      testResults = orchestrator.runTests(testSuite);
    } catch (RuntimeException e) {
      RunExporter.writeResultsJsonForFailedExecution(orchestrator.getRunConfiguration(), e);
      throw e;
    }
    RunExporter.writeResultsJson(orchestrator.getRunConfiguration(), testResults);
    log.info("Test execution completed. Overall results: {}. Details:\n{}", testResults, testResults.printFailedTestsNames());
  }
}
