package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.github.javaparser.ast.CompilationUnit;
import com.github.javaparser.ast.Node;
import com.github.javaparser.ast.body.BodyDeclaration;
import com.github.javaparser.ast.body.CompactConstructorDeclaration;
import com.github.javaparser.ast.body.ConstructorDeclaration;
import com.github.javaparser.ast.body.InitializerDeclaration;
import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.Parameter;
import com.github.javaparser.ast.body.TypeDeclaration;
import com.github.javaparser.ast.expr.LambdaExpr;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.NoRecordableTargetException.Kind;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;

/** Finds the method at a line of a parsed file and refuses what the instrumentation can't record. */
final class RecordableMethodFinder {

    private RecordableMethodFinder() {
    }

    /**
     * The innermost method, constructor or initializer whose declaration, body or doc comment contains the line, as
     * the method to record. Lambdas are skipped, so a line in a lambda selects the method around it.
     */
    static RecordableMethod find(CompilationUnit unit, int line, String fileName) throws NoRecordableTargetException {
        List<BodyDeclaration<?>> containing = new ArrayList<>();
        for (BodyDeclaration<?> declaration : unit.findAll(BodyDeclaration.class)) {
            boolean isProcedure = (declaration instanceof MethodDeclaration)
                    || (declaration instanceof ConstructorDeclaration)
                    || (declaration instanceof CompactConstructorDeclaration)
                    || (declaration instanceof InitializerDeclaration);
            if (isProcedure && containsLineWithComment(declaration, line)) {
                containing.add(declaration);
            }
        }
        // Two methods on the same line are not nested; the first one is taken
        BodyDeclaration<?> innermost = containing.stream()
                .filter(candidate -> containing.stream().noneMatch(other -> candidate.isAncestorOf(other)))
                .findFirst()
                .orElse(null);

        if (innermost == null) {
            boolean inLambda = unit.findAll(LambdaExpr.class).stream().anyMatch(lambda -> containsLine(lambda, line));
            if (inLambda) {
                throw new NoRecordableTargetException(Kind.UNSUPPORTED, "Line " + line + " of " + fileName
                        + " is in a lambda outside any method, e.g. in a field initializer. Lambdas can't be recorded:"
                        + " put the cursor inside a method.");
            }
            throw new NoRecordableTargetException(Kind.NO_TARGET, "Line " + line + " of " + fileName
                    + " is not inside a method. Put the cursor inside the method you want to record.");
        }
        if ((innermost instanceof ConstructorDeclaration) || (innermost instanceof CompactConstructorDeclaration)) {
            throw new NoRecordableTargetException(Kind.UNSUPPORTED, "Line " + line + " of " + fileName
                    + " is in a constructor, which can't be recorded. Put the cursor inside a method.");
        }
        if (innermost instanceof InitializerDeclaration) {
            throw new NoRecordableTargetException(Kind.UNSUPPORTED, "Line " + line + " of " + fileName
                    + " is in an initializer block, which can't be recorded. Put the cursor inside a method.");
        }
        MethodDeclaration declaration = (MethodDeclaration) innermost;
        List<TypeDeclaration<?>> enclosingTypes = enclosingTypesOutermostFirst(declaration);
        if (enclosingTypes.isEmpty()) {
            throw new NoRecordableTargetException(Kind.UNSUPPORTED, "The method " + declaration.getNameAsString()
                    + " at line " + line + " of " + fileName + " is in an anonymous or local class, which can't be"
                    + " recorded. Pick a method of a top-level or nested class.");
        }

        String packageName = unit.getPackageDeclaration().map(packageDeclaration -> packageDeclaration.getNameAsString())
                .orElse("");
        RecordableMethod method = new RecordableMethod(declaration, enclosingTypes, packageName);
        rejectMethodWithoutBodyOrWithArrayParameters(method);
        return method;
    }

    private static void rejectMethodWithoutBodyOrWithArrayParameters(RecordableMethod method)
            throws NoRecordableTargetException {
        MethodDeclaration declaration = method.declaration();
        if (declaration.getBody().isEmpty()) {
            String reason = declaration.isNative() ? "is native" : "is abstract";
            throw new NoRecordableTargetException(Kind.UNSUPPORTED, method.writtenSignature()
                    + " can't be recorded: it " + reason + ", so it has no code to record."
                    + " Pick a method with a body, e.g. one that implements it.");
        }
        for (Parameter parameter : declaration.getParameters()) {
            if (parameter.isVarArgs() || parameter.getType().isArrayType()) {
                throw new NoRecordableTargetException(Kind.UNSUPPORTED, method.writtenSignature()
                        + " can't be recorded: array and varargs parameters aren't supported."
                        + " Pick a method without array parameters.");
            }
        }
    }

    private static boolean containsLineWithComment(Node node, int line) {
        return containsLine(node, line) || node.getComment().map(comment -> containsLine(comment, line)).orElse(false);
    }

    private static boolean containsLine(Node node, int line) {
        return node.getRange().map(range -> (range.begin.line <= line) && (line <= range.end.line)).orElse(false);
    }

    /** The classes around the method, top-level first; empty when one of them is anonymous or local. */
    private static List<TypeDeclaration<?>> enclosingTypesOutermostFirst(MethodDeclaration method) {
        Deque<TypeDeclaration<?>> enclosingTypes = new ArrayDeque<>();
        Node parent = method.getParentNode().orElse(null);
        while (parent instanceof TypeDeclaration<?> type) {
            enclosingTypes.addFirst(type);
            parent = type.getParentNode().orElse(null);
        }
        // A local class sits in a statement, an anonymous class in an expression or an enum constant
        return (parent instanceof CompilationUnit) ? new ArrayList<>(enclosingTypes) : List.of();
    }
}
