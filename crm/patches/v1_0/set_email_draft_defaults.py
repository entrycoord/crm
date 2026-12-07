from crm.install import seed_email_draft_defaults


def execute():
	# the feature stays off; only the defaults that are not 0 are stored (a Single stores none until written)
	seed_email_draft_defaults()
