# AI sessions React evidence

The coordinator reports all twelve AI browser tests passed at least once. The nine adapted classic checks use the same scripted AI stream and fixture endpoints. The React frame is `console/src/console/organisms/AiPage.tsx`; the controllers are in `console/src/console/live/`.

| Row | React file and symbol | Browser test | Gap |
| --- | --- | --- | --- |
| A1 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel | React rail has no visible waiting-request badge. |
| A2 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel | — |
| A3 | `ai-panel.ts`: `createAI` | TestNextAITurns | — |
| A4 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel, TestNextAIPhase11 | — |
| A5 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel, TestNextAIPhase11 | — |
| A6 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel | — |
| A7 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel, TestNextAIPhase11 | — |
| A8 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel | — |
| A9 | `ai-panel.ts`: `createAI` | TestNextAIPhase11 | — |
| A10 | `ai-panel.ts`: `createAI` | TestNextAIFullPanel | — |
| A11 | `ai-draft.ts`: `createDraft` | TestNextAIFullDraft, TestNextAIRouteConfirm | Demo requests return a simulated-daemon error. |
| A12 | `ai-draft.ts`: `createDraft` | TestNextAIFullDraft, TestNextAIRouteConfirm | Demo requests return a simulated-daemon error. |
| A13 | `ai-delegate.ts`: `createDelegate` | TestNextAIDelegate | — |
| A14 | `ai-compare.ts`: `createCompare` | TestNextAICompare | — |
| A15 | `ai-report.ts`: `createReport` | TestNextAIReport | — |
| A16 | `ai-history.ts`: `createHistory` | TestNextAIHistory | The separate classic Timeline assertions are omitted. |
| A17 | `ai-history.ts`: `createUsage` | TestNextAIHistory | The separate classic Timeline assertions are omitted. |
| A18 | `AiPage.tsx`: `AiPage` | TestNextAIHistory, TestNextAIReport, TestNextAIDelegate, TestNextAICompare | — |

The host reads `api/state` on initial load and resync, as the original does. Draft preparation uses `api/ai/draft` and reads its confirmation manifest. These are the coordinator-authorized exceptions to the brief’s stream-only wording.

The classic rail is a link and displays a waiting-request badge; the React rail uses buttons and has no visible AI request badge. The classic navigation, focus target and badge assertions are omitted in the adapted panel checks. Settings links point to `../#settings?group=ai` because that screen remains in the classic console. The AI page uses the full center area and hides the docks to give permission changes room. The history checks omit the original Timeline reader and Timeline usage rendering because Timeline is not mounted in this branch; their AI markup-safety assertion remains. A fixture-only bridge exposes the controllers and readers when the local browser fixture installs `/fixture/checks.js`.
