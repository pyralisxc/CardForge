import { getMcpStudioReadAccess } from './mcpStudioAccess';
import { registerSavedSourceTools } from './mcpSavedSourceTools';
import { registerPersonalLibraryTools } from '@/features/personal-library/server';
import { registerAccountWorkflowTools } from './mcpAccountWorkflowTools';
import { registerAgentCardTools } from './mcpAgentCardTools';
import { registerAgentTemplateTools as registerTemplateTools } from './mcpAgentTemplateToolsCore';
import { registerFindInLibraryTool } from './mcpFindInLibraryTool';
import { registerWorkTools } from './mcpWorkTools';
import { registerProjectSourceTools } from './mcpProjectSourceTools';
import { registerWorkingDocumentTools } from './mcpWorkingDocumentTools';

export const registerAgentTemplateTools = (
  options: Parameters<typeof registerTemplateTools>[0],
) => {
  registerAccountWorkflowTools(options);
  registerTemplateTools(options);
  registerAgentCardTools(options);
  registerWorkingDocumentTools(options);
  registerProjectSourceTools(options);
  registerSavedSourceTools(options);
  registerWorkTools(options);
  registerFindInLibraryTool({ ...options, getReadAccess: getMcpStudioReadAccess });
  registerPersonalLibraryTools({ ...options, getAccess: getMcpStudioReadAccess });
};
