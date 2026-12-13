/** Finds a stored target's method among the editor's document symbols, without VS Code types. */

/** A method, constructor or function from the editor's document symbols, children before their next sibling. */
export interface ProcedureSymbol {
    /** As the language extension gives it, e.g. `add(int, int)` or `add`. */
    name: string;
    /** The name of the class or other symbol around it, e.g. `Helper`; `undefined` at the top level. */
    containerName: string | undefined;
    /** A line inside the method, counted from 0, so the backend selects it. */
    line: number;
}

/**
 * The symbol of the method that `displayName` names, e.g. `Calculator.Helper.add(int, int)`. The best match has the
 * name with its parameter types (`add(int, int)`, spaces ignored) and sits in the class named last (`Helper`), so a
 * nested class's method isn't mistaken for the outer one's. Then a symbol with only one of the two, then only the name.
 * Overloads can't be told apart when the language gives no parameter types. `undefined` when none is named so.
 */
export function findTargetSymbol<FoundSymbol extends ProcedureSymbol>(
    symbols: readonly FoundSymbol[],
    displayName: string,
): FoundSymbol | undefined {
    const parametersStart = displayName.includes('(')
        ? displayName.indexOf('(')
        : displayName.length;
    const qualifiedName = displayName.slice(0, parametersStart);
    const lastDot = qualifiedName.lastIndexOf('.');
    const methodName = qualifiedName.slice(lastDot + 1);
    const className = lastDot >= 0 ? innermostName(qualifiedName.slice(0, lastDot)) : undefined;
    const nameWithParameters = withoutSpaces(methodName + displayName.slice(parametersStart));

    const hasParameters = (s: ProcedureSymbol) => withoutSpaces(s.name) === nameWithParameters;
    const hasName = (s: ProcedureSymbol) =>
        s.name === methodName || s.name.startsWith(`${methodName}(`);
    const inClass = (s: ProcedureSymbol) =>
        className === undefined ||
        (s.containerName !== undefined && innermostName(s.containerName) === className);
    return (
        symbols.find((s) => hasParameters(s) && inClass(s)) ??
        symbols.find(hasParameters) ??
        symbols.find((s) => hasName(s) && inClass(s)) ??
        symbols.find(hasName)
    );
}

/** The last part of a dotted name without type parameters, e.g. `Helper` for `Calculator.Helper<T>`. */
function innermostName(name: string): string {
    let withoutTypeParameters = name;
    // Innermost first, so nested ones like `Map<String, List<T>>` go too
    while (/<[^<>]*>/.test(withoutTypeParameters)) {
        withoutTypeParameters = withoutTypeParameters.replace(/<[^<>]*>/g, '');
    }
    return withoutTypeParameters.slice(withoutTypeParameters.lastIndexOf('.') + 1);
}

function withoutSpaces(text: string): string {
    return text.replace(/\s+/g, '');
}
