'use strict';

// All geometry is local to the 1088 x 480 surface. No cluster or HUD coordinates.
const width = 1088;
const height = 480;
// Map-local coordinates only. The provider must account for physical cutouts
// before declaring a contiguous rectangle usable. Never slide into the route.
const band = Object.freeze({cx: 544, cy: 106, halfWidth: 230, halfHeight: 48, gap: 16});

function fitsVisibleArea(area) {
  if (!area || ![area.x, area.y, area.width, area.height].every(Number.isInteger)) return false;
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  return area.x >= 0 && area.y >= 0 && right <= width && bottom <= height &&
    area.x + band.gap <= band.cx - band.halfWidth &&
    area.y + band.gap <= band.cy - band.halfHeight &&
    right - band.gap >= band.cx + band.halfWidth &&
    bottom - band.gap >= band.cy + band.halfHeight;
}

const arrows = {
  right: 'M-25 27V-5Q-25-20-10-20H23M10-33L23-20 10-7',
  left: 'M25 27V-5Q25-20 10-20H-23M-10-33L-23-20-10-7',
  exit: 'M-22 26V9L22-29M-3-29H22V-4',
  straight: 'M0 29V-30M-17-13L0-30 17-13',
  roundabout: 'M0 30V13A19 19 0 1 0-19-6H-32M-23-15L-32-6-23 3'
};

function escapeText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const glyphWidth = require('./metrics.js');
// Keep the end of the label inside the available space even with wide glyphs.
function roadLabel(value, limit) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 256).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .trim().replace(/\s+/g, ' ');
  let used = 0, out = '', short = '';
  for (const ch of text) {
    const advance = glyphWidth(ch);
    if (used + advance > limit) return escapeText(short.trim() + '…');
    used += advance;
    out += ch;
    if (used <= limit - glyphWidth('…')) short = out;
  }
  return escapeText(out);
}

function distance(meters) {
  if (meters < 1000) return meters + ' m';
  return (meters < 10000 ? Number((meters / 1000).toFixed(1)) : Math.round(meters / 1000)) + ' km';
}

// Keep physical lane order. Never truncate a diagram or guess a recommendation.
function lanePanel(lanes) {
  if (lanes === 'right') lanes = [
    {direction:'straight',recommended:false},
    {direction:'straight',recommended:false},
    {direction:'right',recommended:true}
  ];
  if (!Array.isArray(lanes) || !lanes.length || lanes.length > 3) return '';
  const icons = {
    straight:'M0 17V-17M-9-8L0-17 9-8',
    left:'M10 17V3L-10-17M6-17H-10V-1',
    right:'M-10 17V3L10-17M-6-17H10V-1'
  };
  let art = '', active = false;
  for (let n=0; n<lanes.length; ++n) {
    const item = lanes[n];
    if (!item || typeof item.recommended !== 'boolean' || typeof item.direction !== 'string' ||
        !Object.prototype.hasOwnProperty.call(icons,item.direction)) return '';
    active = active || item.recommended;
    const x = 158 - (lanes.length-1-n)*36;
    art += `<path transform="translate(${x} 0)" d="${icons[item.direction]}" stroke="${item.recommended?'#79dcff':'#a2b3c9'}" stroke-width="${item.recommended?6:4}"/>`;
  }
  return active ? '<g id="lane-arrows">'+art+'</g>' : '';
}

// Schematic only. The provider confirms geometry on the maneuver itself.
// Degrees are relative to straight ahead, positive clockwise, excluding entry.
function junction(turn) {
  const j = turn.junction;
  if (!j || j.confirmed !== true) return '';
  const side = {left:-1, straight:0, right:1, exit:1}[turn.kind];
  if (!Number.isInteger(side)) return '';
  let alternatives = '', route = '', tip = '';
  if (j.geometry !== undefined) {
    if (typeof j.geometry !== 'string' || j.type !== undefined) return '';
    const fork = /^(TWO|THREE)_WAY_FORK_TAKE_(LEFT|CENTER|RIGHT)$/.exec(j.geometry);
    const split = /^EXIT_(LEFT|RIGHT)_TWO_WAY_FORK_TAKE_\1_(LEFT|RIGHT)$/.exec(j.geometry);
    if (fork) {
      const selected = {LEFT:-1,CENTER:0,RIGHT:1}[fork[2]];
      if (side !== selected || (fork[1] === 'TWO' && !side)) return '';
      for (const branch of fork[1] === 'TWO' ? [-1,1] : [-1,0,1]) {
        const path = 'M0 10L' + branch*31 + ' -21';
        if (branch === selected) route = 'M0 37V10L' + branch*31 + ' -21';
        else alternatives += path;
      }
      tip = 'translate(' + side*31 + ' -21) rotate(' + side*45 + ')';
    } else if (split) {
      const first = split[1] === 'LEFT' ? -1 : 1;
      if (side !== first) return '';
      const outside = split[1] === split[2];
      const x = -first*34;
      const arm = sign => 'L' + (first*12 + sign*21) + ' -28';
      alternatives = 'M' + x + ' 22V-31M' + first*12 + ' -7' + arm(outside ? -first : first);
      const last = outside ? first : -first;
      route = 'M' + x + ' 37V22L' + first*12 + ' -7' + arm(last);
      tip = 'translate(' + (first*12 + last*21) + ' -28) rotate(' + last*45 + ')';
    } else return '';
  } else {
    if (j.type !== 'intersection' || !Array.isArray(j.otherDegrees) ||
        !j.otherDegrees.length || j.otherDegrees.length > 5) return '';
    const angles = [j.exitDegrees].concat(j.otherDegrees);
    if (!angles.every(a => Number.isInteger(a) && Math.abs(a) <= 135) ||
        Math.sign(j.exitDegrees) !== side) return '';
    for (let i=0; i<angles.length; i++) {
      const a = angles[i];
      if (angles.slice(0,i).some(b=>Math.abs(a-b)<25)) return '';
      const radians = a*Math.PI/180;
      const x = Math.round(34*Math.sin(radians)), y = -Math.round(34*Math.cos(radians));
      if (i) alternatives += 'M0 0L' + x + ' ' + y;
      else {
        route = 'M0 37V0L' + x + ' ' + y;
        tip = 'translate(' + x + ' ' + y + ') rotate(' + a + ')';
      }
    }
  }
  return `<g id="junction" transform="translate(-168 0)">
    <path d="${alternatives}" stroke="#8296ad" stroke-width="6"/>
    <path d="${route}" stroke="#62d9ff" stroke-width="9"/>
    <path transform="${tip}" d="M-11 9L0 -8L11 9Z" fill="#62d9ff"/>
  </g>`;
}

