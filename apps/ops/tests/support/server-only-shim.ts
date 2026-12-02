// run-step without the react-server condition (S18: the PDF renderer needs React's client build): `server-only`
// throws outside a React Server Component, so it resolves to an empty module here, as in bun test's preload.
import { plugin } from 'bun'

plugin({
  name: 'server-only-shim',
  setup(build) {
    build.module('server-only', () => ({ exports: {}, loader: 'object' }))
  },
})
