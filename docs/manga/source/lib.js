// Shared characters and page helpers for the Kiosque Express manga (original designs).
document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute">
  <defs>
    <pattern id="skin" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#b9805a"/><circle cx="3" cy="3" r="1.2" fill="#a06a47"/></pattern>
    <pattern id="skinsh" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#8a5636"/><circle cx="2.5" cy="2.5" r="1.3" fill="#6d3f24"/></pattern>
    <pattern id="cloth" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="8" height="8" fill="#12496a"/><rect width="2.2" height="8" fill="#0f3d57"/></pattern>
    <pattern id="wrap" width="16" height="16" patternUnits="userSpaceOnUse"><rect width="16" height="16" fill="#ffb020"/><circle cx="8" cy="8" r="4.2" fill="#ff5c5c" stroke="#111" stroke-width="1.2"/><circle cx="0" cy="0" r="2" fill="#0b2a3c"/><circle cx="16" cy="16" r="2" fill="#0b2a3c"/><circle cx="16" cy="0" r="2" fill="#0b2a3c"/><circle cx="0" cy="16" r="2" fill="#0b2a3c"/></pattern>
    <pattern id="stripes" width="14" height="14" patternUnits="userSpaceOnUse"><rect width="14" height="14" fill="#fff"/><rect y="0" width="14" height="5" fill="#ff5c5c"/></pattern>
    <pattern id="metal" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#e9eef2"/><circle cx="3" cy="3" r="1" fill="#a9b6c0"/></pattern>
  </defs>
