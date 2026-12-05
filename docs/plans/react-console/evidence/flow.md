# Flow editor evidence

The original `GET api/state` load, Resync and configuration-change reload supply file records. Opening Flow, Files or the save dialog describes each editable file through the original `POST api/document` endpoint so the diagram can use the values and schemas. This describes more files at opening than the original selected-file editor, a request-timing deviation under the coordinator's clarification. Field changes use `POST api/document/edit`; provider switches use the original `POST api/compose`. There is no polling or new daemon contract. The coordinator ran the passing browser tests outside the sandbox.

| Row | React file and symbol | Test | Gap |
| --- | --- | --- | --- |
| F1 | `organisms/FlowCanvas.tsx` `FlowCanvas`; `organisms/RealFilesPage.tsx` `RealFilesPage` | `TestNextFlowBrowser`, `TestNextFlowStatesBrowser` | None identified. |
| F2 | `sdk/config/real.ts` `realConfig.edit`; `organisms/RealFilesPage.tsx` `Values`; `organisms/ConfigField.tsx` `ConfigField` | `TestNextFlowBrowser`, `TestNextFlowFieldsBrowser`, `TestNextFlowTypedBrowser` | Diagram branch and pipeline actions without corresponding repository fields are refused; actual file keys remain editable in Files. |
| F3 | `organisms/RealFilesPage.tsx` `RealFilesPage` | `TestNextFlowFieldsBrowser` | None identified. |
| F4 | `sdk/config/real.ts` `realConfig` | `TestNextFlowFieldsBrowser`, `TestNextFlowConfigChangeBrowser` | Unfinished text before staging is not retained on reload. |
| F5 | `organisms/RealSaveDialog.tsx` `RealSaveDialog` | `TestNextFlowBrowser`, `TestNextFlowFailureBrowser` | None identified. |
| F6 | `organisms/RealSaveDialog.tsx` `preview` | `TestNextFlowBrowser`, `TestNextFlowFailureBrowser` | None identified. |
| F7 | `organisms/RealSaveDialog.tsx` `publish` | `TestNextFlowBrowser`, `TestNextFlowFailureBrowser` | No engine journal exists for undoing a file publication; `api/settings/undo` targets a different journal. |
| F8 | `organisms/RealSaveDialog.tsx` `approvalExplanation` | `TestNextFlowBrowser` | Inspection opens the original autonomy settings screen. |
