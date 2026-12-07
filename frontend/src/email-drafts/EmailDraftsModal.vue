<template>
  <Dialog
    v-model:open="show"
    :title="__('Drafts')"
    size="4xl"
    @after-leave="onAfterLeave"
  >
    <template #default>
      <div data-testid="email-drafts-modal">
        <div class="flex items-center gap-2">
          <TextInput
            ref="searchInput"
            v-model="search"
            class="w-full"
            type="text"
            :placeholder="__('Search')"
          >
            <template #prefix>
              <span
                class="lucide-search h-4 w-4 text-ink-gray-4"
                aria-hidden="true"
              />
            </template>
          </TextInput>
          <Button
            :label="__('New email')"
            icon-left="lucide-plus"
            @click="startNew"
          />
        </div>
        <div class="mt-4 max-h-[560px] overflow-y-auto overflow-x-hidden">
          <div
            v-if="list.loading && !own.length && !related.length"
            class="flex h-56 items-center justify-center"
          >
            <LoadingIndicator class="size-4" />
          </div>
          <div
            v-else-if="list.failed && !own.length && !related.length"
            class="flex h-56 flex-col items-center justify-center gap-3"
          >
            <div class="text-p-sm text-ink-gray-5">
              {{ __('The drafts could not be loaded.') }}
            </div>
            <Button
              icon-left="lucide-refresh-cw"
              :label="__('Try again')"
              @click="list.reload()"
            />
          </div>
          <template v-else-if="own.length || related.length">
            <div
              v-if="own.length"
              class="grid grid-cols-1 gap-2 sm:grid-cols-3"
              data-testid="email-drafts-own"
            >
              <EmailDraftCard
                v-for="item in own"
                :key="item.name"
                :item="item"
                :loading="busy === item.name"
                @open="open(item.name)"
                @delete="confirmDelete(item)"
                @keep="keep(item)"
              />
            </div>
            <div v-if="related.length" data-testid="email-drafts-related">
              <div
                class="mb-2 text-base-semibold text-ink-gray-7"
                :class="own.length ? 'mt-5' : ''"
              >
                {{ __('Drafts of the lead') }}
              </div>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <EmailDraftCard
                  v-for="item in related"
                  :key="item.name"
                  :item="item"
                  :loading="busy === item.name"
                  @open="open(item.name)"
                  @delete="confirmDelete(item)"
                  @keep="keep(item)"
                />
              </div>
            </div>
          </template>
          <div
            v-else
            class="flex h-56 items-center justify-center text-p-sm text-ink-gray-4"
          >
            {{
              search
                ? __('No draft matches your search')
                : __('No other drafts on this record')
            }}
          </div>
        </div>
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import { askConfirm } from './confirmDialog'
import { Button, Dialog, LoadingIndicator, TextInput, toast } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'
import EmailDraftCard from './EmailDraftCard.vue'
import { deleteDraft, keepDraft } from './emailDraftApi'

const props = defineProps({
  // the object `useEmailDraft` returns
  drafts: { type: Object, required: true },
})
const show = defineModel({ type: Boolean })

const search = ref('')
const searchInput = ref(null)
const busy = ref('')
// what to do once the dialog is gone: the email box is rewritten behind it
const pending = ref(null)

const list = computed(() => props.drafts.recordDrafts)

// the draft in the email box is not in the list: it is open already
const matching = computed(() => {
  const query = search.value.trim().toLowerCase()
  return list.value.items.filter(
    (item) =>
      item.name !== props.drafts.currentName.value &&
      (!query ||
        `${item.snippet} ${item.to_first ?? ''} ${item.subject ?? ''}`
          .toLowerCase()
          .includes(query)),
  )
})
const own = computed(() => matching.value.filter((item) => !item.related))
const related = computed(() => matching.value.filter((item) => item.related))

function onAfterLeave() {
  const run = pending.value
  pending.value = null
  run?.()
}

function open(name) {
  pending.value = () => props.drafts.resume(name)
  show.value = false
}

function startNew() {
  pending.value = () => props.drafts.startNew()
  show.value = false
}

async function confirmDelete(item) {
  const confirmed = await askConfirm({
    title: __('Delete this draft?'),
    message: __('The draft is deleted for good.'),
    confirmLabel: __('Delete'),
    confirmIcon: 'lucide-trash-2',
    theme: 'red',
  })
  if (!confirmed) return
  busy.value = item.name
  try {
    await deleteDraft(item.name)
    list.value.remove(item.name)
  } catch {
    toast.error(__('The draft could not be deleted.'))
  } finally {
    busy.value = ''
  }
}

async function keep(item) {
  busy.value = item.name
  try {
    await keepDraft(item.name)
    await list.value.reload()
  } catch {
    toast.error(__('The draft could not be kept. Try again in a moment.'))
  } finally {
    busy.value = ''
  }
}

watch(show, (opened) => {
  if (!opened) return
  search.value = ''
  list.value.reload()
  nextTick(() => searchInput.value?.el?.focus?.())
})
</script>
