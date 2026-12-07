import { ref } from 'vue'
import { WIDE_HEADER_MIN_WIDTH } from '@/utils/customActions'

// One shared, reactive "is the window wide enough for icon + label header buttons" flag.
const query =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia(`(min-width: ${WIDE_HEADER_MIN_WIDTH}px)`)
    : null

export const isWideHeader = ref(query ? query.matches : true)

if (query) {
  query.addEventListener('change', (event) => {
    isWideHeader.value = event.matches
  })
}
