/** @agentflow/sdk-config: the configuration draft as an SDK part. */
export * from './types';
export * from './data';
export { actScope, cap, clone, conflictsOf, dot, eq, fieldErr, fileFlag, fileOf, flat, fmt, laneName, levelWord, modelOf, pls, setDeep, shq, stepOf } from './model';
export type { Model } from './model';
export { presetOf, presetPatch, savePlan, saveSummary } from './save';
export type { SavePlan } from './save';
export { yamlLines, yamlText } from './yaml';
export type { YamlLine } from './yaml';
export { configPart, conflictsResolved, draftRedone, draftSaved, draftUndone, dryFinished, dryStarted, fieldChanged, fieldSeam, pipelineImported, providerSeam, recognizerSeam, saveCheckSeam, saveStep, saveUndone, stepReported } from './part';
export type { ConfigApi, FieldItem, Notice, ProviderItem, RecognizerItem, SaveCheckItem } from './part';
