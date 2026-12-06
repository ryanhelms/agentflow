// Package assistant translates one console chat's ACP session into AG-UI
// events and keeps the chats the console daemon holds in memory (see
// docs/design/ui/assistant.md and the ADR amendment "Console assistant:
// AG-UI over an in-process ACP session").
//
// It is pure: it reads aisession.Items and AskRecords and returns Events. It
// starts no session, opens no connection and calls no provider. The daemon's
// route (internal/webui) owns the HTTP, the confirmation and the hosting.
package assistant
