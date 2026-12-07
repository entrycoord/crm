import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { extensionHost } from './hostInstance'
import { ExtensionContractError, loadExtensionPage } from './bundleLoader'

// Loads the bundle of one extension page into an element and tears it down again: shared by the
// Settings page host and the record tab host (so both follow the same contract and failure rules).
//
//   page       reactive getter -> { key, bundleUrl, cssUrl, contract }
//   target     ref of the element the bundle mounts into
//   extras     getter -> what only this kind of page adds to `ctx` (see host.js)
//   watchKeys  getter -> a value whose change reloads the page (default: the page key)
//   messages   { what, contractError, loadError }: `what` names the page in console messages;
//              the two texts are what the user reads, already translated
//
// A failure never leaves the host: the state becomes 'error' with the message, the rest of the
// CRM keeps working. A newer load() or an unmount invalidates a load still in flight.
export function useExtensionPage({
  page,
  target,
  extras = () => ({}),
  watchKeys = () => page().key,
  messages,
}) {
  const state = ref('loading') // loading | ready | error
  const errorMessage = ref('')

  let mounted = null // { registered, ctx } while the page is shown
  let generation = 0

  function teardown() {
    if (!mounted) return
    const { registered, ctx } = mounted
    mounted = null
    try {
      registered.unmount(target.value, ctx)
    } catch (error) {
      console.warn(
        `CRM ${messages.what} "${page().key}": unmount failed`,
        error,
      )
    }
    ctx.release()
    if (target.value) target.value.replaceChildren()
  }

  async function load() {
    const token = ++generation
    teardown()
    state.value = 'loading'
    try {
      const registered = await loadExtensionPage(page())
      if (token !== generation) return
      const host = extensionHost()
      if (!host) throw new Error('The extension host is not installed')
      const ctx = host.context(page().key, extras())
      mounted = { registered, ctx }
      // v-show keeps the element in the DOM, so the page can measure itself while it mounts
      await registered.mount(target.value, ctx)
      if (token !== generation) return teardown()
      state.value = 'ready'
    } catch (error) {
      if (token !== generation) return
      console.error(`CRM ${messages.what} "${page().key}":`, error)
      teardown()
      errorMessage.value =
        error instanceof ExtensionContractError
          ? messages.contractError
          : messages.loadError
      state.value = 'error'
    }
  }

  onMounted(load)
  watch(watchKeys, load)
  onBeforeUnmount(() => {
    generation++
    teardown()
  })

  return { state, errorMessage, load }
}
