'use strict';
// Small, checked changes to the pinned source; never locate by an approximate match.
function transform(text) {
  function replace(from,to) {
    if(text.split(from).length!==2)throw Error('Decoder source anchor changed: '+from.slice(0,70));
    text=text.replace(from,to);
  }
  replace('#include "video_producer.h"','#include "video_producer.h"\n#include "dashboard_telemetry.h"');
  replace('    std::vector<uint8_t> frame;\n    StatusLog status_log;',
    '    dashboard::Telemetry dashboard_telemetry;\n    std::vector<uint8_t> frame;\n    StatusLog status_log;');
  replace('        if (producer.take(&frame, &id, &same, &part)) {',
    '        if (producer.take(&frame, &id, &same, &part)) {\n            dashboard_telemetry.frame(id);');
  replace('        if (status_write_due) {\n            FrameTally::Minute m;',
    '        if (status_write_due) {\n'+
    '            write_sibling_file(cfg.str("fifo_path"), "dashboard.json",\n'+
    '                dashboard_telemetry.report(getpid(), now, producer.last_frame_ms(), status));\n'+
    '            FrameTally::Minute m;');
  replace('producer.probe_report() + "stream: "',
    'std::string("pid: ") + std::to_string(getpid()) + "\\n" + producer.probe_report() + "stream: "');
  return text;
}
module.exports={transform:transform};
