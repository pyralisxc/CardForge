"use client";
import { PipelineSourceHeart } from '@/features/pipeline/client/engagement';

import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import { Upload, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ColorField } from '@/features/template-editor/components/ColorField';
import type { CardAssetOption } from '@/features/pipeline/client/assets';
import type { PersonalLibraryItem, PersonalLibraryRole } from '@/features/personal-library/client';
import type { ElementPresetRecipe } from '@/features/template-editor/lib/elementPresetRecipes';
import type { FreeformCardElement } from '@/domain/templates';
import { PipelineRecipeMeta, getPipelineRecipeTitle } from '@/features/template-editor/components/PipelineRecipeMeta';
import { TemplateAssetLibraryPicker } from '@/features/template-editor/components/TemplateAssetLibraryPicker';
import { isSvgAssetSource } from '@/domain/templates/vectorAssets';

interface IconInspectorPanelProps {
  element: FreeformCardElement;
  templateId: string | null;
  iconOptions: string[];
  iconAssets: CardAssetOption[];
  canUploadCustomAssets: boolean;
  symbolStylePresets: ElementPresetRecipe[];
  controlClassName: string;
  buttonClassName: string;
  onApplyPreset: (preset: ElementPresetRecipe) => void;
  onUpdateElement: (updates: Partial<FreeformCardElement>, trackHistory?: boolean) => void;
  onApplyIconSelection: (changes: Pick<FreeformCardElement, 'iconName' | 'iconImageSource' | 'iconRenderMode'>, signal: AbortSignal, expectedTemplateId: string | null) => Promise<void>;
  onHandleFileUpload: (event: ChangeEvent<HTMLInputElement>, apply: (dataUri: string) => void) => void;
  onHandleAssetUpload: (event: ChangeEvent<HTMLInputElement>, kind: 'icon') => void;
  personalItems: readonly PersonalLibraryItem[];
  onAddFromProvider: (role: PersonalLibraryRole) => Promise<void>;
  onMaterializePersonal: (item: PersonalLibraryItem) => Promise<CardAssetOption>;
}

