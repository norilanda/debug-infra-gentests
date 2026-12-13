package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.github.javaparser.ast.body.MethodDeclaration;
import com.github.javaparser.ast.body.TypeDeclaration;
import com.github.javaparser.ast.nodeTypes.NodeWithSimpleName;

import java.util.List;
import java.util.stream.Collectors;

/**
 * A method that can be recorded, with the classes around it.
 *
 * @param enclosingTypes top-level class first, the method's own class last
 * @param packageName    empty for the default package
 */
record RecordableMethod(MethodDeclaration declaration, List<TypeDeclaration<?>> enclosingTypes, String packageName) {

    TypeDeclaration<?> ownerClass() {
        return enclosingTypes.get(enclosingTypes.size() - 1);
    }

    /** Without the package, nested classes joined by dots: {@code Outer.Inner}. */
    String displayClassName() {
        return enclosingTypes.stream().map(NodeWithSimpleName::getNameAsString).collect(Collectors.joining("."));
    }

    /** The binary name, as DiSL matches classes by it: {@code com.example.Outer$Inner}. */
    String binaryClassName() {
        return (packageName.isEmpty() ? "" : packageName + ".") + displayClassName().replace('.', '$');
    }

    /** With parameter types as written in the source, for messages: {@code Calculator.withArray(int[])}. */
    String writtenSignature() {
        return displayClassName() + "." + declaration.getNameAsString() + "("
                + declaration.getParameters().stream().map(parameter -> parameter.getType().asString())
                        .collect(Collectors.joining(",")) + ")";
    }
}
