// The object installExtensionHost() returned, kept for the page host component.
let instance = null

export function setExtensionHost(value) {
  instance = value
}

export function extensionHost() {
  return instance
}
