import { createDialog } from '@/utils/dialogs'
import { reactive, watch } from 'vue'

// A yes/no question as a promise. Closing the dialog with the X, Esc or a click outside counts as "no", so the code
// waiting for the answer never hangs.
export function askConfirm({
  title,
  message,
  confirmLabel,
  confirmIcon,
  cancelLabel = __('Cancel'),
  theme,
}) {
  return new Promise((resolve) => {
    // createDialog() makes this object reactive and flips `show` when the dialog is dismissed
    const dialog = reactive({
      title,
      message,
      actions: [
        {
          label: cancelLabel,
          iconLeft: 'lucide-x',
          onClick: ({ close }) => {
            resolve(false)
            close()
          },
        },
        {
          label: confirmLabel,
          variant: 'solid',
          theme,
          iconLeft: confirmIcon,
          onClick: ({ close }) => {
            resolve(true)
            close()
          },
        },
      ],
    })
    createDialog(dialog)
    // `show` becomes true on the next tick; once it is true and turns false again the dialog was dismissed
    const stop = watch(
      () => dialog.show,
      (open, wasOpen) => {
        if (wasOpen && !open) {
          resolve(false)
          stop()
        }
      },
    )
  })
}
