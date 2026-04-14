# Next up

Thread-aware email and Slack extraction has been implemented (see commit 1e85381).

## Pending: Mail.ReadWrite re-authorization

IT needs to add Delegated (not Application) permissions for:
- Mail.ReadWrite (Delegated)
- Calendars.ReadWrite (Delegated)  
- OnlineMeetings.Read (Delegated)

Then Marcel re-visits /auth/microsoft to pick up the new scopes.
Until then, draft/send email tools will fail silently.
