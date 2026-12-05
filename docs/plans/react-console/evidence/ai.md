# AI sessions React evidence

The coordinator reports all twelve AI browser tests passed at least once. The nine adapted classic checks use the same scripted AI stream and fixture endpoints. The React frame is `console/src/console/organisms/AiPage.tsx`; the controllers, which hold no DOM, are in `console/src/console/screens/ai/`.

Rows A1 to A18 of [the checklist](../checklist.md) name the React file, the browser test and the pictures of each behaviour. Every view of the page is a typed React component since 2026-12-05.

The host reads `api/state` on initial load and resync, as the original does. Draft preparation uses `api/ai/draft` and reads its confirmation manifest. These are the coordinator-authorized exceptions to the brief’s stream-only wording.

The classic rail is a link; the React rail uses buttons. Both count the requests that wait. The classic navigation and focus target assertions are omitted in the adapted panel checks. Settings links point to `../#settings?group=ai` because that screen remains in the classic console. The AI page uses the full center area and hides the docks to give permission changes room. The history checks omit the original Timeline reader and Timeline usage rendering because Timeline is not mounted in this branch; their AI markup-safety assertion remains. A fixture-only bridge exposes the controllers and readers when the local browser fixture installs `/fixture/checks.js`.
