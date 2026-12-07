import {
  Badge,
  Button,
  Dialog,
  Dropdown,
  ErrorMessage,
  FormControl,
  LoadingIndicator,
  Popover,
  Switch,
  TextInput,
  Tooltip,
  toast,
} from 'frappe-ui'

// `window.crmExtensionHost.frappeUi`: the part of frappe-ui a bundle may import.
// The names are listed in hostApi.js (HOST_FRAPPE_UI_NAMES); a test keeps both in step.
export const hostFrappeUi = {
  Badge,
  Button,
  Dialog,
  Dropdown,
  ErrorMessage,
  FormControl,
  LoadingIndicator,
  Popover,
  Switch,
  TextInput,
  Tooltip,
  toast,
}
