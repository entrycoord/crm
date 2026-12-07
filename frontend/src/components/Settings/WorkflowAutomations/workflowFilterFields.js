import { getFilterableFields } from '@framework/ui/components/Filter/getFilterableFields'

/**
 * The fields the condition builder offers for a DocType, in the page language.
 *
 * The framework builds this list from the DocType's Meta and shows `label` as it came from
 * the server (English for standard fields and the framework's own "Created By" / "Assigned
 * To" entries). The same list, same filter, same order, with each label run through `__()`;
 * the stored `fieldname` is untouched. Never throws: unusable Meta gives an empty list.
 */
export function translatedFilterFields(metaFields, doctype) {
  try {
    return getFilterableFields(metaFields || [], doctype).map((field) => ({
      ...field,
      label:
        typeof field.label === 'string' && field.label
          ? __(field.label)
          : field.label,
    }))
  } catch {
    return []
  }
}
