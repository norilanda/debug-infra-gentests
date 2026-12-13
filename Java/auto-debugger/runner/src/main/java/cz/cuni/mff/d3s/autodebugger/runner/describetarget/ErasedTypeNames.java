package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.github.javaparser.resolution.declarations.ResolvedReferenceTypeDeclaration;
import com.github.javaparser.resolution.types.ResolvedType;

/**
 * Names of a type, erased as the instrumentation sees it: {@code java.util.List}, not
 * {@code java.util.List<java.lang.String>}.
 *
 * @param sourceName  as written in Java code, the form {@code --parameters} and {@code --fields} take:
 *                    {@code com.example.Outer.Inner}
 * @param binaryName  as DiSL matches method parameters: {@code com.example.Outer$Inner}
 * @param displayName without the package: {@code Outer.Inner}
 */
record ErasedTypeNames(String sourceName, String binaryName, String displayName) {

    static ErasedTypeNames of(ResolvedType type) {
        ResolvedType erased = type.erasure();
        if (erased.isArray()) {
            ErasedTypeNames component = of(erased.asArrayType().getComponentType());
            return new ErasedTypeNames(component.sourceName + "[]", component.binaryName + "[]",
                    component.displayName + "[]");
        }
        if (erased.isTypeVariable() && (erased != type)) {
            return of(erased);
        }
        if (erased.isReferenceType()) {
            ResolvedReferenceTypeDeclaration declaration = erased.asReferenceType().getTypeDeclaration().orElseThrow();
            String packagePrefix = declaration.getPackageName().isEmpty() ? "" : declaration.getPackageName() + ".";
            String className = declaration.getClassName();
            return new ErasedTypeNames(packagePrefix + className, packagePrefix + className.replace('.', '$'),
                    className);
        }
        String primitiveName = erased.describe();
        return new ErasedTypeNames(primitiveName, primitiveName, primitiveName);
    }
}