</svg>`);
// ---------- characters (original designs) ----------
const STROKE = 'stroke="#111" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round"';
function eyes(expr) {
  const one = (cx, cy) => {
    if (expr === 'happy') return `<path d="M${cx - 11},${cy + 3} Q${cx},${cy - 10} ${cx + 11},${cy + 3}" fill="none" stroke="#111" stroke-width="4.5" stroke-linecap="round"/>`;
    if (expr === 'wink' && cx > 110) return `<path d="M${cx - 11},${cy} Q${cx},${cy - 8} ${cx + 11},${cy}" fill="none" stroke="#111" stroke-width="4.5" stroke-linecap="round"/>`;
    const small = expr === 'surprised';
    return `<ellipse cx="${cx}" cy="${cy}" rx="11.5" ry="14.5" fill="#fff" ${STROKE}/>
      <ellipse cx="${cx}" cy="${cy + 2}" rx="${small ? 4.5 : 8.5}" ry="${small ? 5.5 : 11}" fill="#111"/>
      <circle cx="${cx - 3}" cy="${cy - 3}" r="${small ? 1.6 : 3.4}" fill="#fff"/>
      ${small ? '' : `<circle cx="${cx + 3.5}" cy="${cy + 6}" r="1.6" fill="#fff"/>`}
      <path d="M${cx - 14},${cy - 10} Q${cx},${cy - 21} ${cx + 14},${cy - 11}" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round"/>`;
  };
  const brows = {
    determined: `<path d="M76,86 L101,94" ${STROKE} stroke-width="5"/><path d="M144,86 L119,94" ${STROKE} stroke-width="5"/>`,
    worried: `<path d="M78,92 L100,84" ${STROKE} stroke-width="4.5"/><path d="M142,92 L120,84" ${STROKE} stroke-width="4.5"/>`,
    surprised: `<path d="M78,80 Q90,72 102,80" fill="none" ${STROKE} stroke-width="4"/><path d="M118,80 Q130,72 142,80" fill="none" ${STROKE} stroke-width="4"/>`,
  }[expr] ?? `<path d="M78,86 Q90,80 102,86" fill="none" ${STROKE} stroke-width="4"/><path d="M118,86 Q130,80 142,86" fill="none" ${STROKE} stroke-width="4"/>`;
  return one(90, 108) + one(130, 108) + brows;
}
function mouth(expr) {
  return {
    happy: `<path d="M94,134 Q110,158 126,134 Z" fill="#111"/><path d="M100,140 Q110,148 120,140" fill="#ff8a8a" />`,
    smile: `<path d="M97,137 Q110,149 123,137" fill="none" ${STROKE}/>`,
    wink: `<path d="M95,134 Q110,154 125,134 Z" fill="#111"/>`,
    surprised: `<ellipse cx="110" cy="141" rx="7" ry="9" fill="#111"/>`,
    determined: `<path d="M99,139 Q110,144 121,138" fill="none" ${STROKE}/>`,
    worried: `<path d="M98,142 Q104,136 110,142 Q116,148 122,141" fill="none" ${STROKE}/>`,
  }[expr] ?? `<path d="M97,137 Q110,149 123,137" fill="none" ${STROKE}/>`;
}
const HAIR = {
  awa: { back: `<circle cx="110" cy="34" r="27" fill="#111"/><path d="M96,22 Q110,8 124,22" fill="none" stroke="#fff" stroke-width="2"/>`,
         front: `<path d="M58,106 Q54,42 110,40 Q166,42 162,106 Q156,74 132,66 Q112,80 82,70 Q64,80 58,106Z" fill="#111"/><path d="M80,52 Q110,44 140,52" fill="none" stroke="#fff" stroke-width="2.2"/>`,
         extra: `<circle cx="60" cy="124" r="5" fill="#fff" ${STROKE} stroke-width="2.5"/><circle cx="160" cy="124" r="5" fill="#fff" ${STROKE} stroke-width="2.5"/>` },
  koffi: { back: '', front: `<path d="M58,92 Q58,40 110,38 Q162,40 162,92 Q154,62 110,60 Q66,62 58,92Z" fill="#111"/><path d="M52,80 Q56,30 110,28 Q164,30 168,80 Z" fill="url(#stripes)" ${STROKE}/><path d="M150,78 Q196,78 204,92 Q172,94 148,88Z" fill="#111"/>`, extra: '' },
  mariam: { back: `<path d="M50,96 Q40,10 110,12 Q180,10 170,96 Q160,40 110,40 Q60,40 50,96Z" fill="url(#wrap)" ${STROKE}/>`,
            front: `<path d="M56,96 Q56,30 110,24 Q164,30 164,96 Q150,58 110,56 Q70,58 56,96Z" fill="url(#wrap)" ${STROKE}/><path d="M138,26 Q172,0 186,30 Q160,22 150,40Z" fill="url(#wrap)" ${STROKE}/>`,
            extra: `<circle cx="60" cy="124" r="5" fill="#111"/><circle cx="160" cy="124" r="5" fill="#111"/>` },
  kone: { back: `<path d="M56,120 Q44,38 110,36 Q176,38 164,120 L172,196 Q150,168 154,120Z" fill="#111"/><path d="M56,120 L48,196 Q68,168 64,120Z" fill="#111"/>`,
          front: `<path d="M58,110 Q54,40 110,38 Q168,40 162,110 Q150,66 104,64 Q86,84 64,96 Q60,104 58,110Z" fill="#111"/>`,
          extra: `<rect x="74" y="96" width="32" height="24" rx="6" fill="none" ${STROKE}/><rect x="114" y="96" width="32" height="24" rx="6" fill="none" ${STROKE}/><path d="M106,104 L114,104" ${STROKE}/>` },
  yao: { back: '', front: `<path d="M58,96 Q56,42 110,38 Q164,42 162,96 Q156,66 132,60 Q110,70 86,60 Q64,66 58,96Z" fill="#111"/>`, extra: `<path d="M84,150 Q110,170 136,150" fill="none" stroke="#111" stroke-width="2" stroke-dasharray="2 4"/>` },
};
const BODY = {
  uniform: `<path d="M24,262 Q28,192 78,176 L142,176 Q192,192 196,262Z" fill="url(#cloth)" ${STROKE}/><path d="M86,176 L110,206 L134,176" fill="#fff" ${STROKE}/><rect x="138" y="206" width="38" height="20" rx="3" fill="#fff" ${STROKE} stroke-width="2.5"/><text class="badge" x="157" y="220" font-family="Bangers" font-size="12" text-anchor="middle" fill="#0b2a3c">KX</text>`,
  tee: `<path d="M24,262 Q28,192 78,176 L142,176 Q192,192 196,262Z" fill="#fff" ${STROKE}/><path d="M92,176 Q110,192 128,176" fill="none" ${STROKE}/><path d="M40,226 L180,226" stroke="#ffb020" stroke-width="10"/>`,
  boubou: `<path d="M20,262 Q26,190 78,176 L142,176 Q194,190 200,262Z" fill="url(#wrap)" ${STROKE}/><path d="M88,176 Q110,200 132,176" fill="#fff" ${STROKE}/>`,
  blazer: `<path d="M24,262 Q28,192 78,176 L142,176 Q192,192 196,262Z" fill="#0f3d57" ${STROKE}/><path d="M88,176 L110,236 L132,176Z" fill="#fff" ${STROKE}/><path d="M88,176 L100,214 L84,206Z M132,176 L120,214 L136,206Z" fill="#333"/>`,
};
const WHO = { awa: ['awa', 'uniform'], koffi: ['koffi', 'tee'], mariam: ['mariam', 'boubou'], kone: ['kone', 'blazer'], yao: ['yao', 'uniform'] };
function bust(who, expr = 'smile', { x = 0, y = 0, h = 300, flip = false, sweat = false, blush = false, phone = false } = {}) {
  const [hair, body] = WHO[who];
  const H = HAIR[hair];
  const w = h * 220 / 262;
  const extraPhone = phone ? `<g transform="translate(150,150) rotate(-12)"><rect x="0" y="0" width="44" height="78" rx="8" fill="#111"/><rect x="5" y="7" width="34" height="58" rx="3" fill="#2bd9a0"/><path d="M-6,60 Q8,44 22,62 L18,92 L-10,92Z" fill="url(#skin)" ${STROKE}/></g>` : '';
  return `<svg class="ch" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" viewBox="0 0 220 262">
    <g ${flip ? 'transform="translate(220,0) scale(-1,1)"' : ''}>
      ${H.back}
      ${flip ? BODY[body].replace('<text class="badge"', '<text class="badge" transform="translate(314,0) scale(-1,1)"') : BODY[body]}
      <rect x="96" y="150" width="28" height="30" fill="url(#skinsh)" ${STROKE}/>
      <ellipse cx="110" cy="106" rx="51" ry="58" fill="url(#skin)" ${STROKE}/>
      <path d="M62,128 Q70,160 110,166 Q150,160 158,128 Q150,150 110,156 Q70,150 62,128Z" fill="url(#skinsh)"/>
      ${H.front}
      ${eyes(expr)}
      <path d="M110,116 L105,127 L113,128" fill="none" stroke="#111" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      ${mouth(expr)}
      ${blush || expr === 'happy' ? `<path d="M70,128 l8,-6 M76,130 l8,-6 M136,128 l8,-6 M142,130 l8,-6" stroke="#111" stroke-width="2.4"/>` : ''}
      ${sweat ? `<path d="M168,70 Q178,90 170,100 Q160,96 168,70Z" fill="#fff" ${STROKE} stroke-width="2.5"/>` : ''}
      ${H.extra}
      ${extraPhone}
    </g></svg>`;
}
// The GAB as a friendly machine (its screen is its face).
function gab(expr = 'smile', { x = 0, y = 0, h = 360, notes = false } = {}) {
  const w = h * 220 / 320;
  const face = {
    smile: `<ellipse cx="88" cy="88" rx="10" ry="14" fill="#fff"/><ellipse cx="132" cy="88" rx="10" ry="14" fill="#fff"/><path d="M92,112 Q110,126 128,112" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`,
    happy: `<path d="M76,92 Q88,76 100,92" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M120,92 Q132,76 144,92" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/><path d="M90,108 Q110,132 130,108Z" fill="#fff"/>`,
    stop: `<path d="M78,80 L98,92 M142,80 L122,92" stroke="#fff" stroke-width="6" stroke-linecap="round"/><ellipse cx="88" cy="98" rx="8" ry="9" fill="#fff"/><ellipse cx="132" cy="98" rx="8" ry="9" fill="#fff"/><path d="M94,120 L126,120" stroke="#fff" stroke-width="6" stroke-linecap="round"/>`,
    sick: `<path d="M80,84 l16,16 M96,84 l-16,16 M124,84 l16,16 M140,84 l-16,16" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M92,122 Q101,112 110,122 Q119,132 128,122" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`,
  }[expr];
  return `<svg class="ch" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px" viewBox="0 0 220 320">
    <rect x="18" y="14" width="184" height="300" rx="22" fill="url(#metal)" ${STROKE} stroke-width="4"/>
    <rect x="18" y="14" width="184" height="30" rx="14" fill="#0b2a3c" ${STROKE} stroke-width="4"/>
    <text x="110" y="36" font-family="Bangers" font-size="20" text-anchor="middle" fill="#fff" letter-spacing="2">KX · GAB</text>
    <rect x="40" y="56" width="140" height="92" rx="10" fill="#0b2a3c" ${STROKE} stroke-width="4"/>
    ${face}
    ${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${62 + c * 34}" y="${166 + r * 22}" width="26" height="15" rx="4" fill="#fff" ${STROKE} stroke-width="2.4"/>`).join('')).join('')}
    <rect x="46" y="244" width="128" height="14" rx="5" fill="#111"/><rect x="60" y="248" width="100" height="5" rx="2" fill="#2bd9a0"/>
    ${notes ? `<g transform="translate(64,236) rotate(-8)"><rect width="92" height="40" rx="3" fill="#fff" ${STROKE} stroke-width="2.6"/><circle cx="46" cy="20" r="9" fill="none" ${STROKE} stroke-width="2.4"/><text x="12" y="16" font-family="Bangers" font-size="11">10 000</text></g>` : ''}
    <rect x="70" y="276" width="80" height="10" rx="4" fill="#111"/>
  </svg>`;
}
function van(x, y, w) {
  return `<svg class="ch" style="left:${x}px;top:${y}px;width:${w}px;height:${w * 0.55}px" viewBox="0 0 300 165">
    <rect x="10" y="30" width="190" height="100" rx="10" fill="url(#metal)" ${STROKE} stroke-width="4"/>
    <path d="M200,60 L250,60 L288,98 L288,130 L200,130Z" fill="#fff" ${STROKE} stroke-width="4"/>
    <path d="M212,70 L246,70 L272,98 L212,98Z" fill="#9ad" ${STROKE}/>
    <rect x="24" y="52" width="160" height="34" fill="#0b2a3c"/><text x="104" y="76" font-family="Bangers" font-size="18" text-anchor="middle" fill="#fff" letter-spacing="1">TRANSPORT DE FONDS</text>
    <circle cx="70" cy="134" r="22" fill="#111"/><circle cx="70" cy="134" r="9" fill="#ccc"/><circle cx="240" cy="134" r="22" fill="#111"/><circle cx="240" cy="134" r="9" fill="#ccc"/>
    <path d="M-40,70 L0,70 M-60,96 L4,96 M-30,118 L6,118" stroke="#111" stroke-width="5" stroke-linecap="round"/>
  </svg>`;
}

// ---------- page helpers ----------
const P = (x, y, w, h, bg, inner, extra = '') => `<div class="panel ${bg}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;${extra}">${inner}</div>`;
const B = (text, x, y, w, cls = 't-bl') => `<div class="bubble ${cls}" style="left:${x}px;top:${y}px;width:${w}px">${text}</div>`;
const C = (text, x, y, w, cls = '') => `<div class="cap ${cls}" style="left:${x}px;top:${y}px;width:${w}px">${text}</div>`;
const S = (text, x, y, size, rot = -8, cls = '') => `<div class="sfx ${cls}" style="left:${x}px;top:${y}px;font-size:${size}px;transform:rotate(${rot}deg)">${text}</div>`;
const PH = (src, x, y, w, rot = 0, crop = 0) => `<div class="phone" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${rot}deg);${crop ? `height:${crop}px` : ''}"><img src="img/${src}"></div>`;
const SH = (src, x, y, w, rot = 0) => `<div class="shot" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${rot}deg)"><img src="img/${src}"></div>`;
const BOOK = { name: '', total: 0 };
const head = (n, t, sub) => `<div class="chapter">${t}<small>${sub}</small></div><div class="folio">Kiosque Express · ${BOOK.name} · ${n + 1}/${BOOK.total}</div>`;
const F = (title, text, x, y, w, cls = '', icon = '!') => `<div class="fact ${cls}" data-icon="${icon}" style="left:${x}px;top:${y}px;width:${w}px"><b>${title}</b>${text}</div>`;
const CAST = (text, x, y, rot = 0) => `<div class="cast" style="left:${x}px;top:${y}px;transform:rotate(${rot}deg)">${text}</div>`;
// An ID card, as the customer slips it into the GAB's reader.
function idcard(x, y, w, rot = 0) {
  return `<svg class="ch" style="left:${x}px;top:${y}px;width:${w}px;height:${w * 0.63}px;transform:rotate(${rot}deg)" viewBox="0 0 200 126">
    <rect x="3" y="3" width="194" height="120" rx="12" fill="#fff7e8" ${STROKE}/>
    <rect x="3" y="3" width="194" height="26" rx="12" fill="#ffb020" ${STROKE}/>
    <text x="100" y="22" font-family="Bangers" font-size="15" text-anchor="middle" letter-spacing="1">CARTE D'IDENTITÉ</text>
    <rect x="16" y="40" width="54" height="66" rx="6" fill="url(#skin)" ${STROKE} stroke-width="2.4"/>
    <circle cx="43" cy="64" r="13" fill="#111"/>
    ${[48, 64, 80, 96].map((y, i) => `<rect x="84" y="${y}" width="${[96, 80, 92, 60][i]}" height="7" rx="3" fill="#0b2a3c" opacity=".75"/>`).join('')}
  </svg>`;
}
// Render: BOOK.name, BOOK.total and pages[] are set by the book file.
function render(pages) {
  document.getElementById('pages').innerHTML = pages.map((p, i) => `<div class="page" id="p${i + 1}">${p}</div>`).join('');
}

