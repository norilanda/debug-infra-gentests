package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import com.github.javaparser.ast.AccessSpecifier;
import com.github.javaparser.resolution.UnsolvedSymbolException;
import com.github.javaparser.resolution.declarations.ResolvedEnumConstantDeclaration;
import com.github.javaparser.resolution.declarations.ResolvedFieldDeclaration;
import com.github.javaparser.resolution.declarations.ResolvedReferenceTypeDeclaration;
import cz.cuni.mff.d3s.autodebugger.runner.describetarget.NoRecordableTargetException.Kind;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

final class CapturableFieldSelector {

    private CapturableFieldSelector() {
    }

    /**
     * The class's own fields, then inherited ones that aren't private (package-private only from the same package) or
     * hidden by a field of the same name. Only static ones for a static method. Enum constants are left out.
     */
    static List<ResolvedFieldDeclaration> select(RecordableMethod method) throws NoRecordableTargetException {
        ResolvedReferenceTypeDeclaration ownerClass;
        List<ResolvedFieldDeclaration> allFields;
        try {
            ownerClass = method.ownerClass().resolve();
            // getAllFields skips ancestors it can't resolve, so this makes them fail instead of losing their fields
            ownerClass.getAncestors(false);
            allFields = ownerClass.getAllFields();
        } catch (UnsolvedSymbolException e) {
            throw new NoRecordableTargetException(Kind.UNRESOLVED, "The type " + e.getName() + ", a superclass or"
                    + " interface of the class of " + method.writtenSignature() + ", couldn't be resolved, so the"
                    + " fields it inherits aren't known. " + NoRecordableTargetException.UNRESOLVED_TYPE_HINT);
        } catch (LinkageError e) {
            // A superclass from a class folder is loaded to read its fields, which fails if a class it uses is missing
            throw new NoRecordableTargetException(Kind.UNRESOLVED, "A superclass or interface of the class of "
                    + method.writtenSignature() + " needs a class that isn't on the classpath (" + e.getMessage()
                    + "), so the fields it inherits aren't known. " + NoRecordableTargetException.UNRESOLVED_TYPE_HINT);
        }

        String ownerName = ownerClass.getQualifiedName();
        Set<String> enumConstantNames = ownerClass.isEnum()
                ? ownerClass.asEnum().getEnumConstants().stream().map(ResolvedEnumConstantDeclaration::getName)
                        .collect(Collectors.toSet())
                : Set.of();
        List<ResolvedFieldDeclaration> ownFieldsFirst = new ArrayList<>();
        allFields.stream().filter(field -> field.declaringType().getQualifiedName().equals(ownerName))
                .forEach(ownFieldsFirst::add);
        allFields.stream().filter(field -> !field.declaringType().getQualifiedName().equals(ownerName))
                .filter(field -> isAccessibleFromSubclass(field, ownerClass.getPackageName()))
                .forEach(ownFieldsFirst::add);

        boolean staticOnly = method.declaration().isStatic();
        Set<String> seenNames = new HashSet<>();
        List<ResolvedFieldDeclaration> capturable = new ArrayList<>();
        for (ResolvedFieldDeclaration field : ownFieldsFirst) {
            if (seenNames.add(field.getName()) && !enumConstantNames.contains(field.getName())
                    && (!staticOnly || isStaticField(field))) {
                capturable.add(field);
            }
        }
        return capturable;
    }

    /** Interface fields are static without the keyword, but JavaParser reads only the keywords written in the source. */
    static boolean isStaticField(ResolvedFieldDeclaration field) {
        return field.isStatic() || field.declaringType().isInterface();
    }

    private static boolean isAccessibleFromSubclass(ResolvedFieldDeclaration field, String subclassPackageName) {
        // Public without the keyword, as for isStaticField
        if (field.declaringType().isInterface()) {
            return true;
        }
        AccessSpecifier access = field.accessSpecifier();
        if (access == AccessSpecifier.PRIVATE) {
            return false;
        }
        return (access != AccessSpecifier.NONE) || field.declaringType().getPackageName().equals(subclassPackageName);
    }
}
