// Refreshes the README's latest posts and the stats card. No dependencies.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'

const USER = 'ayo0la'
const FEED = 'https://ayoola-morakinyo.vercel.app/rss.xml'
const TOKEN = process.env.GITHUB_TOKEN
const SKIP_LANGS = new Set(['Jupyter Notebook', 'HTML', 'CSS'])

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unesc = (s) => s.replace(/<!\[CDATA\[(.*?)\]\]>/s, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim()

async function latestPosts() {
  const xml = await (await fetch(FEED)).text()
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 5)
  return items.map(([, body]) => {
    const pick = (tag) => unesc((body.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)) || [])[1] || '')
    const date = new Date(pick('pubDate'))
    const when = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    return `- [${pick('title')}](${pick('link')}) <sub>${when}</sub>`
  })
}

async function gql(query) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
  })
  const json = await res.json()
  if (json.errors) throw new Error(JSON.stringify(json.errors))
  return json.data
}

// Languages across public AND private repos. The Actions token cannot see private
// repos, so this uses PROFILE_TOKEN when set and otherwise the saved snapshot in
// data/languages.json (refresh it locally with: GITHUB_TOKEN=$(gh auth token) PROFILE_TOKEN=$(gh auth token) node scripts/update.mjs).
async function allLanguages() {
  const token = process.env.PROFILE_TOKEN
  if (!token) return existsSync('data/languages.json') ? JSON.parse(readFileSync('data/languages.json', 'utf8')) : null
  const langs = new Map()
  let cursor = null
  do {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: `{ viewer { repositories(first: 100, after: ${cursor ? `"${cursor}"` : null}, ownerAffiliations: OWNER, isFork: false) { pageInfo { hasNextPage endCursor } nodes { languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } } } } }` }),
    })
    const page = (await res.json()).data.viewer.repositories
    for (const repo of page.nodes) {
      for (const { size, node } of repo.languages.edges) {
        if (SKIP_LANGS.has(node.name)) continue
        const cur = langs.get(node.name) || { size: 0, color: node.color || '#888' }
        cur.size += size
        langs.set(node.name, cur)
      }
    }
    cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
  } while (cursor)
  const all = [...langs.values()].reduce((n, v) => n + v.size, 0)
  const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 5)
    .map(([name, v]) => ({ name, color: v.color, pct: Math.round((v.size / all) * 1000) / 10 }))
  mkdirSync('data', { recursive: true })
  writeFileSync('data/languages.json', JSON.stringify(top, null, 2) + '\n')
  return top
}

async function stats() {
  const data = await gql(`{
    user(login: "${USER}") {
      contributionsCollection { contributionCalendar { totalContributions } }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
        totalCount
        nodes { languages(first: 10, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
      }
    }
    merged: search(query: "author:${USER} is:pr is:merged is:public -user:${USER}", type: ISSUE) { issueCount }
  }`)
  const langs = new Map()
  for (const repo of data.user.repositories.nodes) {
    for (const { size, node } of repo.languages.edges) {
      if (SKIP_LANGS.has(node.name)) continue
      const cur = langs.get(node.name) || { size: 0, color: node.color || '#888' }
      cur.size += size
      langs.set(node.name, cur)
    }
  }
  const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 5)
  const total = top.reduce((n, [, v]) => n + v.size, 0)
  return {
    contributions: data.user.contributionsCollection.contributionCalendar.totalContributions,
    repos: data.user.repositories.totalCount,
    merged: data.merged.issueCount,
    langs: (await allLanguages()) || top.map(([name, v]) => ({ name, color: v.color, pct: (v.size / total) * 100 })),
  }
}

function statsSvg(s) {
  const W = 860, H = 200, barX = 452, barW = 368
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
  const tiles = [
    [s.contributions.toLocaleString('en-US'), 'contributions in the last year'],
    [String(s.merged), 'pull requests merged into other projects'],
    [String(s.repos), 'public repositories'],
  ]
  const tileSvg = tiles.map(([n, label], i) => `
    <text x="36" y="${68 + i * 50}" font-size="30" font-weight="700" fill="#ffd700">${esc(n)}</text>
    <text x="132" y="${66 + i * 50}" font-size="15.5" fill="#c9c9c9">${esc(label)}</text>`).join('')
  let x = barX
  const shown = s.langs.reduce((n, l) => n + l.pct, 0)
  const segs = s.langs.map((l) => {
    const w = (l.pct / shown) * barW
    const seg = `<rect x="${x.toFixed(1)}" y="64" width="${Math.max(w, 2).toFixed(1)}" height="12" fill="${l.color}"/>`
    x += w
    return seg
  }).join('')
  const legend = s.langs.map((l, i) => {
    const col = i % 2, row = Math.floor(i / 2)
    const lx = barX + col * 190, ly = 112 + row * 30
    return `<circle cx="${lx + 6}" cy="${ly - 5}" r="6" fill="${l.color}"/><text x="${lx + 22}" y="${ly}" font-size="15.5" fill="#e6e6e6">${esc(l.name)} <tspan fill="#8a8a8a">${l.pct.toFixed(1)}%</tspan></text>`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="GitHub stats for Ayoola Morakinyo" font-family="${font}">
<rect width="${W}" height="${H}" rx="18" fill="#080808"/>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="18" fill="none" stroke="#ffd700" stroke-opacity=".18"/>
${tileSvg}
<line x1="424" y1="36" x2="424" y2="${H - 36}" stroke="#ffffff" stroke-opacity=".08"/>
<text x="${barX}" y="46" font-size="13" letter-spacing="3" fill="#4FC3F7">TOP LANGUAGES</text>
<clipPath id="bar"><rect x="${barX}" y="64" width="${barW}" height="12" rx="6"/></clipPath>
<g clip-path="url(#bar)">${segs}</g>
${legend}
</svg>
`
}

const posts = await latestPosts()
if (posts.length) {
  const readme = readFileSync('README.md', 'utf8')
  const next = readme.replace(/(<!-- BLOG:START -->)[\s\S]*?(<!-- BLOG:END -->)/, `$1\n${posts.join('\n')}\n$2`)
  if (next !== readme) writeFileSync('README.md', next)
}
writeFileSync('assets/stats.svg', statsSvg(await stats()))
console.log('updated')
