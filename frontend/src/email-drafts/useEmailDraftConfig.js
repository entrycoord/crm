import { ref } from 'vue'
import { getDraftConfig } from './emailDraftApi'

// Whether email drafts are on, and how they are saved (FCRM Settings, read by the server). Everything is off until the
// server answered, and when no answer ever comes: the email box then works as it always did.
export const emailDraftsEnabled = ref(false)
export const emailDraftAutosave = ref(true)
export const emailDraftAutosaveSeconds = ref(5)
// True once the server answered (a failed answer does not count: "off" is then only a guess)
export const emailDraftConfigLoaded = ref(false)

const SECONDS = [5, 10, 30, 60]
let request = null

function apply(config, answered = true) {
  if (answered) emailDraftConfigLoaded.value = true
  emailDraftsEnabled.value = Boolean(config?.enable_email_drafts)
  emailDraftAutosave.value = config?.email_draft_autosave !== false
  const seconds = Number(config?.email_draft_autosave_seconds)
  emailDraftAutosaveSeconds.value = SECONDS.includes(seconds) ? seconds : 5
}

// One request for the whole page; every component that needs the setting asks through here.
export function loadEmailDraftConfig() {
  request ??= reloadEmailDraftConfig()
  return request
}

// Ask the server again (the settings page saved, or the window came back).
export function reloadEmailDraftConfig() {
  const pending = getDraftConfig()
    .then(apply)
    .catch((error) => {
      // a failed answer keeps what was known before; with nothing known the box works as it always did (off)
      console.warn('The email draft setting could not be read', error)
      if (!emailDraftConfigLoaded.value) apply(null, false)
    })
  request = pending
  return pending
}
