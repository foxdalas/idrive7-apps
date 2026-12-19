/* Native on-ramp classification observed in CarPlay 036_010_004.
 * Pure scalar policy only: no BMW object layout, calls or process writes.
 */
#ifndef CARPLAY_BACKPORT_ON_RAMP_H
#define CARPLAY_BACKPORT_ON_RAMP_H
#include <stdint.h>

/* The caller must establish the native mode. Do not infer it from road text.
 * The two modes correspond to the converter's existing global boolean branch.
 */
enum cp_branch_mode { CP_MODE_UNKNOWN = 0, CP_MODE_FORK = 1, CP_MODE_HIGHWAY_IN = 2 };
enum cp_branch_result { CP_BRANCH_UNRESOLVED = 0, CP_BRANCH_OK = 1, CP_BRANCH_INVALID = 2 };
struct cp_branch_selection { enum cp_branch_result result; uint32_t branch_type; };

static inline struct cp_branch_selection cp_backport_on_ramp(
    enum cp_branch_mode mode, int angle_present, int16_t angle,
    int side_present, uint32_t side)
{
    struct cp_branch_selection out = { CP_BRANCH_UNRESOLVED, 0 };
    if (mode != CP_MODE_FORK && mode != CP_MODE_HIGHWAY_IN) return out;
    /* 036 only consults exit angle in the fork path. */
    if (mode == CP_MODE_FORK && angle_present) {
        if (angle < -180 || angle > 180) {
            out.result = CP_BRANCH_INVALID;
            return out;
        }
        if (angle != 0) {
            out.result = CP_BRANCH_OK;
            out.branch_type = angle < 0 ? 9 : 10; /* FORK_LEFT / FORK_RIGHT */
            return out;
        }
    }
    if (!side_present) side = 0; /* native helper defaults to its first value */
    if (side > 1) { out.result = CP_BRANCH_INVALID; return out; }
    out.result = CP_BRANCH_OK;
    /* Cinemo driving side: 0 right-hand traffic, 1 left-hand traffic. */
    out.branch_type = mode == CP_MODE_FORK ? (side == 0 ? 9 : 10) : (side == 0 ? 4 : 3);
    return out;
}
#endif
