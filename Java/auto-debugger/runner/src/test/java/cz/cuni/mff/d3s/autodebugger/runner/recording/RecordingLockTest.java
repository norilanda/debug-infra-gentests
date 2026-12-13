package cz.cuni.mff.d3s.autodebugger.runner.recording;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RecordingLockTest {

    @TempDir
    Path folder;

    @Test
    void takesOverALockLeftByAProcessThatIsGoneOrByAnEarlierProcessWithTheSameId() throws Exception {
        Path lockFile = folder.resolve("record.lock");
        long ownPid = ProcessHandle.current().pid();

        for (String leftOwner : new String[] {"2147483647 2026-01-01T00:00:00Z", ownPid + " 2000-01-01T00:00:00Z"}) {
            Files.writeString(lockFile, leftOwner);
            try (RecordingLock lock = RecordingLock.tryAcquire(lockFile)) {
                assertNotNull(lock, leftOwner);
            }
            assertTrue(Files.notExists(lockFile));
        }
    }

    @Test
    void countsALockWithoutOwnerAsHeldOnlyWhileItsOwnerMayStillBeWritingIt() throws Exception {
        Path lockFile = Files.createFile(folder.resolve("record.lock"));

        assertNull(RecordingLock.tryAcquire(lockFile));

        Files.setLastModifiedTime(lockFile,
                FileTime.from(Instant.now().minus(RecordingLock.OWNER_WRITE_TIME).minusSeconds(1)));
        try (RecordingLock lock = RecordingLock.tryAcquire(lockFile)) {
            assertNotNull(lock);
        }
    }

    @Test
    void countsALiveProcessWithoutRecordedStartTimeAsHoldingTheLock() throws Exception {
        Path lockFile = Files.writeString(folder.resolve("record.lock"),
                String.valueOf(ProcessHandle.current().pid()));

        assertNull(RecordingLock.tryAcquire(lockFile));
    }

    @Test
    void removesAStaleLockButPutsBackALockAnotherRecordingCreatedMeanwhile() throws Exception {
        Path lockFile = folder.resolve("record.lock");

        Files.writeString(lockFile, "2147483647 2026-01-01T00:00:00Z");
        assertTrue(RecordingLock.removeIfStillHeldBy(lockFile, "2147483647 2026-01-01T00:00:00Z"));
        assertTrue(Files.notExists(lockFile));

        Files.writeString(lockFile, "4242 2026-12-13T15:21:09.870Z");
        assertFalse(RecordingLock.removeIfStillHeldBy(lockFile, "2147483647 2026-01-01T00:00:00Z"));
        assertEquals("4242 2026-12-13T15:21:09.870Z", Files.readString(lockFile));
        try (var files = Files.list(folder)) {
            assertEquals(1, files.count());
        }
    }
}
