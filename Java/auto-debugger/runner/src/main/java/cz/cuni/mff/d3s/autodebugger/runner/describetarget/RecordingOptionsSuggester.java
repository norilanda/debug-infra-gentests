package cz.cuni.mff.d3s.autodebugger.runner.describetarget;

import java.io.File;
import java.io.IOException;
import java.nio.file.FileVisitOption;
import java.nio.file.FileVisitResult;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.SimpleFileVisitor;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.jar.Attributes;
import java.util.jar.JarFile;
import java.util.jar.Manifest;

/**
 * Proposes the {@code java} part of a recording configuration that has none yet, or lacks its jar because the program
 * wasn't built the first time, so the user needn't write it before the first recording: the source folder of the
 * target's file, and a jar in the workspace folder that holds the target's class. The full run starts the program with
 * {@code java -jar}, so a jar with a {@code Main-Class} comes first.
 */
final class RecordingOptionsSuggester {

    static final String SOURCE_KEY = "source";
    static final String JAR_KEY = "jar";

    /** Deep enough for the build output of a module of a module, e.g. {@code app/core/build/libs}. */
    private static final int MAX_SEARCH_DEPTH = 8;

    /** So a workspace full of library jars doesn't make describe-target slow. */
    private static final int MAX_JARS_OPENED = 500;

    /** So a big source tree doesn't make describe-target slow either: on {@code /mnt/c} each file costs a slow stat. */
    private static final int MAX_ENTRIES_VISITED = 20_000;

    /** Folders that hold sources, compiled classes or packages, never the program's jar. */
    private static final Set<String> SKIPPED_FOLDERS = Set.of("node_modules", "src", "classes", "generated-sources");

    /**
     * @param options what to store as the configuration's {@code java} part, paths relative to the workspace folder
     * @param notes   what couldn't be filled in and what to do about it, for the user
     */
    record SuggestedOptions(Map<String, String> options, List<String> notes) {
    }

    private record JarWithClass(Path path, boolean hasMainClass, long lastModified) {
    }

    /** @param searchStoppedEarly whether a limit stopped the search, so a jar may exist that it didn't see */
    private record JarSearch(List<JarWithClass> jarsWithClass, boolean searchStoppedEarly) {
    }

    private RecordingOptionsSuggester() {}

    /**
     * @param sourceFolder    the folder with the target class's package folders
     * @param binaryClassName the target's class, e.g. {@code com.example.Outer$Inner}
     */
    static SuggestedOptions suggest(Path workspaceFolder, Path sourceFolder, String binaryClassName)
            throws IOException {
        Path workspace = workspaceFolder.toAbsolutePath().normalize();
        Path source = sourceFolder.toAbsolutePath().normalize();
        Map<String, String> options = new LinkedHashMap<>();
        List<String> notes = new ArrayList<>();
        options.put(SOURCE_KEY, relativeToWorkspace(workspace, source));

        String classEntry = binaryClassName.replace('.', '/') + ".class";
        JarSearch search = jarsWithClass(workspace, classEntry);
        List<JarWithClass> jars = search.jarsWithClass();
        String searchStoppedNote = "The search for jars stopped after " + MAX_JARS_OPENED + " jars or "
                + MAX_ENTRIES_VISITED + " files in the workspace folder";
        if (jars.isEmpty()) {
            notes.add(search.searchStoppedEarly()
                    ? searchStoppedNote + " and found none that contains " + binaryClassName + ": set \"" + JAR_KEY
                            + "\" to the program's jar"
                    : "No jar in the workspace folder contains " + binaryClassName
                            + ": build the program, then set \"" + JAR_KEY + "\" to its jar");
            return new SuggestedOptions(options, notes);
        }

        JarWithClass chosen = jars.stream().min(preferredJarOrder(source)).orElseThrow();
        String chosenPath = relativeToWorkspace(workspace, chosen.path());
        options.put(JAR_KEY, chosenPath);
        if (!chosen.hasMainClass()) {
            notes.add(chosenPath + " has no Main-Class in its manifest, so it can't be started with java -jar: set \""
                    + JAR_KEY + "\" to the program's runnable jar");
        }
        if (jars.size() > 1) {
            notes.add(jars.size() + " jars contain " + binaryClassName + "; chose " + chosenPath
                    + ". Change \"" + JAR_KEY + "\" if it is the wrong one");
        }
        if (search.searchStoppedEarly()) {
            notes.add(searchStoppedNote + ", so it may have missed the program's jar. Change \"" + JAR_KEY
                    + "\" if " + chosenPath + " is the wrong one");
        }
        return new SuggestedOptions(options, notes);
    }

