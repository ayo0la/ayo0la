// Builds assets/banner.svg so it matches the portfolio site's background and logo:
//   - particles: white (55%) and one in four gold (75%), radius 0.8 to 2.8, slow drift,
//     joined by a line when closer than 110px, line alpha (1 - d/110) * 0.25
//   - grain: six pre-rendered noise frames swapped every 50ms at 35% with screen blending
//   - gold glow, vignette, and the logo turning once every 15.7s while floating on a 6.28s sine
// Everything is baked into one SVG because a README image cannot run scripts.
// Usage: node scripts/build-banner.mjs <Gordita-Bold.woff2 subset> <Gordita-Medium.woff2 subset>
import { readFileSync, writeFileSync } from 'node:fs'
import zlib from 'node:zlib'

const W = 1280, H = 320
const [boldPath, mediumPath] = process.argv.slice(2)
const b64 = (p) => readFileSync(p).toString('base64')

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = mulberry32(20261231)

// ── Grain frames: grey value 0-255, alpha 12-67, as on the site ─────────────
function pngGreyAlpha(size) {
  const raw = Buffer.alloc(size * (size * 2 + 1))
  for (let y = 0; y < size; y++) {
    const row = y * (size * 2 + 1)
    raw[row] = 0
    for (let x = 0; x < size; x++) {
      raw[row + 1 + x * 2] = (rand() * 255) | 0
      raw[row + 2 + x * 2] = (rand() * 55 + 12) | 0
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body) >>> 0)
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 4 // 8-bit, grey + alpha
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}
const TILE = 80, FRAMES = 6
const grain = Array.from({ length: FRAMES }, () => pngGreyAlpha(TILE))

// ── Particles: same look and density as the site, on looping drift paths ────
const LOOP = 30, STEPS = 30
const COUNT = Math.round(90 * (W * H) / (1440 * 800))
const TAU = Math.PI * 2
const particles = Array.from({ length: COUNT }, () => ({
  x0: rand() * W, y0: rand() * H,
  ax: 25 + rand() * 50, ay: 15 + rand() * 35,
  kx: rand() < 0.75 ? 1 : 2, ky: rand() < 0.75 ? 1 : 2,
  px: rand() * TAU, py: rand() * TAU,
  r: rand() * 2 + 0.8, gold: rand() < 0.25,
}))
const at = (p, i) => {
  const t = (i / STEPS) * TAU
  return [p.x0 + p.ax * Math.sin(p.kx * t + p.px), p.y0 + p.ay * Math.sin(p.ky * t + p.py)]
}
const paths = particles.map((p) => Array.from({ length: STEPS + 1 }, (_, i) => at(p, i)))
const f = (n) => (Math.round(n * 10) / 10).toString()
const anim = (attr, values) => `<animate attributeName="${attr}" values="${values.join(';')}" dur="${LOOP}s" repeatCount="indefinite"/>`

const dots = particles.map((p, i) =>
  `<circle r="${f(p.r)}" fill="${p.gold ? '#ffd700' : '#fff'}" fill-opacity="${p.gold ? 0.75 : 0.55}">${anim('cx', paths[i].map((v) => f(v[0])))}${anim('cy', paths[i].map((v) => f(v[1])))}</circle>`).join('')

let links = ''
for (let a = 0; a < COUNT; a++) {
  for (let b = a + 1; b < COUNT; b++) {
    const alpha = paths[a].map((pa, i) => {
      const d = Math.hypot(pa[0] - paths[b][i][0], pa[1] - paths[b][i][1])
      return d < 110 ? (1 - d / 110) * 0.25 : 0
    })
    if (!alpha.some((v) => v > 0)) continue
    const gold = particles[a].gold || particles[b].gold
    links += `<line stroke="${gold ? '#ffd700' : '#fff'}" stroke-opacity="0">` +
      anim('x1', paths[a].map((v) => f(v[0]))) + anim('y1', paths[a].map((v) => f(v[1]))) +
      anim('x2', paths[b].map((v) => f(v[0]))) + anim('y2', paths[b].map((v) => f(v[1]))) +
      anim('stroke-opacity', alpha.map((v) => (Math.round(v * 1000) / 1000).toString())) + '</line>'
  }
}

