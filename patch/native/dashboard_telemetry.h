#ifndef DASHBOARD_TELEMETRY_H
#define DASHBOARD_TELEMETRY_H
#include <cstdint>
#include <fstream>
#include <sstream>
#include <string>

namespace dashboard {
inline std::string start_ticks(const std::string &stat) {
    const auto end = stat.rfind(')');
    if (end == std::string::npos) return "";
    std::istringstream input(stat.substr(end + 1));
    std::string token;
    for (unsigned i = 0; i <= 19; ++i) if (!(input >> token)) return "";
    if (token.empty() || token.find_first_not_of("0123456789") != std::string::npos) return "";
    return token;
}
inline std::string own_start() {
    std::ifstream file("/proc/self/stat");
    std::string line;
    std::getline(file, line);
    return start_ticks(line);
}
class Telemetry {
    std::string start_;
    uint64_t frame_ = 0;
public:
    explicit Telemetry(const std::string &start = own_start()) : start_(start) {}
    void frame(uint64_t id) { frame_ = id; }
    // feed is the upstream's already-encoded status JSON. No pixels, route
    // text, locations or phone payloads are exported.
    std::string report(int pid, int64_t now, int64_t last, const std::string &feed) const {
        const int64_t age = last > 0 && last <= now ? now - last : -1;
        return "{\"version\":1,\"pid\":" + std::to_string(pid) +
            ",\"startTicks\":\"" + start_ + "\",\"frameId\":\"" + std::to_string(frame_) +
            "\",\"frameAgeMs\":" + std::to_string(age) + ",\"feed\":" + feed + "}";
    }
};
}
#endif