export function IconInspectorPanel({
  element,
  templateId,
  iconOptions,
  iconAssets,
  canUploadCustomAssets,
  symbolStylePresets,
  controlClassName,
  buttonClassName,
  onApplyPreset,
  onUpdateElement,
  onApplyIconSelection,
  onHandleFileUpload,
  onHandleAssetUpload,
  personalItems,
  onAddFromProvider,
  onMaterializePersonal,
}: IconInspectorPanelProps) {
  const iconUploadInputRef = useRef<HTMLInputElement | null>(null);
  const iconAssetUploadInputRef = useRef<HTMLInputElement | null>(null);
  const hasUploadedIconSource = Boolean(element.iconImageSource);
  const refilledIcon = (iconImageSource: string): Partial<FreeformCardElement> => ({
    iconImageSource,
    // Only deliberate new artwork leaves the completed-deletion blank state.
    ...(iconImageSource ? { iconName: undefined } : {}),
    iconRenderMode: isSvgAssetSource(iconImageSource) ? 'original' : undefined,
  });
  const hasVectorIconSource = isSvgAssetSource(element.iconImageSource);

  return (
    <div className="space-y-2">
      <p className="text-xs text-[#8f95a3]">Current icon: {element.iconImageSource ? 'Custom source' : element.iconName || 'Sparkles'}</p>
      <div className="grid grid-cols-[1fr_auto_auto] gap-2">
        <Input
          className={controlClassName}
          placeholder="Uploaded icon URL or {{symbolUrl}}"
          value={element.iconImageSource || ''}
          onChange={(event) => onUpdateElement(refilledIcon(event.target.value), false)}
        />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="outline" size="icon" className={buttonClassName} onClick={() => iconUploadInputRef.current?.click()}>
              <Upload className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Upload custom icon</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="outline" size="icon" className={buttonClassName} onClick={() => onUpdateElement({ iconImageSource: undefined, iconName: undefined, iconRenderMode: undefined })}>
              <X className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Clear custom icon</TooltipContent>
        </Tooltip>
        <input ref={iconUploadInputRef} type="file" accept="image/*" hidden onChange={(event) => onHandleFileUpload(event, (dataUri) => onUpdateElement(refilledIcon(dataUri)))} />
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Icon Source Assets</Label>
          <TemplateAssetLibraryPicker
            assets={iconAssets}
            applicationTemplateId={templateId}
            kind="icon"
            label="an icon"
            personalItems={personalItems}
            personalRoles={['icon']}
            providerRole="icon"
            target={{ kind: 'template-element', ids: [element.id] }}
            onAddFromProvider={onAddFromProvider}
            onApply={(asset, signal, expectedTemplateId) => onApplyIconSelection(refilledIcon(asset.url), signal, expectedTemplateId ?? null)}
            builtInOptions={iconOptions.map((icon) => ({ name: icon, value: icon }))}
            onApplyBuiltIn={(iconName, signal, expectedTemplateId) => onApplyIconSelection({ iconName, iconImageSource: undefined, iconRenderMode: undefined }, signal, expectedTemplateId ?? null)}
            onMaterializePersonal={onMaterializePersonal}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-7 rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-2 text-[10px] text-[#d8d1c4]" onClick={() => iconAssetUploadInputRef.current?.click()}>
                <Upload className="mr-1 h-3.5 w-3.5" /> {canUploadCustomAssets ? 'Add local icon' : 'Sign in'}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{canUploadCustomAssets ? 'Add a browser-local icon asset' : 'Sign in to add custom art'}</TooltipContent>
          </Tooltip>
          <input ref={iconAssetUploadInputRef} type="file" accept="image/*" hidden onChange={(event) => onHandleAssetUpload(event, 'icon')} />
        </div>
        {!hasUploadedIconSource && (
          <>
            <Label className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Reviewed Icon Styles</Label>
            <div className="grid grid-cols-3 gap-1">
              {symbolStylePresets.map((preset) => (
                <div key={preset.id} className="relative min-w-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  title={getPipelineRecipeTitle(preset)}
                  aria-label={`Apply ${preset.label} icon recipe`}
                  className={`h-auto w-full min-h-10 flex-col items-start rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-1.5 py-1 text-left text-[10px] text-[#d8d1c4] hover:border-[#d5ad54] ${preset.pipelineSource ? 'pt-7' : ''}`}
                  onClick={() => onApplyPreset(preset)}
                >
                  <span className="flex w-full items-center gap-1.5">
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full border"
                      style={{ background: preset.preview?.background || preset.updates?.backgroundColor || 'var(--cf-editor-control)', borderColor: preset.preview?.borderColor || preset.updates?.borderColor || '#2d3340' }}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 truncate text-[#f1dfb4]">{preset.label}</span>
                  </span>
                  <PipelineRecipeMeta recipe={preset} />
                </Button>
            <PipelineSourceHeart {...preset.pipelineSource} name={preset.label} className="absolute right-1 top-1 z-[1]" />
          </div>
              ))}
            </div>
          </>
        )}
      </div>
      {hasVectorIconSource ? (
        <div className="grid grid-cols-2 gap-2 rounded-[5px] border border-[var(--cf-editor-border)] bg-[var(--cf-editor-control)] p-2">
          <div>
            <Label htmlFor="element-icon-vector-mode" className="text-xs">Vector color</Label>
            <Select value={element.iconRenderMode || 'original'} onValueChange={(value) => onUpdateElement({ iconRenderMode: value as 'original' | 'tint' })}>
              <SelectTrigger id="element-icon-vector-mode"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="original">Original</SelectItem><SelectItem value="tint">Single-color tint</SelectItem></SelectContent>
            </Select>
          </div>
          {element.iconRenderMode === 'tint' ? (
            <div><Label htmlFor="element-icon-vector-tint" className="text-xs">Tint</Label><ColorField key={element.id} id="element-icon-vector-tint" value={element.fillColor || '#ffffff'} onChange={(value, trackHistory) => onUpdateElement({ fillColor: value }, trackHistory)} /></div>
          ) : null}
        </div>
      ) : null}
      {!hasUploadedIconSource && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label htmlFor="element-icon-stroke" className="text-xs">Glyph Stroke</Label>
            <ColorField key={element.id} id="element-icon-stroke" value={element.strokeColor || element.textColor || '#fbbf24'} onChange={(value, trackHistory) => onUpdateElement({ strokeColor: value, textColor: value }, trackHistory)} />
          </div>
          <div>
            <Label htmlFor="element-icon-fill" className="text-xs">Glyph Fill</Label>
            <ColorField key={element.id} id="element-icon-fill" value={element.fillColor || '#ffffff'} onChange={(value, trackHistory) => onUpdateElement({ fillColor: value }, trackHistory)} />
          </div>
          <div>
            <Label htmlFor="element-icon-stroke-width" className="text-xs">Line Weight</Label>
            <Input id="element-icon-stroke-width" type="number" min="0" value={element.strokeWidth || 0} onChange={(event) => onUpdateElement({ strokeWidth: Number(event.target.value) }, false)} />
          </div>
        </div>
      )}
    </div>
  );
}
