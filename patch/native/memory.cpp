// Linux x86-64 helper. No disk writes. Reads CPMEM001 from stdin, freezes every
// thread of an explicitly selected process, validates all regions before any
// write, and restores the pre-transaction bytes if a write/readback fails.
#include <algorithm>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <iostream>
#include <iterator>
#include <limits>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#include <fcntl.h>
#include <unistd.h>
#include <sys/stat.h>
#ifdef __linux__
#include <dirent.h>
#include <signal.h>
#include <sys/ptrace.h>
#include <sys/wait.h>
#include <sys/sysmacros.h>
#endif

#include "transaction.h"
struct Request { Bytes image; std::vector<Edit> edits; };
static void require(bool ok, const char* message) { if (!ok) throw std::runtime_error(message); }
static Bytes readBytes(std::istream& in, size_t n) {
    Bytes b(n); in.read(reinterpret_cast<char*>(b.data()), n);
    require(size_t(in.gcount()) == n, "truncated helper request"); return b;
}
static uint64_t number(std::istream& in, size_t n) {
    auto b = readBytes(in, n); uint64_t v = 0;
    for (size_t i = 0; i < n; ++i) v |= uint64_t(b[i]) << (8*i);
    return v;
}
static Request readRequest(std::istream& in) {
    auto magic = readBytes(in, 8);
    require(std::string(magic.begin(), magic.end()) == "CPMEM001", "bad request magic");
    auto size = number(in, 4), count = number(in, 4);
    require(size >= 64 && size <= 128*1024*1024 && count > 0 && count <= 256, "request limits exceeded");
    Request r; r.image = readBytes(in, size);
    require(std::memcmp(r.image.data(), "\177ELF\2\1\1", 7) == 0 && r.image[18] == 62 && r.image[19] == 0,
            "reference must be x86-64 ELF");
    for (size_t i = 0; i < count; ++i) {
        Edit e; e.offset = number(in, 8); auto n = number(in, 4);
        require(n > 0 && n <= 65536 && e.offset <= size && n <= size-e.offset, "edit outside reference");
        e.from = readBytes(in, n); e.to = readBytes(in, n);
        require(e.from != e.to, "no-op edit");
        require(std::equal(e.from.begin(), e.from.end(), r.image.begin()+e.offset), "reference is not stock");
        r.edits.push_back(e);
    }
    require(in.peek() == std::char_traits<char>::eof(), "trailing request bytes");
    std::sort(r.edits.begin(), r.edits.end(), [](const Edit& a, const Edit& b) { return a.offset < b.offset; });
    for (size_t i=1; i<r.edits.size(); ++i)
        require(r.edits[i-1].offset+r.edits[i-1].from.size() <= r.edits[i].offset, "overlapping edits");
    return r;
}

