"""Confine this process with Landlock, seccomp and rlimits, then become the tool.

Run as `python -I confine.py <config.json> -- <argv>`. Exits 126 without running anything if any
part cannot be applied. Linux x86_64 only.
"""

import ctypes
import json
import os
import resource
import signal
import struct
import sys

SYS_LANDLOCK_CREATE_RULESET = 444
SYS_LANDLOCK_ADD_RULE = 445
SYS_LANDLOCK_RESTRICT_SELF = 446
PR_SET_PDEATHSIG = 1
PR_SET_NO_NEW_PRIVS = 38
PR_SET_SECCOMP = 22
SECCOMP_MODE_FILTER = 2
AUDIT_ARCH_X86_64 = 0xC000003E

#: Landlock file system rights, by bit.
EXECUTE, WRITE_FILE, READ_FILE, READ_DIR = 1, 2, 4, 8
TRUNCATE = 1 << 14
READ_ONLY = EXECUTE | READ_FILE | READ_DIR
#: Rights that make sense on a file, as opposed to a folder.
FILE_RIGHTS = EXECUTE | WRITE_FILE | READ_FILE | TRUNCATE | (1 << 15)

#: socket, ptrace, setpgid, setsid, process_vm_readv/writev, io_uring_setup, mount, unshare,
#: setns, bpf, userfaultfd, perf_event_open. Without setpgid and setsid, every child stays in
#: the process group the runner kills.
DENIED_SYSCALLS = (41, 101, 109, 112, 310, 311, 425, 165, 272, 308, 321, 323, 298)

libc = ctypes.CDLL(None, use_errno=True)


def check(result: int, what: str) -> int:
    if result < 0:
        number = ctypes.get_errno()
        raise OSError(number, f"{what}: {os.strerror(number)}")
    return result


class RulesetAttr(ctypes.Structure):
    _fields_ = (("fs", ctypes.c_uint64), ("net", ctypes.c_uint64), ("scoped", ctypes.c_uint64))


class PathBeneathAttr(ctypes.Structure):
    _pack_ = 1
    _fields_ = (("allowed", ctypes.c_uint64), ("parent_fd", ctypes.c_int32))


class SockFprog(ctypes.Structure):
    _fields_ = (("length", ctypes.c_ushort), ("filter", ctypes.c_void_p))


def abi_version() -> int:
    return libc.syscall(SYS_LANDLOCK_CREATE_RULESET, None, 0, 1)


def landlock(read: list[str], write: list[str]) -> None:
    abi = abi_version()
    # Below 4 TCP cannot be restricted, and below 6 a tool could signal the runner.
    if abi < 6:
        raise OSError(f"Landlock ABI {abi} is too old; 6 is needed")
    all_fs = (1 << 16) - 1
    attr = RulesetAttr(fs=all_fs, net=0b11, scoped=0b11)
    ruleset = check(
        libc.syscall(SYS_LANDLOCK_CREATE_RULESET, ctypes.byref(attr), ctypes.sizeof(attr), 0),
        "create ruleset",
    )
    rules = [(path, READ_ONLY) for path in read] + [(path, all_fs) for path in write]
    rules += [("/dev/null", READ_FILE | WRITE_FILE), ("/dev/urandom", READ_FILE)]
    for path, allowed in rules:
        if not os.path.exists(path):
            continue
        fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
        if not os.path.isdir(path):
            allowed &= FILE_RIGHTS
        rule = PathBeneathAttr(allowed=allowed, parent_fd=fd)
        check(
            libc.syscall(SYS_LANDLOCK_ADD_RULE, ruleset, 1, ctypes.byref(rule), 0),
            f"add rule {path}",
        )
        os.close(fd)
    check(libc.syscall(SYS_LANDLOCK_RESTRICT_SELF, ruleset, 0), "restrict")
    os.close(ruleset)


def seccomp() -> None:
    """Refuse sockets of every kind (Landlock alone leaves UDP and Unix sockets open)."""
    load, jeq, jge, ret = 0x20, 0x15, 0x35, 0x06
    allow, kill, refuse = 0x7FFF0000, 0x80000000, 0x00050000 | 1  # errno EPERM

    def op(code: int, value: int, yes: int = 0, no: int = 0) -> bytes:
        return struct.pack("HBBI", code, yes, no, value)

    program = [
        op(load, 4),  # architecture
        op(jeq, AUDIT_ARCH_X86_64, yes=1),
        op(ret, kill),
        op(load, 0),  # syscall number
        op(jge, 0x40000000, no=1),  # the x32 numbers would slip past the list
        op(ret, kill),
    ]
    for number in DENIED_SYSCALLS:
        program += [op(jeq, number, no=1), op(ret, refuse)]
    program.append(op(ret, allow))
    code = ctypes.create_string_buffer(b"".join(program))
    fprog = SockFprog(len(program), ctypes.cast(code, ctypes.c_void_p))
    check(libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.byref(fprog), 0, 0), "seccomp")


def user_threads() -> int:
    total = 0
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            if os.stat(f"/proc/{entry}").st_uid == os.getuid():
                total += len(os.listdir(f"/proc/{entry}/task"))
        except OSError:
            continue
    return total


def main() -> None:
    config_path, separator, *argv = sys.argv[1:]
    if separator != "--" or not argv:
        sys.exit(126)
    try:
        # If the scanner dies, so does this: nothing else would hold the time and memory limits.
        check(libc.prctl(PR_SET_PDEATHSIG, signal.SIGKILL, 0, 0, 0), "death signal")
        with open(config_path, encoding="utf-8") as stream:
            config = json.load(stream)
        # The kernel counts processes per user, so the cap sits on top of what already runs.
        tasks = user_threads() + config["tasks"]
        resource.setrlimit(resource.RLIMIT_NPROC, (tasks, tasks))
        for limit, value in (
            (resource.RLIMIT_AS, config["address_space_mb"] * 1024 * 1024),
            (resource.RLIMIT_FSIZE, config["file_mb"] * 1024 * 1024),
            (resource.RLIMIT_CPU, config["seconds"] * 2),
            (resource.RLIMIT_CORE, 0),
        ):
            resource.setrlimit(limit, (value, value))
        os.chdir(config["cwd"])
        check(libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0), "no_new_privs")
        landlock(config["read"], config["write"])
        seccomp()
    except (OSError, ValueError, KeyError) as error:
        print(f"confine: {error}", file=sys.stderr)
        sys.exit(126)
    os.execve(argv[0], argv, config["env"])  # noqa: S606


if __name__ == "__main__":
    main()
