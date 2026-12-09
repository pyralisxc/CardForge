"use client";

import { notifyGuideStep } from '@/features/guide/client';
import type { TemplateSaveReceipt } from '../lib/templateSaveReceipt';
import { retainTemplatePipelineAttempt, resolveTemplatePipelineAttempt } from '../lib/templatePipelineAttempts';
import type { ManagedRasterSelection } from '@/features/pipeline/client';

import { useCallback, useRef, useState } from 'react';
import { nanoid } from 'nanoid';

import type { CardFace, StoredDisplayCard } from '@/domain/cards';
import {
  createPersonalTemplateFork,
  createPersonalTemplateRevision,
  getTemplateLineageId,
  reconstructMinimalTemplateObject,
  type AppearanceStylePreset,
  type TCGCardTemplate,
} from '@/domain/templates';
import { useProjectStore, selectAllTemplates, getTemplateOwnerSetId, type TemplateCommitChangeInput } from '@/features/project/client/workspace';
import { forgetAgentTemplateLink, syncAgentTemplateSave } from '@/features/studio-documents/client';
import { ApiClientError, requireOkResponse } from '@/infrastructure/http/clientResponses';
import { buildTemplateSaveImpact, type TemplateSaveImpact } from '../lib/templateSaveImpact';
import { templateReviewBaseSchema, templateReviewReceiptSchema, templateReviewPayload, templateReviewRequestText } from '@/features/pipeline/client';

type ToastFn = (message: { title: string; description: string; variant?: 'default' | 'destructive' }) => unknown;

interface TemplateLibraryCapabilities {
  canSubmitTemplateRevisions: boolean;
  canPublishSharedLibrary: boolean;
}

export interface TemplateDesignScope {
  artifactIds: string[];
  face: CardFace;
}

export interface PendingTemplateSaveImpact {
  templateName: string;
  affectedArtifactCount: number;
  selectedArtifactCount: number;
  removedFieldKeys: string[];
  addedRequiredFieldKeys: string[];
  canSaveShared: boolean;
  canFork: boolean;
  variantName: string;
}

interface PendingTemplateSaveInternal {
  template: TCGCardTemplate;
  source: TCGCardTemplate | null;
  impact: TemplateSaveImpact;
  scopeIds: string[];
  face: CardFace;
  setId: string | null;
  resolve: (receipt: TemplateSaveReceipt) => void;
  reject: (error: Error) => void;
}

interface UseTemplateLibraryActionsInput {
  addOrUpdateAppearanceStyle: (style: AppearanceStylePreset) => string;
  addOrUpdateTemplate: (template: TCGCardTemplate, source?: TCGCardTemplate['templateSource']) => string;
  commitTemplateChange: (input: TemplateCommitChangeInput) => string;
  clearPersonalTemplateOverride: (templateId: string) => void;
  appearanceStyles: AppearanceStylePreset[];
  cloneTemplate: (templateId: string) => string | null;
  deleteAppearanceStyle: (styleId: string) => void;
  deleteTemplate: (templateId: string, source?: TCGCardTemplate['templateSource']) => void;
  projectCapabilities: TemplateLibraryCapabilities;
  setGeneratorSelectedTemplateId: (id: string | null) => void;
  setTemplateEditorSelectedTemplateId: (id: string | null) => void;
  storedCards: StoredDisplayCard[];
  templates: TCGCardTemplate[];
  toast: ToastFn;
  contextSetId?: string | null;
  designScope?: TemplateDesignScope | null;
}

const mutateShippedLibrary = async (path: '/api/styles' | '/api/templates' | '/api/templates/submissions' | '/api/owner/pipeline/template-revisions', method: 'POST' | 'DELETE', body: unknown, fallback: string, headers?: Record<string, string>) => {
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  await requireOkResponse(response, fallback);
  return await response.json() as Record<string, unknown>;
};

