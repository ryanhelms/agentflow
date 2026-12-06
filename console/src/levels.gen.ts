// Written by scripts/check-levels.mjs. Do not edit.
export interface LevelEntry { file: string; names: string[] }
export const LEVEL_INDEX: Record<1 | 2 | 3 | 4 | 5, LevelEntry[]> = {
 "1": [
  {
   "file": "src/console/atoms/Brand.tsx",
   "names": [
    "Brand"
   ]
  },
  {
   "file": "src/console/atoms/Count.tsx",
   "names": [
    "Count"
   ]
  },
  {
   "file": "src/console/atoms/LiveDot.tsx",
   "names": [
    "LiveDot"
   ]
  },
  {
   "file": "src/console/atoms/Marked.tsx",
   "names": [
    "Marked",
    "Untrusted"
   ]
  },
  {
   "file": "src/sdk/diagram/atoms/Mark.tsx",
   "names": [
    "Mark"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Code.tsx",
   "names": [
    "Code"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Flag.tsx",
   "names": [
    "Flag"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Glyph.tsx",
   "names": [
    "Glyph",
    "GLYPHS"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Hint.tsx",
   "names": [
    "Hint"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/IconButton.tsx",
   "names": [
    "IconButton"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/NumberStepper.tsx",
   "names": [
    "NumberStepper"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/OptionSelect.tsx",
   "names": [
    "OptionSelect"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Spinner.tsx",
   "names": [
    "Spinner"
   ]
  },
  {
   "file": "src/sdk/ui/atoms/Toggle.tsx",
   "names": [
    "Toggle"
   ]
  }
 ],
 "2": [
  {
   "file": "src/console/molecules/ChangeRow.tsx",
   "names": [
    "ChangeRow"
   ]
  },
  {
   "file": "src/console/molecules/CliRow.tsx",
   "names": [
    "CliRow"
   ]
  },
  {
   "file": "src/console/molecules/EventRow.tsx",
   "names": [
    "EventRow"
   ]
  },
  {
   "file": "src/console/molecules/KeyHint.tsx",
   "names": [
    "KeyHint"
   ]
  },
  {
   "file": "src/console/molecules/LiveFact.tsx",
   "names": [
    "LiveFact"
   ]
  },
  {
   "file": "src/console/molecules/LiveRows.tsx",
   "names": [
    "LiveUpdateProvider",
    "Fact",
    "LiveRow",
    "LiveList",
    "CommandBox"
   ]
  },
  {
   "file": "src/console/molecules/Note.tsx",
   "names": [
    "Note"
   ]
  },
  {
   "file": "src/console/molecules/UsesList.tsx",
   "names": [
    "UsesList"
   ]
  },
  {
   "file": "src/console/molecules/YamlView.tsx",
   "names": [
    "YamlView"
   ]
  },
  {
   "file": "src/console/molecules/ai/AskBody.tsx",
   "names": [
    "OwnToolBody",
    "ResolvedBody"
   ]
  },
  {
   "file": "src/console/molecules/ai/Canceller.tsx",
   "names": [
    "Canceller"
   ]
  },
  {
   "file": "src/console/molecules/ai/Manifest.tsx",
   "names": [
    "Label",
    "ManifestView",
    "ConfirmRoute"
   ]
  },
  {
   "file": "src/console/molecules/ai/Written.tsx",
   "names": [
    "CopyText",
    "Written"
   ]
  },
  {
   "file": "src/console/molecules/ai/parts.tsx",
   "names": [
    "StateTag",
    "TextBox",
    "Command",
    "Offer",
    "Term"
   ]
  },
  {
   "file": "src/console/molecules/ai/stream.tsx",
   "names": [
    "AgentData",
    "Exactly",
    "Scroller",
    "PromptBox",
    "Lazy",
    "DiffBody",
    "TerminalLines",
    "StreamBlockBody"
   ]
  },
  {
   "file": "src/console/molecules/assistant/ChatCards.tsx",
   "names": [
    "ConfirmCard",
    "AskCard",
    "PlanList",
    "ChatProblem"
   ]
  },
  {
   "file": "src/console/molecules/assistant/ChatRows.tsx",
   "names": [
    "UserMessage",
    "AgentText",
    "ThinkingBlock",
    "ChatEmpty",
    "ToolCallRow"
   ]
  },
  {
   "file": "src/console/molecules/assistant/Composer.tsx",
   "names": [
    "Composer"
   ]
  },
  {
   "file": "src/console/molecules/settings/TableControl.tsx",
   "names": [
    "MapControl",
    "ListControl"
   ]
  },
  {
   "file": "src/console/molecules/settings/controls.tsx",
   "names": [
    "ToggleControl",
    "SelectControl",
    "ProviderControl",
    "StepperControl",
    "DurationControl",
    "TextControl",
    "FileControl",
    "CredentialControl",
    "ChipsControl",
    "BranchControl",
    "ReadonlyControl"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/BayNode.tsx",
   "names": [
    "BayNode"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/LaneNode.tsx",
   "names": [
    "LaneNode"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/PathEdge.tsx",
   "names": [
    "PathEdge"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/SocketNode.tsx",
   "names": [
    "SocketNode"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/StepNode.tsx",
   "names": [
    "StepNode"
   ]
  },
  {
   "file": "src/sdk/diagram/molecules/WireEdge.tsx",
   "names": [
    "WireEdge"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/ChipsInput.tsx",
   "names": [
    "ChipsInput"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/Dialog.tsx",
   "names": [
    "Dialog"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/Field.tsx",
   "names": [
    "Field"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/ListRow.tsx",
   "names": [
    "ListRow",
    "ListHead"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/Menu.tsx",
   "names": [
    "Menu",
    "MenuButton"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/RadioList.tsx",
   "names": [
    "RadioList"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/Section.tsx",
   "names": [
    "Section"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/SegSwitch.tsx",
   "names": [
    "SegSwitch"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/StepList.tsx",
   "names": [
    "StepList"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/SuggestInput.tsx",
   "names": [
    "SuggestInput"
   ]
  },
  {
   "file": "src/sdk/ui/molecules/TabBar.tsx",
   "names": [
    "TabBar"
   ]
  }
 ],
 "3": [
  {
   "file": "src/console/contracts/states.ts",
   "names": [
    "STATE_NAMES"
   ]
  },
  {
   "file": "src/console/contracts/wire.gen.ts",
   "names": [
    "WIRE_DECODERS"
   ]
  },
  {
   "file": "src/console/daemon.ts",
   "names": [
    "DAEMON_EVENTS",
    "FEED_MS"
   ]
  },
  {
   "file": "src/console/host.ts",
   "names": [
    "HOST_EVENTS",
    "PROVIDER_ROLES"
   ]
  },
  {
   "file": "src/console/live/example.ts",
   "names": [
    "EXAMPLE_LOADED",
    "EXAMPLE_REQUESTS"
   ]
  },
  {
   "file": "src/console/live/overview.ts",
   "names": [
    "OPERATIONS",
    "ROLE_NAMES",
    "STREAM_LABELS",
    "OFFLINE_NOTES",
    "ACTION_NAMES"
   ]
  },
  {
   "file": "src/console/organisms/ActivityPanel.tsx",
   "names": [
    "ActivityPanel"
   ]
  },
  {
   "file": "src/console/organisms/AiPage.tsx",
   "names": [
    "AiPage"
   ]
  },
  {
   "file": "src/console/organisms/ApprovalsPanel.tsx",
   "names": [
    "ApprovalsPanel"
   ]
  },
  {
   "file": "src/console/organisms/Assistant.tsx",
   "names": [
    "AssistantPanel"
   ]
  },
  {
   "file": "src/console/organisms/ComponentsPage.tsx",
   "names": [
    "ComponentsPage"
   ]
  },
  {
   "file": "src/console/organisms/ConfigField.tsx",
   "names": [
    "ConfigField",
    "AddProperty"
   ]
  },
  {
   "file": "src/console/organisms/ConnectionScreen.tsx",
   "names": [
    "ConnectionScreen"
   ]
  },
  {
   "file": "src/console/organisms/Dialogs.tsx",
   "names": [
    "Dialogs"
   ]
  },
  {
   "file": "src/console/organisms/Dock.tsx",
   "names": [
    "RightDock",
    "BottomDock"
   ]
  },
  {
   "file": "src/console/organisms/FilesPage.tsx",
   "names": [
    "FilesPage"
   ]
  },
  {
   "file": "src/console/organisms/FlowCanvas.tsx",
   "names": [
    "FlowCanvas"
   ]
  },
  {
   "file": "src/console/organisms/HarnessesScreen.tsx",
   "names": [
    "HarnessesScreen"
   ]
  },
  {
   "file": "src/console/organisms/Inspector.tsx",
   "names": [
    "TransField",
    "JOB_ON",
    "Inspector"
   ]
  },
  {
   "file": "src/console/organisms/InstalledPlugins.tsx",
   "names": [
    "InstalledPlugins"
   ]
  },
  {
   "file": "src/console/organisms/NavigationNote.tsx",
   "names": [
    "NavigationNote"
   ]
  },
  {
   "file": "src/console/organisms/OverviewPage.tsx",
   "names": [
    "LiveAnnouncer",
    "OverviewPage"
   ]
  },
  {
   "file": "src/console/organisms/PipelinePage.tsx",
   "names": [
    "PipelinePage"
   ]
  },
  {
   "file": "src/console/organisms/PluginsPage.tsx",
   "names": [
    "PluginsPage"
   ]
  },
  {
   "file": "src/console/organisms/Rail.tsx",
   "names": [
    "Rail"
   ]
  },
  {
   "file": "src/console/organisms/RealFilesPage.tsx",
   "names": [
    "RealFilesPage"
   ]
  },
  {
   "file": "src/console/organisms/RealSaveDialog.tsx",
   "names": [
    "RealSaveDialog"
   ]
  },
  {
   "file": "src/console/organisms/SdkPage.tsx",
   "names": [
    "SdkPage"
   ]
  },
  {
   "file": "src/console/organisms/SdkReach.tsx",
   "names": [
    "ConnectionsTab",
    "ScreenEventsTab",
    "PackagesTab"
   ]
  },
  {
   "file": "src/console/organisms/SettingsPage.tsx",
   "names": [
    "SettingsPage"
   ]
  },
  {
   "file": "src/console/organisms/StatusBar.tsx",
   "names": [
    "StatusBar"
   ]
  },
  {
   "file": "src/console/organisms/StreamState.tsx",
   "names": [
    "StreamState"
   ]
  },
  {
   "file": "src/console/organisms/Timeline.tsx",
   "names": [
    "Timeline"
   ]
  },
  {
   "file": "src/console/organisms/TopBar.tsx",
   "names": [
    "MOD",
    "TopBar"
   ]
  },
  {
   "file": "src/console/organisms/ai/CompareView.tsx",
   "names": [
    "CompareView"
   ]
  },
  {
   "file": "src/console/organisms/ai/DelegateView.tsx",
   "names": [
    "DelegateView"
   ]
  },
  {
   "file": "src/console/organisms/ai/DraftView.tsx",
   "names": [
    "DraftView"
   ]
  },
  {
   "file": "src/console/organisms/ai/HistoryView.tsx",
   "names": [
    "HistoryView"
   ]
  },
  {
   "file": "src/console/organisms/ai/ReportView.tsx",
   "names": [
    "ReportView"
   ]
  },
  {
   "file": "src/console/organisms/ai/SessionsView.tsx",
   "names": [
    "SessionsView"
   ]
  },
  {
   "file": "src/console/organisms/ai/UsageView.tsx",
   "names": [
    "UsageView"
   ]
  },
  {
   "file": "src/console/organisms/panels.tsx",
   "names": [
    "ChangesPanel",
    "YamlPanel",
    "ChecksPanel",
    "EventsPanel",
    "HistoryPanel",
    "CliPanel",
    "BUILT_IN_PANELS"
   ]
  },
  {
   "file": "src/console/organisms/settings/SettingsBar.tsx",
   "names": [
    "SettingsBar"
   ]
  },
  {
   "file": "src/console/organisms/settings/SettingsFields.tsx",
   "names": [
    "SettingsFields"
   ]
  },
  {
   "file": "src/console/organisms/settings/SettingsReview.tsx",
   "names": [
    "SettingsReview"
   ]
  },
  {
   "file": "src/console/organisms/settings/use.tsx",
   "names": [
    "Diagnostics",
    "Said"
   ]
  },
  {
   "file": "src/console/part.ts",
   "names": [
    "EXAMPLES",
    "VIEWS",
    "HOME",
    "DOCK_DEFAULT",
    "STRIP",
    "BUILT_IN"
   ]
  },
  {
   "file": "src/console/picker/worktrees.ts",
   "names": [
    "LOADING"
   ]
  },
  {
   "file": "src/console/screens/harnesses/model.ts",
   "names": [
    "ID_FORM",
    "SETTINGS_GROUP",
    "PROBE_EVERY",
    "CHECK_EVERY",
    "ASKED_FOR",
    "INSTALL_LINES",
    "STATE_NAMES",
    "KIND_VIEWS"
   ]
  },
  {
   "file": "src/console/screens/overview/panels-model.ts",
   "names": [
    "CI_LABELS",
    "HEALTH_LABELS"
   ]
  },
  {
   "file": "src/console/screens/overview/timeline-model.ts",
   "names": [
    "PAGE_SIZE",
    "STATE_VIEWS"
   ]
  },
  {
   "file": "src/console/screens/plugins/model.ts",
   "names": [
    "MAX_LETTERS",
    "STATE_VIEWS",
    "TIER_VIEWS"
   ]
  },
  {
   "file": "src/console/screens/settings/example.ts",
   "names": [
    "SETTINGS_CATALOG"
   ]
  },
  {
   "file": "src/plugins/ciCost.tsx",
   "names": [
    "CostPanel"
   ]
  },
  {
   "file": "src/plugins/developer.tsx",
   "names": [
    "LearningPanel"
   ]
  },
  {
   "file": "src/plugins/releaseCalendar.tsx",
   "names": [
    "CalendarPanel"
   ]
  },
  {
   "file": "src/sdk/assistant/provider.tsx",
   "names": [
    "AGENT_ID",
    "AssistantProvider"
   ]
  },
  {
   "file": "src/sdk/creator/part.ts",
   "names": [
    "TEMPLATES"
   ]
  },
  {
   "file": "src/sdk/diagram/layout.ts",
   "names": [
    "NW"
   ]
  },
  {
   "file": "src/sdk/diagram/organisms/Diagram.tsx",
   "names": [
    "Diagram"
   ]
  },
  {
   "file": "src/sdk/diagram/organisms/DiagramControls.tsx",
   "names": [
    "DiagramControls"
   ]
  },
  {
   "file": "src/sdk/diagram/organisms/LensSwitch.tsx",
   "names": [
    "LensSwitch"
   ]
  },
  {
   "file": "src/sdk/gateway/part.ts",
   "names": [
    "SCOPES"
   ]
  },
  {
   "file": "src/sdk/ui/organisms/TipLayer.tsx",
   "names": [
    "TipLayer"
   ]
  },
  {
   "file": "src/sdk/ui/organisms/Toasts.tsx",
   "names": [
    "Toasts"
   ]
  }
 ],
 "4": [
  {
   "file": "src/console/templates/ConsoleTemplate.tsx",
   "names": [
    "ConsoleTemplate"
   ]
  }
 ],
 "5": [
  {
   "file": "src/console/pages/ConsolePage.tsx",
   "names": [
    "ConsolePage"
   ]
  },
  {
   "file": "src/console/pages/PickerPage.tsx",
   "names": [
    "PickerPage"
   ]
  }
 ]
};
