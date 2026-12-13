package cz.cuni.mff.d3s.autodebugger.runner.recording;

import java.io.IOException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Whether the target method is static and returns void, as the full run's {@code --static-method} and
 * {@code --void-method} need, read from the compiled class in the application jar. The class is loaded without
 * initializing it, so none of the application's code runs.
 */
record CompiledTargetMethod(boolean isStatic, boolean isVoid) {

    /**
     * @param signature as describe-target gives it, with binary class names: {@code com.example.Outer$Inner.run(int)}
     * @throws IllegalArgumentException when the jar is missing or has no such method, or the class can't be loaded
     */
    static CompiledTargetMethod find(Path applicationJar, List<Path> classpath, String signature) throws IOException {
        int parametersStart = signature.indexOf('(');
        int methodNameStart = signature.lastIndexOf('.', parametersStart);
        if ((parametersStart < 0) || (methodNameStart <= 0) || !signature.endsWith(")")) {
            throw new IllegalArgumentException("The target signature " + signature
                    + " isn't of the form <class>.<method>(<parameter types>)");
        }
        String className = signature.substring(0, methodNameStart);
        String methodName = signature.substring(methodNameStart + 1, parametersStart);
        String parameterList = signature.substring(parametersStart + 1, signature.length() - 1);
        List<String> parameterTypes = parameterList.isBlank()
                ? List.of()
                : Arrays.stream(parameterList.split(",")).map(String::trim).toList();

        if (!Files.exists(applicationJar)) {
            throw new IllegalArgumentException("No application jar at " + applicationJar
                    + ": build the application or correct \"java.jar\" in the recording configuration");
        }

        List<URL> urls = new ArrayList<>();
        urls.add(applicationJar.toUri().toURL());
        for (Path entry : classpath) {
            urls.add(entry.toUri().toURL());
        }
        // The platform loader as parent, so the runner's own libraries can't stand in for the application's
        try (var loader = new URLClassLoader(urls.toArray(URL[]::new), ClassLoader.getPlatformClassLoader())) {
            Class<?> targetClass;
            try {
                targetClass = Class.forName(className, false, loader);
            } catch (ClassNotFoundException e) {
                throw missingFromJar(applicationJar, signature);
            } catch (LinkageError e) {
                // e.g. its superclass is in a library missing from the classpath
                throw classUsesMissingClass(className, applicationJar, e);
            }

            Method[] methods;
            try {
                methods = targetClass.getDeclaredMethods();
            } catch (LinkageError e) {
                throw classUsesMissingClass(className, applicationJar, e);
            }

            for (Method method : methods) {
                if (!method.isSynthetic() && method.getName().equals(methodName)
                        && Arrays.stream(method.getParameterTypes()).map(Class::getTypeName).toList()
                                .equals(parameterTypes)) {
                    return new CompiledTargetMethod(Modifier.isStatic(method.getModifiers()),
                            method.getReturnType() == void.class);
                }
            }
            throw missingFromJar(applicationJar, signature);
        }
    }

    private static IllegalArgumentException classUsesMissingClass(String className, Path applicationJar,
                                                                  LinkageError e) {
        return new IllegalArgumentException("Can't load " + className + " from "
                + applicationJar + ": a class it uses is missing from \"java.classpath\" (" + e + ")");
    }

    private static IllegalArgumentException missingFromJar(Path applicationJar, String signature) {
        return new IllegalArgumentException("The jar " + applicationJar + " doesn't contain " + signature
                + ": rebuild the application");
    }
}
