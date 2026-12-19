#include "../patch/native/dashboard_telemetry.h"
#include <cassert>
#include <iostream>
int main() {
    std::string stat="12 (decoder with ) spaces)";
    for(unsigned i=0;i<19;++i)stat+=" 0";
    stat+=" 9876 0";
    assert(dashboard::start_ticks(stat)=="9876");
    assert(dashboard::start_ticks("bad").empty());
    dashboard::Telemetry telemetry("9876");
    telemetry.frame(18446744073709551615ULL);
    const auto text=telemetry.report(12,1500,1000,"{\"state\":\"shown\",\"target\":\"map\"}");
    assert(text.find("\"frameId\":\"18446744073709551615\"")!=std::string::npos);
    assert(text.find("\"frameAgeMs\":500")!=std::string::npos);
    assert(telemetry.report(12,100,200,"{}").find("\"frameAgeMs\":-1")!=std::string::npos);
    std::cout << "Decoder telemetry preserves frame IDs, process identity and frame age\n";
}
