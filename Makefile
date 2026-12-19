.DEFAULT_GOAL := test
.PHONY: test dashboard-test rhmi-test
# Offline checks only; these targets never start a bench or apply a patch.
test: dashboard-test patch-test

dashboard-test:
	node test/log_share.js
	node test/store_package.js
	node test/store_target.js
	node test/store_install.js
	node test/package.js
	node test/status.js
	node test/monitor.js
	node test/stream.js
	node test/session.js
	node test/render_plan.js
	node test/junction.js
	node test/maneuvers.js
	node test/maneuver_session.js
	node test/lanes.js
	node test/native_guidance.js
	node test/route_identity.js
	node test/capture_save.js
	node test/patch_control.js

rhmi-test:
	test -n "$(LOCAL_X_CALL_4_25_3_TGZ)"
	node test/rhmi.js "$(LOCAL_X_CALL_4_25_3_TGZ)"
	TEST_CACHE=1 TEST_EXPIRED=1 node test/rhmi.js "$(LOCAL_X_CALL_4_25_3_TGZ)"

.PHONY: patch-test patch-helper
patch-helper:
	mkdir -p build
	$(CXX) -std=c++14 -O2 -Wall -Wextra -Werror patch/native/memory.cpp -o build/carplay-memory

patch-test:
	node test/patch.js
	node test/elf.js
	node test/cli_errors.js
	node test/verify_codes.js
	node test/output_safety.js
	node test/patch_refusals.js
	node test/variant.js
	node test/live.js
	node test/activation.js
	node test/metadata.js
	node test/on_ramp.js
	node test/on_ramp_defaults.js
	mkdir -p build
	$(CC) -std=c99 -Wall -Wextra -Werror test/on_ramp_backport.c -o build/on-ramp-backport-test
	build/on-ramp-backport-test
	node test/preload_protocol.js
	node test/arm.js
	node test/control_state.js
	node test/control_persistence.js
	node test/control_protocol.js
	node test/control_observe.js
	node test/deploy.js
	node test/video_telemetry.js
	$(CXX) -std=c++14 -Wall -Wextra -Werror test/video_telemetry.cpp -o build/video-telemetry-test
	build/video-telemetry-test
	node test/real_binaries.js
	mkdir -p build
	$(CXX) -std=c++14 -Wall -Wextra -Werror test/memory_transaction.cpp -o build/memory-transaction-test
	build/memory-transaction-test
	$(CC) -std=gnu99 -Wall -Wextra -Werror test/trial.c -o build/trial-test
	build/trial-test

.PHONY: patch-preload
# Linux target toolchain only. This builds a library; it never loads it.
patch-preload:
	mkdir -p build
	$(CC) -std=gnu99 -O2 -Wall -Wextra -Werror -fPIC -fvisibility=hidden -Ipatch/native -shared -Wl,-z,now -Wl,-z,relro -Wl,--no-undefined third_party/idrive-apps/native/waze-on-cluster/preload/wocpatch.c -ldl -o build/libcarplay-research.so

.PHONY: backport-machine-test
# Execute generated replacement bytes only, with synthetic inputs and return stubs.
# On Apple Silicon use: make backport-machine-test BACKPORT_ARCH="-arch x86_64"
backport-machine-test:
	mkdir -p build
	node tools/on_ramp_payload.js > build/on-ramp-payload.bin
	$(CC) $(BACKPORT_ARCH) -std=c99 -O2 -Wall -Wextra -Werror test/on_ramp_machine.c test/on_ramp_machine.S -o build/on-ramp-machine-test
	build/on-ramp-machine-test build/on-ramp-payload.bin
