// v-truncate-tip: text that is cut with an ellipsis (`truncate`) gets a native
// tooltip with the full text, but only while it is actually cut. Rule 13: wrap or
// truncate with a tooltip, never scroll horizontally.

function syncTitle(el) {
  if (el.scrollWidth > el.clientWidth) {
    el.title = (el.textContent || '').trim()
  } else {
    el.removeAttribute('title')
  }
}

export const vTruncateTip = {
  mounted(el) {
    el.addEventListener('mouseenter', () => syncTitle(el))
  },
}

export default vTruncateTip