export const createSharedLineageDraft = (template: TCGCardTemplate, source: TCGCardTemplate, createId: () => string): TCGCardTemplate => reconstructMinimalTemplateObject({
  ...template,
  id: source.id,
  templateSource: 'user',
  templateLibrarySource: 'personal',
  templateRegistryStatus: 'draft',
  templateLineageId: getTemplateLineageId(source) ?? source.id ?? undefined,
  // Keep the published base revision number for optimistic shared submission;
  // exact local draft identity is separate from that provider revision number.
  templateRevision: source.templateRevision ?? 0,
  templateRevisionId: `template-draft-${createId()}`,
  templateParentRevisionId: source.templateRevisionId,
  templateOriginLineageId: getTemplateLineageId(source) ?? source.id ?? undefined,
  templateOriginRevisionId: source.templateRevisionId,
  templatePipelineContext: source.templatePipelineContext ?? template.templatePipelineContext,
});

export const prepareTemplateForLibrarySave = (
  template: TCGCardTemplate,
  canSubmitTemplateRevisions: boolean,
  createId: () => string = nanoid,
  previous?: TCGCardTemplate | null,
): TCGCardTemplate => {
  const source = previous ?? template;
  if (source.templateSource === 'default') {
    return canSubmitTemplateRevisions
      ? createSharedLineageDraft(template, source, createId)
      : reconstructMinimalTemplateObject(createPersonalTemplateFork(source, { ...template, id: null }, createId));
  }
  const isSharedDraft = source.templateRegistryStatus === 'draft'
    && source.templateOriginLineageId
    && source.templateOriginLineageId === source.templateLineageId;
  if (isSharedDraft) {
    return reconstructMinimalTemplateObject({
      ...template,
      id: source.id,
      templateSource: 'user',
      templateLibrarySource: 'personal',
      templateRegistryStatus: 'draft',
      templateLineageId: source.templateLineageId,
      templateRevision: source.templateRevision,
      templateRevisionId: `template-draft-${createId()}`,
      templateParentRevisionId: source.templateRevisionId,
      templatePipelineContext: source.templatePipelineContext ?? template.templatePipelineContext,
      templateOriginLineageId: source.templateOriginLineageId,
      templateOriginRevisionId: source.templateOriginRevisionId,
    });
  }
  return reconstructMinimalTemplateObject(createPersonalTemplateRevision({ ...template, templateSource: 'user', templateLibrarySource: 'personal' }, previous));
};

