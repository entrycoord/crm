frappe.ui.form.on('Quotation', {
	refresh(frm) {
		// the CRM record the quotation belongs to, shown as a link to its CRM page
		for (const [fieldname, route] of [
			['crm_deal', 'deals'],
			['crm_lead', 'leads'],
		]) {
			const field = frm.get_field(fieldname)
			if (!field) continue
			// Render as a link only works for read only display an editable data
			field.df.read_only = 1
			field.df.formatter = (value) =>
				value
					? `<a href="${window.location.origin}/crm/${route}/${encodeURIComponent(value)}" target="_blank" rel="noopener">${frappe.utils.escape_html(value)}</a>`
					: value
			field.refresh()
		}
	},
	onload(frm) {
		const crm_deal = frm.doc.crm_deal || frappe.route_options?.crm_deal
		const crm_lead = frm.doc.crm_lead || frappe.route_options?.crm_lead
		if (!crm_deal && !crm_lead) return
		if ((frm.doc.items || []).some((i) => i.item_code)) return

		frappe.call({
			method: 'crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.prefill_quotation_items',
			args: crm_deal ? { crm_deal } : { crm_lead },
			callback: async (r) => {
				if (!r.message || !r.message.length) return
				if (!frm.doc.price_list_currency && frm.doc.currency) {
					await frm.set_value('price_list_currency', frm.doc.currency)
				}
				frm.clear_table('items')
				for (const item of r.message) {
					const row = frm.add_child('items')
					await frappe.model.set_value(row.doctype, row.name, 'item_code', item.item_code)
					await frappe.model.set_value(row.doctype, row.name, 'qty', item.qty)
					// price_list_rate must be set before discount_percentage: ERPNext
					// resets the discount to 0 when price_list_rate is falsy.
					await frappe.model.set_value(row.doctype, row.name, 'price_list_rate', item.price_list_rate)
					await frappe.model.set_value(row.doctype, row.name, 'discount_percentage', item.discount_percentage)
				}
				frm.refresh_field('items')
			},
		})
	},
})
