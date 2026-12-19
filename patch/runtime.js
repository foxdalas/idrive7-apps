// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
function decoderConfig(p) {
  if(p.presentation!=='renderer' || !p.geometry || p.transport!=='stock-avb') throw new Error('renderer activation plan required');
  return [
    '# Research profile: stock AVB, phone map only, BMW native guidance.',
    'socket_path = /run/carplay-research-video/control.sock',
    'socket_mode = 0600',
    'render_socket = /dev/shm/cluster-render/render.sock',
    'avb_stream = media_transport.avb_streaming.15',
    'udp_port = 0',
    'fifo_path = /run/carplay-research-video/alt.h264',
    'carplay_group = video',
    'tex_size = '+p.geometry.width+'x'+p.geometry.height,
    'target_fps = 30','picture_fps = 30',
    'cluster = 1','hud = 0',
    'hide_bmw_guidance = 0','turn_card = off','guidance = 1','guidance_socket =',
    'state_file =','turn_card_state_file =','map_state_file =','features_file =',
    'log_file =','src_crop =','map_rect =',
    'freeze_ms = 10000','blank_ms = 10000','always_packed = 0',''
  ].join('\n');
}
function environment(root, stockPreload, renderer) {
  if(!/^\/[a-zA-Z0-9_./-]+$/.test(root)) throw new Error('invalid install root');
  if(typeof stockPreload!=='string' || (stockPreload && !/^(?:\/[a-zA-Z0-9_./-]+)(?::\/[a-zA-Z0-9_./-]+)*$/.test(stockPreload)))
    throw new Error('stock preload must be an explicit colon-separated absolute path list');
  return 'LD_PRELOAD='+ (stockPreload?stockPreload+':':'') +root+'/libcarplay-research.so\n'+
    'WOC_PATCH_PLAN='+root+'/activation.wocplan\n'+
    'CARPLAY_RESEARCH_TICKET='+root+'/trial.ticket\n'+
    (renderer?'CARPLAY_RESEARCH_READY=/run/carplay-research-video/probe.txt\nCARPLAY_RESEARCH_DECODER='+root+'/waze-on-cluster\n':'');
}
function carplayDropIn(root, renderer) {
  var text='[Service]\nEnvironmentFile=-'+root+'/activation.env\n';
  text='[Unit]\nWants=carplay-research-prepare.service carplay-research-control.service\nAfter=carplay-research-prepare.service\n\n'+text;
  if(renderer) text='[Unit]\nWants=carplay-research-video.service\nAfter=carplay-research-video.service\n\n'+text;
  // Deliberately preserve the stock ExecStart, failure policy, scheduling and
  // restart behavior. A spent ticket makes later starts run without patches.
  return text;
}
function decoderUnit(root) {
  return '[Unit]\nDescription=CarPlay research AVB decoder and map producer\n'+
    'Requires=cluster-render.socket\nAfter=cluster-render.socket ufipc_daemon.service avbstreamhandler.service\n'+
    'Conflicts=waze-on-cluster.service waze-on-cluster.socket\n'+
    '[Service]\nUser=hmi_5000\nGroup=hmi_5000\nSupplementaryGroups=mgu_ufipc tm_oap_app\n'+
    'RuntimeDirectory=carplay-research-video\nRuntimeDirectoryMode=0755\n'+
    'ExecStart='+root+'/waze-on-cluster -c '+root+'/decoder.conf\n'+
    'ExecStartPost=/usr/bin/node '+root+'/ready.js /run/carplay-research-video/probe.txt $MAINPID\n'+
    'Slice=standard.slice\nMemoryLimit=256M\nTasksMax=128\nLimitCORE=1\nNoNewPrivileges=yes\n'+
    'ProtectHome=yes\nRestart=on-failure\nRestartSec=5\n'+
    '[Install]\nWantedBy=multi-user.target\n';
}
function prepareUnit(root) {
  return '[Unit]\nDescription=Prepare one Dashboard patch attempt\nBefore=carplay.service\n'+
    '[Service]\nType=oneshot\nRemainAfterExit=yes\nUser=root\nGroup=root\nUMask=0077\n'+
    'ExecStart=/usr/bin/node '+root+'/control/daemon.js prepare\n';
}
function controlUnit(root) {
  return '[Unit]\nDescription=Dashboard native patch control\nAfter=carplay.service\nPartOf=carplay.service\n'+
    '[Service]\nUser=root\nGroup=root\nUMask=0077\nRuntimeDirectory=carplay-research-control\nRuntimeDirectoryMode=0755\n'+
    'ExecStart=/usr/bin/node '+root+'/control/daemon.js serve\n'+
    'Restart=on-failure\nRestartSec=3\n';
}
module.exports={prepareUnit:prepareUnit,controlUnit:controlUnit,decoderConfig:decoderConfig,environment:environment,carplayDropIn:carplayDropIn,decoderUnit:decoderUnit};
