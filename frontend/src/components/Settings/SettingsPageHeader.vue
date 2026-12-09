<template>
  <!-- Title block + actions of a settings page. The two wrap (flex-wrap): on a phone a wide action
       button drops under the description instead of cutting the title, and a title that needs two
       lines pushes the description down instead of overlapping it (no fixed title height). -->
  <div
    class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 text-ink-gray-8"
    data-settings-header
  >
    <div class="flex min-w-0 flex-1 basis-40 flex-col gap-1">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <slot name="title">
          <h2
            class="min-w-0 break-words text-2xl-semibold leading-tight text-ink-gray-8"
          >
            {{ title }}
          </h2>
        </slot>
        <slot name="title-suffix" />
      </div>
      <slot v-if="Boolean($slots['description'])" name="description" />
      <p v-else-if="description" class="text-p-base text-ink-gray-6">
        {{ description }}
      </p>
    </div>
    <div
      v-if="Boolean($slots['actions'])"
      class="flex shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden"
    >
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup>
defineProps({
  title: { type: String, default: '' },
  description: { type: String, default: '' },
})
</script>
