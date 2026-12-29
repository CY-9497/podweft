// Export the same synthetic fixture used by the browser suite as a static,
// read-only preview. No HTTP bridge, live Orca, or real home directory.
import { realpathSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { start, deactivate } from '../worker.mjs'
import { seedPanel } from '../tests/panel-data.mjs'
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'podweft-preview-')))
const out = home + '.html',
  base = join(home, '.orca-rd'),
  cache = join(home, 'Orca')
const paths = { home, base, cache, db: join(base, 'state.sqlite') }
const methods = new Map()
mkdirSync(cache)
try {
  start(
    {
      storage: new Map(),
      commands: { register() {} },
      panels: { handle: (k, v) => methods.set(k, v), post() {} },
      log() {},
    },
    paths,
    async (group, verb) => {
      if (group === 'status') return { app: { running: true }, target: { kind: 'local' } }
      if (group === 'bot' && verb === 'list') return { bots: [{ id: 'demo', name: '前端工程师' }] }
      throw Error('Only local preview data available')
    },
  )
  const request = (key, v = {}) => methods.get('pw.' + key)(v)
  await request('initialize')
  seedPanel(paths)
  const data = {}
  for (const name of [
    'settings',
    'language',
    'resources',
    'workflow',
    'list',
    'bots',
    'catalog',
    'diagnostics',
    'setupPreview',
  ])
    data[name] = await request(name)
  const selected = data.settings.settings?.teams?.[data.settings.selected] ?? '研发团队'
  data.teamSettings = await request('teamSettings', { name: selected })
  data.teamAuthority = await request('teamAuthority', { selected })
  for (const { item } of data.list.cards) {
    for (const key of ['run', 'detail']) data[key + item] = await request(key, { item })
  }
  const fixture = JSON.stringify(data).replaceAll('<', '\\u003c')
  const src = new URL('../src/', import.meta.url)
  const mock = `<script>
 const fixture=${fixture}
 window.orca={on(){},plugin:{on(){},async request(key,params={}){
   const method=key.slice(3)
   if ((method==='teamAuthority'||method==='workflow')&&params.confirmed)throw Error('Preview is read-only')
   if(method==='language'&&params.language)fixture.language.language=params.language
   const target=method==='run'||method==='detail'?method+params.item:method
   if(!Object.hasOwn(fixture,target))throw Error('Preview is read-only')
   return structuredClone(fixture[target])
 }}}
 </script>`
  const html = readFileSync(new URL('sidebar.html', src), 'utf8')
    .replace('<head>', '<head><base href="' + src.href + '">')
    .replace('<title>Podweft</title>', '<title>Podweft · 隔离预览</title>')
    .replace('<script src="./panel.js">', () => mock + '<script src="./panel.js">')
  writeFileSync(out, html)
  console.log(pathToFileURL(out).href)
} finally {
  deactivate()
  rmSync(home, { recursive: true, force: true })
}