function cue(turn, night, compact) {
  if (!turn || typeof turn.kind !== 'string' ||
      !Object.prototype.hasOwnProperty.call(arrows, turn.kind) ||
      !Number.isInteger(turn.meters) || turn.meters < 0 || turn.meters > 999000) return '';
  const laneArt = lanePanel(turn.lanes);
  const ink = night ? '#eaf3ff' : '#ffffff';
  // The compact design stays inside the same verified clearance envelope.
  if (compact === true) {
    return `<g id="guidance" transform="translate(${band.cx} ${band.cy})" data-layout="compact" font-family="Liberation Sans, Arial, sans-serif">
      <path d="M-112-39H112Q120-39 124-30L136 0L124 30Q120 39 112 39H-112Q-120 39-124 30L-136 0L-124-30Q-120-39-112-39Z" fill="#060f1e" fill-opacity=".96"/>
      <path d="M-106-38H106" stroke="#7195b4"/>
      <path d="M-49-23V23" stroke="#516278"/>
      <path d="${arrows[turn.kind]}" transform="translate(-86 1) scale(.8)" fill="none" stroke="#79dcff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="34" y="13" text-anchor="middle" fill="${ink}" font-size="37" font-weight="bold" style="font-variant-numeric:tabular-nums">${distance(turn.meters)}</text>
    </g>`;
  }
  const symbol = junction(turn) || `<path d="${arrows[turn.kind]}" transform="translate(-168 1)" stroke="${ink}" stroke-width="6"/>`;
  const label = roadLabel(turn.road, laneArt ? 180 : 280);
  return `<g id="guidance" transform="translate(${band.cx} ${band.cy})" font-family="Liberation Sans, Arial, sans-serif">
    <path d="M-210-48H210Q230-48 230-28V28Q230 48 210 48H-210Q-230 48-230 28V-28Q-230-48-210-48Z" fill="#060f1e" fill-opacity=".96"/>
    <path d="M-207-47H207" stroke="#7195b4"/>
    <path d="M-108-30V30" stroke="#516278"/>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      ${symbol}
      ${laneArt}
    </g>
    <text x="-92" y="${label ? 0 : 14}" fill="${ink}" font-size="41" font-weight="bold">${distance(turn.meters)}</text>
    <text x="-91" y="30" fill="#d7e8f7" font-size="23">${label}</text>
  </g>`;
}

function validFrame(data) {
  return Buffer.isBuffer(data) && data.length >= 33 && data.length <= 4194304 &&
    data.toString('hex', 0, 8) === '89504e470d0a1a0a' && data.readUInt32BE(8) === 13 &&
    data.toString('latin1', 12, 16) === 'IHDR' &&
    data.toString('hex', data.length - 12) === '0000000049454e44ae426082' &&
    data.readUInt32BE(16) === width && data.readUInt32BE(20) === height;
}

// The input is a trusted, already decoded local frame exported as PNG.
// An unknown state must never be treated as confirmation of an empty display.
function compose(input, settings) {
  if (!input || input.fresh !== true || input.mapLive !== true ||
      input.slotLocked !== false || input.bmwGuiding !== false ||
      input.assistView !== false || !validFrame(input.png)) return null;
  const night = settings.night !== false;
  const overlay = settings.guidance === true && input.phoneGuiding === true &&
    input.turnFresh === true && input.stockCue === false && input.sourceCue === false && input.bandClear === true &&
    fitsVisibleArea(input.safeArea)
    ? cue(input.turn, night, settings.compact) : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1088" height="480" viewBox="0 0 1088 480">
    <defs><linearGradient id="wings">
      <stop stop-color="#060c16"/><stop offset=".18" stop-color="#070f1c" stop-opacity=".73"/>
      <stop offset=".31" stop-color="#070f1c" stop-opacity="0"/>
      <stop offset=".66" stop-color="#070f1c" stop-opacity="0"/>
      <stop offset=".77" stop-color="#070f1c" stop-opacity=".76"/><stop offset="1" stop-color="#060c16"/>
    </linearGradient></defs>
    <rect width="1088" height="480" fill="#060c16"/>
    <image width="1088" height="480" opacity="${night ? '.84' : '1'}" xlink:href="data:image/png;base64,${input.png.toString('base64')}"/>
    <rect width="1088" height="480" fill="url(#wings)"/>
    ${overlay}
  </svg>`;
  return {svg, guidance: !!overlay};
}

module.exports = {compose, cue, width, height, band};
