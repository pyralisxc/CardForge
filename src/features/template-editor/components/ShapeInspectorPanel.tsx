"use client";
import { PipelineSourceHeart } from '@/features/pipeline/client/engagement';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { isElementPresetApplicable, type BlankShapePrimitive, type ElementPresetRecipe } from '@/features/template-editor/lib/elementPresetRecipes';
import type { FreeformCardElement } from '@/domain/templates';
import { PipelineRecipeMeta, getPipelineRecipeTitle } from '@/features/template-editor/components/PipelineRecipeMeta';

interface ShapeInspectorPanelProps {
  element: FreeformCardElement;
  primitiveOptions: Array<{ value: string; label: string }>;
  blankPrimitives: BlankShapePrimitive[];
  rolePresets: ElementPresetRecipe[];
  onUpdateElement: (updates: Partial<FreeformCardElement>, trackHistory?: boolean) => void;
  onApplyPreset: (preset: ElementPresetRecipe) => void;
}

export function ShapeInspectorPanel({
  element,
  primitiveOptions,
  blankPrimitives,
  rolePresets,
  onUpdateElement,
  onApplyPreset,
}: ShapeInspectorPanelProps) {
  const compatibleRolePresets = rolePresets.filter((preset) => isElementPresetApplicable(preset, element));

  return (
    <>
      <div className="space-y-2 rounded-[6px] border border-[var(--cf-editor-border)] bg-[#0b0f15] p-2">
        <Label className="text-[10px] uppercase tracking-[0.16em] text-[#d5ad54]">Shape Studio</Label>
        <Label htmlFor="shape-kind">Primitive</Label>
        <Select value={element.shapeKind || 'rectangle'} onValueChange={(value) => onUpdateElement({ shapeKind: value as FreeformCardElement['shapeKind'] })}>
          <SelectTrigger id="shape-kind"><SelectValue /></SelectTrigger>
          <SelectContent>
            {primitiveOptions.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Blank Primitives</Label>
        <div className="grid grid-cols-2 gap-1.5">
          {blankPrimitives.map((primitive) => (
            <Button
              key={primitive.value}
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-2 text-[10px] text-[#d8d1c4] hover:border-[#d5ad54]"
              onClick={() => onUpdateElement(primitive.updates)}
            >
              {primitive.label}
            </Button>
          ))}
        </div>
        <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Reviewed Shape Recipes</Label>
        <div className="grid grid-cols-2 gap-1.5">
          {compatibleRolePresets.map((preset) => (
            <div key={preset.id} className="relative min-w-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              title={getPipelineRecipeTitle(preset)}
              aria-label={`Apply ${preset.label} shape recipe`}
              className={`h-auto w-full min-h-8 flex-col items-start rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-2 py-1.5 text-left text-[10px] text-[#d8d1c4] hover:border-[#d5ad54] ${preset.pipelineSource ? 'pr-11' : ''}`}
              onClick={() => onApplyPreset(preset)}
            >
              <span className="w-full truncate text-[#f1dfb4]">{preset.label}</span>
              <PipelineRecipeMeta recipe={preset} />
            </Button>
            <PipelineSourceHeart {...preset.pipelineSource} name={preset.label} className="absolute right-1 top-1 z-[1]" />
          </div>
          ))}
        </div>
      </div>
    </>
  );
}