// ── Logo: a flat shape turning about its vertical axis is a cosine squash ───
const SPIN = 15.7, SPIN_STEPS = 32
const spin = Array.from({ length: SPIN_STEPS + 1 }, (_, i) => `${f(Math.cos((i / SPIN_STEPS) * TAU) * 1000) / 1000} 1`).join(';')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Ayoola Morakinyo: founder, engineer, computer vision">
<defs>
<style>
@font-face{font-family:'GB';src:url(data:font/woff2;base64,${b64(boldPath)}) format('woff2');font-weight:700}
@font-face{font-family:'GM';src:url(data:font/woff2;base64,${b64(mediumPath)}) format('woff2');font-weight:500}
.name{font:700 64px 'GB',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;fill:#fff;letter-spacing:-1.5px}
.sub{font:500 17px 'GM',-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;fill:#ffd700;letter-spacing:4px}
.float{animation:float 3.1416s ease-in-out infinite alternate}
@keyframes float{from{transform:translateY(-11.5px)}to{transform:translateY(11.5px)}}
.grain{mix-blend-mode:screen;opacity:.35}
.grain rect{visibility:hidden;animation:grain ${FRAMES * 0.05}s steps(1,end) infinite}
${grain.map((_, i) => `.grain rect:nth-child(${i + 1}){animation-delay:${(i * 0.05).toFixed(2)}s}`).join('')}
@keyframes grain{0%{visibility:visible}${(100 / FRAMES).toFixed(3)}%,100%{visibility:hidden}}
@media (prefers-reduced-motion:reduce){.float{animation:none}.grain rect{animation:none}.grain rect:first-child{visibility:visible}}
</style>
${grain.map((g, i) => `<pattern id="g${i}" width="${TILE}" height="${TILE}" patternUnits="userSpaceOnUse"><image width="${TILE}" height="${TILE}" xlink:href="data:image/png;base64,${g}" href="data:image/png;base64,${g}"/></pattern>`).join('\n')}
<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="216" cy="160" r="140"><stop offset="0" stop-color="#ffd700" stop-opacity=".07"/><stop offset="1" stop-color="#ffd700" stop-opacity="0"/></radialGradient>
<radialGradient id="vig" gradientUnits="userSpaceOnUse" cx="${W / 2}" cy="${H / 2}" r="${W / 2}" gradientTransform="translate(0 ${H / 2}) scale(1 ${(H / W) * 1.7}) translate(0 -${H / 2})"><stop offset=".1" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
<clipPath id="r"><rect width="${W}" height="${H}" rx="18"/></clipPath>
</defs>
<g clip-path="url(#r)">
<rect width="${W}" height="${H}" fill="#080808"/>
<g stroke-width=".8">${links}</g>
<g>${dots}</g>
<rect width="${W}" height="${H}" fill="url(#glow)"/>
<g class="grain">${grain.map((_, i) => `<rect width="${W}" height="${H}" fill="url(#g${i})"/>`).join('')}</g>
<rect width="${W}" height="${H}" fill="url(#vig)"/>
<g transform="translate(216,160)"><g class="float"><g><animateTransform attributeName="transform" type="scale" values="${spin}" dur="${SPIN}s" repeatCount="indefinite"/>
<g transform="scale(6) translate(-24,-24)">
<polygon points="20,6 28,6 32,10 32,16 30,20 34,26 32,34 28,40 24,42 20,38 16,32 14,26 16,20 14,14 16,10" fill="none" stroke="#ffd700" stroke-opacity=".65" stroke-width=".55" stroke-linejoin="round" vector-effect="non-scaling-stroke" style="stroke-width:2.6px"/>
<g stroke="#4FC3F7" stroke-opacity=".5" vector-effect="non-scaling-stroke"><line x1="24" y1="13" x2="30" y2="21" vector-effect="non-scaling-stroke" style="stroke-width:2.2px"/><line x1="30" y1="21" x2="21" y2="30" vector-effect="non-scaling-stroke" style="stroke-width:2.2px"/><line x1="17" y1="20" x2="24" y2="13" vector-effect="non-scaling-stroke" style="stroke-width:2.2px"/></g>
<g fill="#ffd700"><circle cx="24" cy="13" r="1"/><circle cx="30" cy="21" r="1"/><circle cx="21" cy="30" r="1"/><circle cx="17" cy="20" r="1"/></g>
</g></g></g></g>
<text class="name" x="360" y="160">Ayoola Morakinyo</text>
<text class="sub" x="363" y="204">FOUNDER  ·  ENGINEER  ·  COMPUTER VISION</text>
</g>
</svg>
`
writeFileSync('assets/banner.svg', svg)
console.log(`banner.svg ${(svg.length / 1024).toFixed(0)} KB, ${COUNT} particles, ${(links.match(/<line/g) || []).length} links`)