    /** {@code /w/args/src} in {@code /w} gives {@code args/src}; a path outside the workspace folder stays absolute. */
    static String relativeToWorkspace(Path workspace, Path path) {
        if (!path.startsWith(workspace)) {
            return path.toString();
        }
        String relative = workspace.relativize(path).toString().replace(File.separatorChar, '/');
        return relative.isEmpty() ? "." : relative;
    }

    /** Runnable jars first, then the one nearest the source folder (most of its path shared), then the newest. */
    private static Comparator<JarWithClass> preferredJarOrder(Path sourceFolder) {
        return Comparator.comparing((JarWithClass jar) -> !jar.hasMainClass())
                .thenComparing(jar -> -sharedPathLength(jar.path(), sourceFolder))
                .thenComparing(jar -> -jar.lastModified());
    }

    private static int sharedPathLength(Path a, Path b) {
        int shared = 0;
        while ((shared < a.getNameCount()) && (shared < b.getNameCount())
                && a.getName(shared).equals(b.getName(shared))) {
            shared++;
        }
        return shared;
    }

    private static JarSearch jarsWithClass(Path workspace, String classEntry) throws IOException {
        List<JarWithClass> found = new ArrayList<>();
        int[] jarsOpened = {0};
        int[] entriesVisited = {0};
        boolean[] stoppedEarly = {false};
        Files.walkFileTree(workspace, EnumSet.noneOf(FileVisitOption.class), MAX_SEARCH_DEPTH,
                new SimpleFileVisitor<>() {
                    @Override
                    public FileVisitResult preVisitDirectory(Path dir, BasicFileAttributes attributes) {
                        if (++entriesVisited[0] > MAX_ENTRIES_VISITED) {
                            stoppedEarly[0] = true;
                            return FileVisitResult.TERMINATE;
                        }
                        String name = dir.getFileName() == null ? "" : dir.getFileName().toString();
                        // Hidden folders hold tool caches (.git, .gradle), not the program's build output
                        boolean skipped = !dir.equals(workspace)
                                && (name.startsWith(".") || SKIPPED_FOLDERS.contains(name));
                        return skipped ? FileVisitResult.SKIP_SUBTREE : FileVisitResult.CONTINUE;
                    }

                    @Override
                    public FileVisitResult visitFile(Path file, BasicFileAttributes attributes) {
                        if (++entriesVisited[0] > MAX_ENTRIES_VISITED) {
                            stoppedEarly[0] = true;
                            return FileVisitResult.TERMINATE;
                        }
                        if (!file.getFileName().toString().endsWith(".jar")) {
                            return FileVisitResult.CONTINUE;
                        }
                        if (++jarsOpened[0] > MAX_JARS_OPENED) {
                            stoppedEarly[0] = true;
                            return FileVisitResult.TERMINATE;
                        }
                        try (JarFile jar = new JarFile(file.toFile())) {
                            if (jar.getEntry(classEntry) != null) {
                                found.add(new JarWithClass(file, hasMainClass(jar),
                                        attributes.lastModifiedTime().toMillis()));
                            }
                        } catch (IOException e) {
                            // Not a readable jar; it can't be the program's
                        }
                        return FileVisitResult.CONTINUE;
                    }

                    @Override
                    public FileVisitResult visitFileFailed(Path file, IOException e) {
                        return FileVisitResult.CONTINUE;
                    }
                });
        return new JarSearch(found, stoppedEarly[0]);
    }

    private static boolean hasMainClass(JarFile jar) throws IOException {
        Manifest manifest = jar.getManifest();
        return (manifest != null) && (manifest.getMainAttributes().getValue(Attributes.Name.MAIN_CLASS) != null);
    }
}
