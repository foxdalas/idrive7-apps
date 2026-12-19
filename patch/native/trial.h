/* SPDX-License-Identifier: GPL-3.0-or-later
 * One attempt per explicit arm, persisted before any memory mutation. The
 * original executable's matching build-id is checked before calling this.
 */
#ifndef CARPLAY_RESEARCH_TRIAL_H
#define CARPLAY_RESEARCH_TRIAL_H
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/file.h>
#include <sys/stat.h>
#include <unistd.h>
static int research_ready(void) {
    const char *path = getenv("CARPLAY_RESEARCH_READY");
    if (!path) return 1; /* stock-presentation experiment has no external decoder */
    const char *expected = getenv("CARPLAY_RESEARCH_DECODER");
    if (!expected || !*expected) return 0;
    int fd = open(path, O_RDONLY | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return 0;
    char text[4096], procpath[64], executable[4096];
    ssize_t n = read(fd, text, sizeof text - 1); close(fd);
    if (n <= 0) return 0;
    text[n] = 0;
    long pid = 0;
    if (sscanf(text, "pid: %ld\n", &pid) != 1 || pid <= 1 || pid > 2147483647L ||
        !strstr(text, "\navb: joined media_transport.avb_streaming.15\n")) return 0;
    snprintf(procpath, sizeof procpath, "/proc/%ld/exe", pid);
    n = readlink(procpath, executable, sizeof executable - 1);
    if (n <= 0) return 0;
    executable[n] = 0;
    return strcmp(executable, expected) == 0;
}
static int research_trial(const char *path) {
    if (!research_ready()) { errno = EAGAIN; return -1; }
    if (!path || !*path) { errno = EACCES; return -1; }
    int fd = open(path, O_RDWR | O_CLOEXEC | O_NOFOLLOW);
    if (fd < 0) return -1;
    int result = -1;
    struct stat s;
    char text[6];
    if (flock(fd, LOCK_EX | LOCK_NB) != 0) goto done;
    if (fstat(fd, &s) != 0) goto done;
    if (!S_ISREG(s.st_mode) || s.st_uid != geteuid() || (s.st_mode & 0777) != 0600 || s.st_nlink != 1 || s.st_size != 6) {
        errno = EACCES; goto done;
    }
    if (pread(fd, text, sizeof text, 0) != (ssize_t)sizeof text || memcmp(text, "armed\n", sizeof text) != 0) {
        errno = EACCES; goto done;
    }
    if (pwrite(fd, "spent\n", sizeof text, 0) != (ssize_t)sizeof text || fsync(fd) != 0) goto done;
    result = 0;
done:
    { int saved = errno; close(fd); errno = saved; }
    return result;
}
#endif
