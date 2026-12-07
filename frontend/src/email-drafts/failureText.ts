import type { SaveErrorKind } from './emailDraftCore'

/** Why a save failed, in a sentence for a person. */
export function failureText(
  kind: SaveErrorKind | undefined,
  reason?: string,
): string {
  switch (kind) {
    case 'offline':
      return __('There is no connection to the server.')
    case 'rate':
      return __('Too many saves in a minute. The next try follows soon.')
    case 'session':
      return __('You are signed out. Sign in again to save drafts.')
    case 'permission':
      return __('You may not save a draft on this record.')
    case 'invalid':
      return reason || __('The server refused the draft.')
    case 'gone':
      return __('This draft no longer exists on the server.')
    default:
      return reason || __('The server could not save the draft.')
  }
}