#ifdef __linux__
struct FD {
    int fd;
    explicit FD(int f): fd(f) { require(fd >= 0, "cannot open reference or process memory"); }
    ~FD() { close(fd); }
    FD(const FD&) = delete; FD& operator=(const FD&) = delete;
};
static std::string proc(pid_t pid, const char* suffix) { return "/proc/"+std::to_string(pid)+"/"+suffix; }
static std::set<pid_t> threads(pid_t pid) {
    DIR* dir = opendir(proc(pid,"task").c_str()); require(dir, "cannot enumerate threads");
    std::set<pid_t> out;
    while (auto e = readdir(dir)) {
        char* end; long id = strtol(e->d_name, &end, 10);
        if (*end == 0 && id > 0 && id <= std::numeric_limits<pid_t>::max()) out.insert(pid_t(id));
    }
    closedir(dir); require(!out.empty(), "target has no threads"); return out;
}
struct Frozen {
    std::set<pid_t> attached;
    pid_t pid; bool keepStopped = false;
    explicit Frozen(pid_t p): pid(p) {}
    void freeze() {
        // Bound retries: a process continually creating threads is refused.
        for (int pass=0; pass<16; ++pass) {
            auto ids = threads(pid);
            for (auto tid: ids) if (!attached.count(tid)) {
                require(ptrace(PTRACE_SEIZE,tid,nullptr,nullptr) == 0, "cannot seize thread (permissions/debugger?)");
                attached.insert(tid);
                require(ptrace(PTRACE_INTERRUPT,tid,nullptr,nullptr) == 0, "cannot interrupt thread");
                int status=0; pid_t got;
                do { got = waitpid(tid,&status,__WALL); } while (got < 0 && errno == EINTR);
                require(got == tid && WIFSTOPPED(status) && (status >> 16) == PTRACE_EVENT_STOP,
                        "thread did not enter ptrace event stop");
            }
            if (threads(pid) == attached) return;
        }
        throw std::runtime_error("thread set did not stabilize");
    }
    ~Frozen() {
        if (keepStopped) kill(pid,SIGSTOP);
        for (auto tid: attached)
            if (ptrace(PTRACE_DETACH,tid,nullptr,nullptr) != 0 && errno != ESRCH)
                std::cerr << "warning: cannot detach thread " << tid << "; inspect target\n";
    }
};
static struct stat identity(int fd) { struct stat s{}; require(fstat(fd,&s)==0,"cannot stat executable"); return s; }
static void matchExecutable(pid_t pid, const struct stat& expected) {
    FD actual(open(proc(pid,"exe").c_str(),O_RDONLY)); auto s=identity(actual.fd);
    require(s.st_dev==expected.st_dev && s.st_ino==expected.st_ino, "PID executable differs from reference file");
}
static Bytes readAt(int fd, uint64_t address, size_t size) {
    require(address <= uint64_t(std::numeric_limits<off_t>::max())-size, "address overflow");
    Bytes b(size); size_t done=0;
    while (done<size) {
        ssize_t n=pread(fd,b.data()+done,size-done,off_t(address+done));
        if (n<0 && errno==EINTR) continue;
        require(n>0,"memory/reference read failed"); done+=size_t(n);
    }
    return b;
}
static void writeAt(int fd, uint64_t address, const Bytes& b) {
    size_t done=0;
    while (done<b.size()) {
        ssize_t n=pwrite(fd,b.data()+done,b.size()-done,off_t(address+done));
        if (n<0 && errno==EINTR) continue;
        require(n>0,"memory write failed"); done+=size_t(n);
    }
}
static void resolve(pid_t pid, const struct stat& exe, std::vector<Edit>& edits) {
    std::ifstream maps(proc(pid,"maps")); require(bool(maps),"cannot read process maps");
    std::vector<unsigned> matches(edits.size(),0); std::string line;
    while (std::getline(maps,line)) {
        unsigned long long lo,hi,offset,inode; unsigned maj,min; char perms[5]{};
        require(sscanf(line.c_str(),"%llx-%llx %4s %llx %x:%x %llu", &lo,&hi,perms,&offset,&maj,&min,&inode)==7,
                "malformed process mapping");
        if (inode!=exe.st_ino || maj!=major(exe.st_dev) || min!=minor(exe.st_dev)) continue;
        require(hi>lo,"invalid mapping range");
        for (size_t i=0;i<edits.size();++i) {
            auto& e=edits[i];
            if(e.offset>=offset && e.offset-offset<hi-lo && e.from.size()<=hi-lo-(e.offset-offset)) {
                require(perms[0]=='r' && perms[3]=='p',"edit requires readable private mapping");
                e.address=lo+(e.offset-offset); ++matches[i];
            }
        }
    }
    for (auto n: matches) require(n==1,"edit has no unique file-backed mapping");
}
struct BlockSignals {
    sigset_t previous{};
    BlockSignals() {
        sigset_t blocked; sigemptyset(&blocked);
        for(int signal: {SIGINT,SIGTERM,SIGHUP,SIGPIPE}) sigaddset(&blocked,signal);
        require(sigprocmask(SIG_BLOCK,&blocked,&previous)==0,"cannot block interruption signals");
    }
    ~BlockSignals() { sigprocmask(SIG_SETMASK,&previous,nullptr); }
};
static int operate(const std::string& mode, pid_t pid, const char* path, Request& r) {
    require(pid>1 && pid!=getpid() && pid!=getppid(),"refusing PID 1, helper or parent");
    FD reference(open(path,O_RDONLY)); auto exe=identity(reference.fd);
    require(uint64_t(exe.st_size)==r.image.size() && readAt(reference.fd,0,r.image.size())==r.image,
            "reference changed since validation");
    matchExecutable(pid,exe);
    BlockSignals signals;
    Frozen frozen(pid); frozen.freeze(); matchExecutable(pid,exe);
    resolve(pid,exe,r.edits);
    FD memory(open(proc(pid,"mem").c_str(),mode=="verify"?O_RDONLY:O_RDWR));
    bool original=false,patched=false,unknown=false;
    for(auto& e:r.edits) {
        e.before=readAt(memory.fd,e.address,e.from.size());
        original |= e.before==e.from; patched |= e.before==e.to;
        unknown |= e.before!=e.from && e.before!=e.to;
    }
    std::string state=unknown?"unknown":original&&patched?"partial":patched?"patched":"original";
    if(mode=="verify") { std::cout << state << '\n'; return unknown?12:original&&patched?11:patched?0:10; }
    bool rollbackFailed=false;
    try {
        transaction(r.edits,mode=="overlay",
            [&](uint64_t at,size_t n) { return readAt(memory.fd,at,n); },
            [&](uint64_t at,const Bytes& bytes) { writeAt(memory.fd,at,bytes); },rollbackFailed);
    } catch(...) {
        if(rollbackFailed) {
            frozen.keepStopped=true;
            std::cerr << "ROLLBACK FAILED: target left group-stopped; manual recovery required\n";
        }
        throw;
    }
    std::cout << (mode=="overlay"?"patched":"original") << '\n'; return 0;
}
#endif

int main(int argc,char** argv) {
    try {
        require(argc==4,"usage: memory-helper verify|overlay|revert PID reference-file");
        std::string mode(argv[1]);
        require(mode=="verify"||mode=="overlay"||mode=="revert","invalid mode");
        std::string pidText(argv[2]);
        require(!pidText.empty() && pidText.find_first_not_of("0123456789")==std::string::npos,"invalid PID");
        auto pid=std::stoull(pidText); require(pid>1 && pid<=2147483647,"invalid PID");
        auto r=readRequest(std::cin);
#ifdef __linux__
        return operate(mode,pid_t(pid),argv[3],r);
#else
        (void)r;
        throw std::runtime_error("live memory operations require Linux; no process was accessed");
#endif
    } catch(const std::exception& e) { std::cerr << "error: " << e.what() << '\n'; return 1; }
}
