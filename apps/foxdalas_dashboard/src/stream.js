'use strict';

const service = 'de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding';

// A requested canvas does not imply delivered frames or display ownership.
function command(event) {
  const cmd = event && (event.streamCommand || event);
  if (!cmd || Object.keys(cmd).length !== 1) return 'Unknown command';
  const key = Object.keys(cmd)[0];
  if (key === 'stopStream') return 'Stop';
  if (key !== 'requestStream' && key !== 'resizeStream') return 'Unknown command';
  const config = cmd[key] && cmd[key].config;
  const size = config && config.renderSize;
  const kind = key === 'requestStream' ? 'Request' : 'Resize';
  if (!size || ![size.horizontalSize,size.verticalSize].every(n=>Number.isInteger(n) && n>0 && n<=65535))
    return kind + ' size unknown';
  return kind + ' ' + size.horizontalSize + 'x' + size.verticalSize;
}

function listen(emit, build) {
  let stopped = false, proxy, watchdog, subscription;
  function close() {
    if (stopped) return;
    stopped = true;
    clearTimeout(watchdog);
    if (!proxy) return;
    if (subscription != null)
      Promise.resolve().then(()=>proxy.streamCommandChanged.unsubscribe(subscription)).catch(()=>{});
    Promise.resolve().then(()=>proxy.shutdown()).catch(()=>{});
  }
  async function connect() {
    if (!build) build = require('oap-sdk/src/someip/someipBuilders').buildTypedProxy;
    proxy = await build(service,'Main_Instance');
    if (stopped) return proxy.shutdown();
    await proxy.init();
    if (stopped) return;
    await proxy.waitUntilAvailable(1500);
    if (stopped) return;
    clearTimeout(watchdog);
    // Some supported head units expose the broadcast without videoStatus.
    // Stream commands alone cannot establish whether video is visible.
    emit('Video unknown');
    try {
      subscription = await proxy.streamCommandChanged.subscribe(value=>{
        if (!stopped) emit(command(value));
      });
      if (!stopped) emit('Listening');
    } catch (_) {
      if (!stopped) emit('Subscription failed');
    }
  }
  function failed() {
    if (stopped) return;
    close();
    emit('Service unavailable');
  }
  watchdog = setTimeout(failed,4000);
  connect().catch(failed);
  return {close};
}

module.exports = {listen, command, service};
