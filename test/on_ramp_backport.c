#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include "../patch/backports/on_ramp.h"
int main(void) {
    int angle, side;
    /* Independent transcription of the 036 uint16 cmp/jbe/jae branch. */
    for (angle = -32768; angle <= 32767; ++angle) {
        uint16_t bits = (uint16_t)angle;
        struct cp_branch_selection s = cp_backport_on_ramp(CP_MODE_FORK,1,(int16_t)angle,0,0);
        if ((uint16_t)(bits - 1) <= 0xb3) {
            assert(s.result == CP_BRANCH_OK && s.branch_type == 10);
        } else if (bits >= 0xff4c) {
            assert(s.result == CP_BRANCH_OK && s.branch_type == 9);
        } else if (bits == 0) {
            assert(s.result == CP_BRANCH_OK && s.branch_type == 9);
        } else assert(s.result == CP_BRANCH_INVALID && s.branch_type == 0);
        for (side = 0; side <= 1; ++side) {
            s = cp_backport_on_ramp(CP_MODE_HIGHWAY_IN,1,(int16_t)angle,1,(uint32_t)side);
            assert(s.result == CP_BRANCH_OK && s.branch_type == (side == 0 ? 4U : 3U));
        }
    }
    for (side = 0; side <= 1; ++side) {
        struct cp_branch_selection a = cp_backport_on_ramp(CP_MODE_FORK,0,999,1,(uint32_t)side);
        struct cp_branch_selection b = cp_backport_on_ramp(CP_MODE_FORK,1,0,1,(uint32_t)side);
        assert(a.result == CP_BRANCH_OK && a.branch_type == (side == 0 ? 9U : 10U));
        assert(a.result == b.result && a.branch_type == b.branch_type);
    }
    assert(cp_backport_on_ramp(CP_MODE_UNKNOWN,1,90,1,0).result == CP_BRANCH_UNRESOLVED);
    assert(cp_backport_on_ramp(CP_MODE_FORK,0,0,1,2).result == CP_BRANCH_INVALID);
    puts("036 on-ramp policy: all 65536 signed angles, side fallback and mode isolation passed");
    return 0;
}