export function useTemplateLibraryActions({
  addOrUpdateAppearanceStyle,
  addOrUpdateTemplate,
  commitTemplateChange,
  clearPersonalTemplateOverride,
  appearanceStyles,
  cloneTemplate,
  deleteAppearanceStyle,
  deleteTemplate,
  projectCapabilities,
  setGeneratorSelectedTemplateId,
  storedCards,
  templates,
  toast,
  contextSetId = null,
  designScope = null,
}: UseTemplateLibraryActionsInput) {
  const [templatePendingDeleteId, setTemplatePendingDeleteId] = useState<string | null>(null);
  const [pendingTemplateSaveImpact, setPendingTemplateSaveImpact] = useState<PendingTemplateSaveImpact | null>(null);
  const pendingSaveRef = useRef<PendingTemplateSaveInternal | null>(null);
  const pendingRevisionKeysRef = useRef(new Map<string, { fingerprint: string; key: string }>());
  const pendingNewTemplateKeysRef = useRef(new Map<string, { fingerprint: string; key: string }>());

  const handleSaveAppearanceStyle = useCallback((style: AppearanceStylePreset): string => {
    const savedId = addOrUpdateAppearanceStyle(style);
    if (projectCapabilities.canPublishSharedLibrary) {
      toast({ title: 'Style staged', description: `Saving "${style.name}" to the Forge Pipeline.` });
      void mutateShippedLibrary('/api/styles', 'POST', style, 'Unable to save the style to the Forge Pipeline.')
        .then(() => toast({ title: 'Pipeline style saved', description: `"${style.name}" is live in Appearance Studio.` }))
        .catch((error) => toast({ title: 'Pipeline style not saved', description: error instanceof Error ? error.message : 'Unable to save the style to the Forge Pipeline.', variant: 'destructive' }));
    } else toast({ title: 'Style Saved', description: `"${style.name}" is available in Appearance Studio.` });
    return savedId;
  }, [addOrUpdateAppearanceStyle, projectCapabilities.canPublishSharedLibrary, toast]);

  const handleDeleteAppearanceStyle = useCallback(async (styleId: string) => {
    const style = appearanceStyles.find((candidate) => candidate.id === styleId);
    if (projectCapabilities.canPublishSharedLibrary) {
      try { await mutateShippedLibrary('/api/styles', 'DELETE', { id: styleId }, 'Unable to archive the Forge Pipeline style.'); }
      catch (error) { toast({ title: 'Style not deleted', description: error instanceof Error ? error.message : 'Unable to archive the Forge Pipeline style.', variant: 'destructive' }); return; }
    }
    deleteAppearanceStyle(styleId);
    toast({ title: 'Style deleted', description: `"${style?.name || styleId}" has been removed.` });
  }, [appearanceStyles, deleteAppearanceStyle, projectCapabilities.canPublishSharedLibrary, toast]);

  const commitSave = useCallback(async (pending: Omit<PendingTemplateSaveInternal, 'resolve' | 'reject'>, decision: 'shared' | 'fork', variantName?: string) => {
    const { template, source, impact, scopeIds, face, setId } = pending;
    let templateToSave: TCGCardTemplate;
    let artifactIds: readonly string[] | undefined;
    if (decision === 'fork') {
      if (!source) throw new Error('The source Template is no longer available. Reload the design before saving a variant.');
      templateToSave = reconstructMinimalTemplateObject(createPersonalTemplateFork(source, {
        ...template,
        id: null,
        name: variantName?.trim() || `${template.name || source.name} Variant`,
      }));
      artifactIds = scopeIds;
    } else {
      templateToSave = prepareTemplateForLibrarySave(template, projectCapabilities.canSubmitTemplateRevisions, nanoid, source);
    }
    const savedTemplateId = commitTemplateChange({
      template: templateToSave,
      source: templateToSave.templateSource,
      sourceTemplateId: source?.id ?? template.id,
      expectedSourceRevisionId: source?.templateRevisionId ?? null,
      artifactIds,
      face,
      removedFieldKeys: impact.removedFieldKeys,
      setId,
      deferEditorSelectionUntilReceipt: true,
    });
    // Persist first; the active editor must acknowledge the saved document
    // before its selected Template id changes. Premature selection resets the
    // canonical controller and discards the unsaved draft's selection/history.
    if (templateToSave.templateUsage !== 'back-preset') setGeneratorSelectedTemplateId(savedTemplateId);
    const committed = selectAllTemplates(useProjectStore.getState()).find((candidate) => candidate.id === savedTemplateId);
    const templateForFile = committed ? reconstructMinimalTemplateObject(committed) : null;
    if (templateForFile?.templateSource === 'user') {
      try {
        const syncResult = await syncAgentTemplateSave(templateForFile);
        if (syncResult.status === 'synced') toast({ title: decision === 'fork' ? 'Template variant saved' : 'Template saved', description: `"${templateForFile.name}" is saved in this browser. Its linked ChatGPT working draft is now document revision ${syncResult.revision}.` });
        else if (syncResult.status === 'conflict') toast({ title: 'Template saved locally; ChatGPT draft is newer', description: `Your browser copy is safe. The linked ChatGPT working draft is already document revision ${syncResult.revision}; reopen the latest CardForge preview before syncing.`, variant: 'destructive' });
        else toast({ title: decision === 'fork' ? 'Template variant saved' : 'Template saved', description: setId
          ? `"${templateForFile.name}" is saved in this Set in your browser. Library sources and other Sets are unchanged.`
          : `"${templateForFile.name}" is available in your personal browser library.` });
      } catch (error) {
        toast({ title: 'Template saved locally; ChatGPT sync failed', description: error instanceof Error ? `${error.message} Your browser copy is safe.` : 'Your browser copy is safe, but CardForge could not update its linked ChatGPT working draft.', variant: 'destructive' });
      }
    }
    notifyGuideStep('template-look');
    return { id: savedTemplateId, template: templateForFile };
  }, [commitTemplateChange, projectCapabilities.canSubmitTemplateRevisions, setGeneratorSelectedTemplateId, toast]);

  const handleSaveTemplate = useCallback(async (template: TCGCardTemplate): Promise<TemplateSaveReceipt> => {
    const source = templates.find((candidate) => candidate.id === template.id) ?? null;
    const targetSetId = contextSetId ?? (source?.id ? getTemplateOwnerSetId(useProjectStore.getState(), source.id) : null);
    const scopedCards = targetSetId ? storedCards.filter((card) => card.setId === targetSetId) : storedCards;
    const impact = buildTemplateSaveImpact({ previous: source, next: template, cards: scopedCards });
    const face: CardFace = designScope?.face ?? (template.templateUsage === 'back-preset' ? 'back' : 'front');
    const depends = (card: StoredDisplayCard) => face === 'front' ? card.templateId === source?.id : card.backingTemplateId === source?.id;
    const contextualScope = designScope?.artifactIds.length
      ? designScope.artifactIds.filter((id) => storedCards.some((card) => card.uniqueId === id && depends(card)))
      : targetSetId && source?.id
        ? scopedCards.filter(depends).map((card) => card.uniqueId)
        : [];
    const affectedArtifactCount = face === 'front' ? impact.frontArtifactIds.length : impact.backArtifactIds.length;
    const canSaveShared = source?.templateSource !== 'default' || projectCapabilities.canSubmitTemplateRevisions;
    const canFork = Boolean(source && (designScope?.artifactIds.length || (!canSaveShared && (targetSetId || source.templateSource === 'default'))));
    const needsDecision = impact.requiresReview || Boolean(designScope?.artifactIds.length) || (!canSaveShared && contextualScope.length > 0);
    const pending = { template, source, impact, scopeIds: contextualScope, face, setId: targetSetId };
    if (!needsDecision) {
      const decision = canSaveShared ? 'shared' : 'fork';
      return await commitSave(pending, decision);
    }
    return await new Promise<TemplateSaveReceipt>((resolve, reject) => {
      pendingSaveRef.current = { ...pending, resolve, reject };
      setPendingTemplateSaveImpact({
        templateName: template.name || source?.name || 'Template',
        affectedArtifactCount,
        selectedArtifactCount: contextualScope.length,
        removedFieldKeys: impact.removedFieldKeys,
        addedRequiredFieldKeys: impact.addedRequiredFieldKeys,
        canSaveShared,
        canFork,
        variantName: `${template.name || source?.name || 'Template'} Variant`,
      });
    });
  }, [commitSave, contextSetId, designScope, projectCapabilities.canSubmitTemplateRevisions, storedCards, templates]);

  const finishPendingTemplateSave = useCallback(async (decision: 'shared' | 'fork') => {
    const pending = pendingSaveRef.current;
    const presentation = pendingTemplateSaveImpact;
    if (!pending || !presentation) return;
    pendingSaveRef.current = null;
    setPendingTemplateSaveImpact(null);
    try { pending.resolve(await commitSave(pending, decision, presentation.variantName)); }
    catch (error) { pending.reject(error instanceof Error ? error : new Error('Template save failed.')); }
  }, [commitSave, pendingTemplateSaveImpact]);

  const cancelPendingTemplateSave = useCallback(() => {
    const pending = pendingSaveRef.current;
    pendingSaveRef.current = null;
    setPendingTemplateSaveImpact(null);
    if (pending) {
      const error = new Error('Save cancelled. Your Template draft is unchanged.');
      error.name = 'TemplateSaveCancelledError';
      pending.reject(error);
    }
  }, []);

  const setPendingTemplateSaveVariantName = useCallback((variantName: string) => {
    setPendingTemplateSaveImpact((current) => current ? { ...current, variantName } : current);
  }, []);

  const handleSubmitTemplateRevision = useCallback(async (template: TCGCardTemplate, managedRasterSelection?: ManagedRasterSelection) => {
    if (!projectCapabilities.canSubmitTemplateRevisions) throw new Error('Template revision submission is not available for this account.');
    const current = selectAllTemplates(useProjectStore.getState()).find((candidate) => candidate.id === template.id) ?? template;
    if (!current.id) throw new Error('Save this Template before submitting a revision.');
    const payload = { ...current, templateSource: 'default' as const, templateLibrarySource: 'pipeline' as const, templateRegistryStatus: 'draft' as const };
    const request = managedRasterSelection ? { ...payload, managedRasterSelection } : payload;
    const fingerprint = JSON.stringify(request);
    const previousKey = pendingRevisionKeysRef.current.get(current.id);
    const submissionKey = previousKey?.fingerprint === fingerprint ? previousKey.key : nanoid(32);
    pendingRevisionKeysRef.current.set(current.id, { fingerprint, key: submissionKey });
    const result = await mutateShippedLibrary('/api/templates', 'POST', request, 'Unable to submit the Template revision.', { 'Idempotency-Key': submissionKey });
    const revision = result.revision && typeof result.revision === 'object' ? result.revision as { id?: string; revisionNumber?: number } : null;
    if (projectCapabilities.canPublishSharedLibrary && typeof revision?.revisionNumber === 'number') {
      addOrUpdateTemplate({
        ...payload,
        templateRegistryStatus: 'published',
        templateRevision: revision.revisionNumber,
        templateRevisionId: revision.id ?? current.templateRevisionId,
        templateParentRevisionId: current.templateRevisionId,
      }, 'default');
      clearPersonalTemplateOverride(current.id);
    }
    toast({
      title: projectCapabilities.canPublishSharedLibrary ? 'Template revision published' : 'Template revision submitted',
      description: projectCapabilities.canPublishSharedLibrary
        ? `Revision ${revision?.revisionNumber ?? Number(current.templateRevision ?? 0) + 1} is live. Your browser draft remains recoverable through revision history.`
        : `Revision ${revision?.revisionNumber ?? Number(current.templateRevision ?? 0) + 1} is in Forge Review. Your local authored work remains unchanged until you choose another revision.`,
    });
  }, [addOrUpdateTemplate, clearPersonalTemplateOverride, projectCapabilities.canPublishSharedLibrary, projectCapabilities.canSubmitTemplateRevisions, toast]);

  const handlePrepareTemplateReview = useCallback(async (template: TCGCardTemplate, isStillCurrent: () => boolean): Promise<TCGCardTemplate> => {
    if (!projectCapabilities.canPublishSharedLibrary || !template.id) throw new Error('Owner access and a published Template are required.');
    const current = selectAllTemplates(useProjectStore.getState()).find((item) => item.id === template.id);
    if (!current) throw new Error('The selected Template is unavailable. Your browser work is unchanged.');
    const baseline = JSON.stringify(current);
    const response = await fetch(`/api/owner/pipeline/template-revisions?assetId=${encodeURIComponent(template.id)}`);
    await requireOkResponse(response, 'The published review base is unavailable. Your work is unchanged.');
    const result = await response.json() as { expectedBase?: unknown; template?: TCGCardTemplate };
    const expectedBase = templateReviewBaseSchema.parse(result.expectedBase);
    if (!result.template || result.template.id !== template.id || expectedBase.assetId !== template.id) throw new Error('The published Template could not be verified.');
    const latest = selectAllTemplates(useProjectStore.getState()).find((item) => item.id === template.id);
    if (!isStillCurrent() || JSON.stringify(latest) !== baseline) throw new Error('Your editor or browser draft changed while the published source loaded. Those changes are preserved; review them before preparing again.');
    const draft = createSharedLineageDraft(result.template, result.template, nanoid);
    // Review work must not shadow existing drafts or cards using the published ID.
    // The exact provider identity remains solely in the saved review context.
    draft.id = `template-review-${nanoid()}`;
    draft.templatePipelineContext = { schemaVersion: 1, expectedBase };
    addOrUpdateTemplate(draft, 'user');
    toast({ title: 'Review draft prepared', description: 'The exact published source is saved as a separate browser working copy. Existing drafts, cards, and the live revision are unchanged.' });
    return draft;
  }, [addOrUpdateTemplate, projectCapabilities.canPublishSharedLibrary, toast]);

  const handleSubmitTemplateReview = useCallback(async (template: TCGCardTemplate): Promise<void> => {
    if (!projectCapabilities.canPublishSharedLibrary) throw new Error('Owner access is required.');
    const current = selectAllTemplates(useProjectStore.getState()).find((item) => item.id === template.id) ?? template;
    const baseline = JSON.stringify(current);
    const context = current.templatePipelineContext;
    if (!current.id || !context) throw new Error('Prepare an exact published review base before editing. Existing browser work is preserved.');
    const requestFingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(templateReviewRequestText(current)))))
      .map((value) => value.toString(16).padStart(2, '0')).join('');
    if (context.attempt) {
      const response = await fetch(`/api/owner/pipeline/template-revisions?assetId=${encodeURIComponent(context.expectedBase.assetId)}&submissionKey=${encodeURIComponent(context.attempt.key)}`);
      await requireOkResponse(response, 'The previous attempt is still uncertain. Read its exact saved receipt before changing the submission; retain its snapshot and key.');
      const previous = await response.json() as { receipt?: unknown };
      if (!Object.hasOwn(previous, 'receipt')) throw new Error('The previous attempt receipt could not be verified. Your saved attempt is preserved.');
      if (previous.receipt !== null) {
        const receipt = templateReviewReceiptSchema.parse(previous.receipt);
        if (receipt.assetId !== context.expectedBase.assetId || context.attempt.requestFingerprint !== requestFingerprint || receipt.requestFingerprint !== requestFingerprint) throw new Error(`Revision ${receipt.revisionNumber} already has status ${receipt.status}. Your newer browser edits remain saved; resolve that exact review before another submission.`);
        toast({ title: 'Template review receipt', description: `Revision ${receipt.revisionNumber} · ${receipt.status} · editorial ${receipt.editorialReviewStatus}. Recovered the exact saved attempt; no new revision was created. The live Template and your browser draft are unchanged.` });
        return;
      }
    }
    const submissionKey = context.attempt?.requestFingerprint === requestFingerprint ? context.attempt.key : nanoid(32);
    const latest = selectAllTemplates(useProjectStore.getState()).find((item) => item.id === current.id);
    if (JSON.stringify(latest) !== baseline) throw new Error('Your saved Template changed while this attempt was prepared. The newer work is preserved; submit that snapshot when ready.');
    addOrUpdateTemplate({ ...current, templatePipelineContext: { ...context, attempt: { key: submissionKey, requestFingerprint } } }, 'user');
    let result: Record<string, unknown>;
    let receipt;
    try {
      result = await mutateShippedLibrary('/api/owner/pipeline/template-revisions', 'POST', {
        template: templateReviewPayload(current), expectedBase: context.expectedBase, submissionKey,
      }, 'The review outcome is unconfirmed.');
      receipt = templateReviewReceiptSchema.parse(result);
      if (receipt.assetId !== context.expectedBase.assetId || receipt.requestFingerprint !== requestFingerprint) throw new Error('The exact saved receipt could not be verified.');
    } catch (error) {
      if (error instanceof ApiClientError && error.status < 500) throw error;
      throw new Error('The review outcome is unconfirmed. Read the exact saved receipt before any further write; retain the snapshot and key. Do not replay automatically.');
    }
    toast({ title: 'Template review receipt', description: `Revision ${receipt.revisionNumber} · ${receipt.status} · editorial ${receipt.editorialReviewStatus}. The live Template and your browser draft are unchanged.${result.activityRecorded === true ? '' : ' Audit activity is incomplete; read the retained receipt rather than repeating creation.'}` });
  }, [addOrUpdateTemplate, projectCapabilities.canPublishSharedLibrary, toast]);

  const handleContinueNewTemplateInPipeline = useCallback(async (template: TCGCardTemplate, managedRasterSelection?: ManagedRasterSelection): Promise<string> => {
    if (!projectCapabilities.canSubmitTemplateRevisions || template.templateSource === 'default') throw new Error('Only a contributor or owner can continue a new personal Template in the Pipeline.');
    if (managedRasterSelection) {
      const attempt = await retainTemplatePipelineAttempt(template, managedRasterSelection);
      const destination = await resolveTemplatePipelineAttempt(attempt, true);
      if (!destination) throw new Error('The outcome remains uncertain. Check the saved attempt.');
      return destination;
    }
    const request = template;
    const fingerprint = JSON.stringify(request);
    const pending = pendingNewTemplateKeysRef.current.get(template.id!);
    const submissionKey = pending?.fingerprint === fingerprint ? pending.key : nanoid(32);
    pendingNewTemplateKeysRef.current.set(template.id!, { fingerprint, key: submissionKey });
    const result = await mutateShippedLibrary('/api/templates/submissions', 'POST', request, 'Unable to create the Template Pipeline draft.', { 'Idempotency-Key': submissionKey });
    const openInPipelineUrl = typeof result.openInPipelineUrl === 'string' ? result.openInPipelineUrl : null;
    if (!openInPipelineUrl?.startsWith('/account?section=library&scope=pipeline')) throw new Error('The Pipeline draft was created, but its secure handoff link was unavailable.');
    return openInPipelineUrl;
  }, [projectCapabilities.canSubmitTemplateRevisions]);

  const handleDeleteTemplate = useCallback((templateId: string) => setTemplatePendingDeleteId(templateId), []);

  const handleConfirmDeleteTemplate = useCallback(async () => {
    if (!templatePendingDeleteId) return;
    const templateId = templatePendingDeleteId;
    const templateToDelete = templates.find((candidate) => candidate.id === templateId);
    const frontCount = storedCards.filter((card) => card.templateId === templateId).length;
    const backCount = storedCards.filter((card) => card.backingTemplateId === templateId && card.templateId !== templateId).length;
    if (projectCapabilities.canPublishSharedLibrary && templateToDelete?.templateSource === 'default') {
      try { await mutateShippedLibrary('/api/templates', 'DELETE', { id: templateId, source: 'default' }, 'Unable to archive the Forge Pipeline template.'); }
      catch (error) { setTemplatePendingDeleteId(null); toast({ title: 'Template not deleted', description: error instanceof Error ? error.message : 'Unable to archive the Forge Pipeline template.', variant: 'destructive' }); return; }
    }
    void forgetAgentTemplateLink(templateId);
    deleteTemplate(templateId, templateToDelete?.templateSource);
    setTemplatePendingDeleteId(null);
    toast({ title: 'Template deleted', description: `${frontCount} front-dependent Artifact${frontCount === 1 ? '' : 's'} removed${backCount ? `; ${backCount} back-dependent Artifact${backCount === 1 ? '' : 's'} became front-only` : ''}.` });
  }, [deleteTemplate, projectCapabilities.canPublishSharedLibrary, storedCards, templatePendingDeleteId, templates, toast]);

  const handleCloneTemplate = useCallback((templateId: string): string | null => {
    const source = templates.find((template) => template.id === templateId);
    const newId = cloneTemplate(templateId);
    if (newId) toast({ title: 'Template cloned', description: `"Copy of ${source?.name || templateId}" created as an independent personal design.` });
    return newId;
  }, [cloneTemplate, toast, templates]);

  return {
    cancelPendingTemplateSave,
    confirmTemplateSaveFork: () => finishPendingTemplateSave('fork'),
    confirmTemplateSaveShared: () => finishPendingTemplateSave('shared'),
    handleCloneTemplate,
    handleConfirmDeleteTemplate,
    handleDeleteAppearanceStyle,
    handleDeleteTemplate,
    handleSaveAppearanceStyle,
    handleSaveTemplate,
    handleSubmitTemplateRevision,
    handlePrepareTemplateReview,
    handleSubmitTemplateReview,
    handleContinueNewTemplateInPipeline,
    pendingTemplateSaveImpact,
    setPendingTemplateSaveVariantName,
    setTemplatePendingDeleteId,
    templatePendingDeleteId,
  };
}
