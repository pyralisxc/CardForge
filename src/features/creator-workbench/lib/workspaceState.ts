import { isCardBackTemplate, splitCardBackTemplates, type TCGCardTemplate } from '@/domain/templates';

interface SplitTemplatesForWorkspaceInput {
  allTemplates: TCGCardTemplate[];
  defaultTemplates: TCGCardTemplate[];
}

export const splitTemplatesForWorkspace = ({
  allTemplates,
  defaultTemplates,
}: SplitTemplatesForWorkspaceInput) => ({
  standardDefaultTemplates: defaultTemplates.filter((template) => !isCardBackTemplate(template)),
  backFacePresetTemplates: splitCardBackTemplates(allTemplates).backs,
  freeformTemplatesForGenerator: splitCardBackTemplates(allTemplates).fronts,
});
