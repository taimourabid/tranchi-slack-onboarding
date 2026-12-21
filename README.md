# Tranchi onboarding: Slack channel automation

When the GHL workflow "Enterprise Onboarding Call - Appointment Confirmation + Reminder" runs, it calls this service. The service then:
1. Creates a private channel named `tranchi-ai-x-<client name>`. If that name is taken, it adds `-2`, `-3` and so on.
2. Adds Taimour, Deeb and Marc to the channel.
3. Sends the client a Slack Connect invite by email. If the invite fails, it posts a warning in the channel.

Setup: Slack app 'Tranchi Onboarding' (scopes groups:write, groups:write.invites, conversations.connect:write, chat:write), deployed on Render with env vars SLACK_BOT_TOKEN and WEBHOOK_SECRET, called from GHL by a POST webhook to /ghl/onboarding with header x-webhook-secret. Put the webhook on the confirmation branch only so reminders don't create extra channels.
