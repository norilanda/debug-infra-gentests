package cz.cuni.mff.d3s.autodebugger.runner.recording;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.UserPrincipal;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

/**
 * One recording at a time per machine, since DiSL uses fixed ports. The lock is a file created atomically, holding the
 * owner's process id and start time. Not {@code FileChannel.tryLock}: on WSL 1 its locks don't exclude other
 * processes. A lock whose process is gone (e.g. a cancelled recording was killed) counts as free.
 */
final class RecordingLock implements AutoCloseable {

    static final Path DEFAULT_LOCK_FILE = Path.of(System.getProperty("java.io.tmpdir"), "auto-debugger-record.lock");

    static final Duration OWNER_WRITE_TIME = Duration.ofSeconds(5);
    private static final String UNKNOWN_START = "unknown";

    private final Path lockFile;
    private final String owner;

    private RecordingLock(Path lockFile, String owner) {
        this.lockFile = lockFile;
        this.owner = owner;
    }

    /** @return the lock, or null at once when another live process holds it */
    static RecordingLock tryAcquire(Path lockFile) throws IOException {
        String owner = describe(ProcessHandle.current());
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                Files.writeString(lockFile, owner, StandardCharsets.UTF_8, StandardOpenOption.CREATE_NEW,
                        StandardOpenOption.WRITE);
                return new RecordingLock(lockFile, owner);
            } catch (FileAlreadyExistsException e) {
                String recordedOwner = readOwner(lockFile);
                if (recordedOwner == null) {
                    continue;
                }
                if (isHeldByLiveProcess(lockFile, recordedOwner) || !removeIfStillHeldBy(lockFile, recordedOwner)) {
                    return null;
                }
            }
        }
        return null;
    }

    @Override
    public void close() throws IOException {
        if (owner.equals(readOwner(lockFile))) {
            Files.deleteIfExists(lockFile);
        }
    }

    /**
     * Removes the lock file if it still holds {@code staleOwner}. It is moved aside and checked there, because another
     * recording may have taken over the same stale lock and created its own since it was read.
     *
     * @return false when the file had become another recording's lock, which is put back
     */
    static boolean removeIfStillHeldBy(Path lockFile, String staleOwner) throws IOException {
        Path movedAside = lockFile.resolveSibling(
                lockFile.getFileName() + "." + ProcessHandle.current().pid() + ".stale");
        try {
            Files.move(lockFile, movedAside, StandardCopyOption.ATOMIC_MOVE);
        } catch (NoSuchFileException e) {
            return true;
        }
        if (staleOwner.equals(readOwner(movedAside))) {
            Files.deleteIfExists(movedAside);
            return true;
        }
        try {
            // A hard link doesn't replace a lock that a third recording created meanwhile
            Files.createLink(lockFile, movedAside);
        } catch (FileAlreadyExistsException e) {
            // That third recording holds the lock now
        } catch (UnsupportedOperationException | IOException e) {
            Files.move(movedAside, lockFile);
        }
        Files.deleteIfExists(movedAside);
        return false;
    }

    private static boolean isHeldByLiveProcess(Path lockFile, String recordedOwner) throws IOException {
        if (!isOwnedByCurrentUser(lockFile)) {
            // Another user's processes may be hidden from us, and the temp folder wouldn't let us remove their file
            return true;
        }
        String[] pidAndStart = recordedOwner.trim().split(" ", 2);
        Optional<ProcessHandle> process;
        try {
            process = ProcessHandle.of(Long.parseLong(pidAndStart[0]));
        } catch (NumberFormatException e) {
            return isNewerThan(lockFile, OWNER_WRITE_TIME);
        }
        if (process.isEmpty() || !process.get().isAlive()) {
            return false;
        }
        // The start time tells a reused process id from the recording that held it; without one, assume it's the same
        String recordedStart = (pidAndStart.length > 1) ? pidAndStart[1] : UNKNOWN_START;
        Optional<Instant> start = process.get().info().startInstant();
        return start.isEmpty() || recordedStart.equals(UNKNOWN_START) || start.get().toString().equals(recordedStart);
    }

    private static boolean isOwnedByCurrentUser(Path file) {
        try {
            UserPrincipal currentUser = file.getFileSystem().getUserPrincipalLookupService()
                    .lookupPrincipalByName(System.getProperty("user.name"));
            return Files.getOwner(file).equals(currentUser);
        } catch (IOException | UnsupportedOperationException e) {
            return true;
        }
    }

    private static boolean isNewerThan(Path file, Duration age) throws IOException {
        try {
            Instant modified = Files.getLastModifiedTime(file).toInstant();
            return modified.isAfter(Instant.now().minus(age));
        } catch (NoSuchFileException e) {
            return false;
        }
    }

    /** {@code <pid> <start time>}, e.g. {@code 4242 2026-12-13T15:21:09.870Z}. */
    private static String describe(ProcessHandle process) {
        String start = process.info().startInstant().map(Instant::toString).orElse(UNKNOWN_START);
        return process.pid() + " " + start;
    }

    private static String readOwner(Path lockFile) throws IOException {
        try {
            return Files.readString(lockFile, StandardCharsets.UTF_8);
        } catch (NoSuchFileException e) {
            return null;
        }
    }
}
