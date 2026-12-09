// The title and message of the error page of a Lead / Deal page when its document cannot be loaded.
// `translate` is `__`. A missing document and a missing right get a plain sentence of their own; the
// framework's text for a permission error is a technical one ("Not permitted via controller permission check").
export function recordErrorTexts(err, translate = (text) => text) {
  if (err?.exc_type === 'DoesNotExistError') {
    return {
      title: translate('Document not found'),
      message: translate(err.messages?.[0] || 'An error occurred'),
    }
  }
  if (err?.exc_type === 'PermissionError') {
    return {
      title: translate('No permission'),
      message: translate('You do not have permission to open this record.'),
    }
  }
  return {
    title: translate('Error occurred'),
    message: translate(err?.messages?.[0] || 'An error occurred'),
  }
}
