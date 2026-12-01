/** Every supported site. A site is { name, match(url) → m | null, card(m, ctx) → card | null }. No card → the crawler is sent to the original link. */
import { dcinside } from './dcinside.js'
import { naverblog } from './naverblog.js'
import { chzzk } from './chzzk.js'
import { soop } from './soop.js'
import { arca } from './arca.js'
import { instiz } from './instiz.js'

export const SITES = [dcinside, naverblog, chzzk, soop, arca, instiz]
