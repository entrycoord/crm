// The accepted quotation of a lead when it is converted into a deal (pure helpers of ConvertToDealModal)

// A quotation in one of these is still a live offer
const LIVE_STATUSES = ['Open', 'Partially Ordered', 'Ordered']

// The quotations the user may name as the accepted one: not cancelled, not already on a deal
export function quotationCandidates(rows) {
  return (rows || []).filter((q) => q.docstatus !== 2 && !q.crm_deal)
}

// What the server would pick on its own: the only live submitted quotation ('' when there are none or several)
export function defaultAcceptedQuotation(candidates) {
  const live = (candidates || []).filter(
    (q) => q.docstatus === 1 && LIVE_STATUSES.includes(q.status),
  )
  return live.length === 1 ? live[0].name : ''
}

// The choices of the picker: "None" first, then every candidate as "name · variant · total"
export function quotationOptions(candidates, translate, formatMoney) {
  return [
    { label: translate('None'), value: '' },
    ...(candidates || []).map((q) => ({
      label: [q.name, q.crm_variant, formatMoney(q.grand_total, q.currency)]
        .filter(Boolean)
        .join(' · '),
      value: q.name,
    })),
  ]
}

// The deal values sent with the conversion: the accepted quotation is only named when one is chosen
export function dealWithAcceptedQuotation(dealDoc, accepted) {
  return accepted ? { ...dealDoc, accepted_quotation: accepted } : dealDoc
}
