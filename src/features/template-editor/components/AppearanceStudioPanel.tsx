"use client";

import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Search, Save, Upload } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/shared/classNames';
import { AppearanceSurface, appearanceToStyle } from '@/features/card-rendering/client';
import type { CardAssetOption } from '@/features/pipeline/client/assets';
import type { PersonalLibraryItem, PersonalLibraryRole } from '@/features/personal-library/client';
import type { AppearanceGradientType, AppearanceStylePreset, AppearanceTextureKind, FreeformAppearance, FreeformCardElement } from '@/domain/templates';
import { ColorField } from '@/features/template-editor/components/ColorField';
import { PipelineSourceHeart } from '@/features/pipeline/client/engagement';
import { TemplateAssetLibraryPicker } from '@/features/template-editor/components/TemplateAssetLibraryPicker';

type LocalFillPreset = {
  label: string;
  updates: Partial<FreeformCardElement>;
};

interface AppearanceStudioPanelProps {
  element: FreeformCardElement;
  selectedAppearance?: FreeformAppearance;
  compatibleAppearanceStyles: AppearanceStylePreset[];
  compatibleTextureAssets: CardAssetOption[];
  elementStylePresets: LocalFillPreset[];
  canUseImageSource: boolean;
  canUseDividerControls: boolean;
  canUseBackgroundTexture: boolean;
  controlClassName: string;
  buttonClassName: string;
  canUploadCustomAssets: boolean;
  onHandleAssetUpload: (event: ChangeEvent<HTMLInputElement>, kind: 'texture' | 'divider') => void;
  onSaveStyle?: () => void;
  onApplyAppearancePreset: (style: AppearanceStylePreset) => void;
  onUpdateAppearance: (updater: (appearance: FreeformAppearance) => FreeformAppearance, trackHistory?: boolean, historyGroup?: string) => void;
  onFinishHistoryGroup?: () => void;
  personalItems: readonly PersonalLibraryItem[];
  onAddFromProvider: (role: PersonalLibraryRole) => Promise<void>;
  onMaterializePersonal: (item: PersonalLibraryItem) => Promise<CardAssetOption>;
}

export function AppearanceStudioPanel({
  element,
  selectedAppearance,
  compatibleAppearanceStyles,
  compatibleTextureAssets,
  elementStylePresets,
  canUseImageSource,
  canUseDividerControls,
  canUseBackgroundTexture,
  controlClassName,
  buttonClassName,
  canUploadCustomAssets,
  onHandleAssetUpload,
  onSaveStyle,
  onApplyAppearancePreset,
  onUpdateAppearance,
  onFinishHistoryGroup,
  personalItems,
  onAddFromProvider,
  onMaterializePersonal,
}: AppearanceStudioPanelProps) {
  const textureAssetUploadInputRef = useRef<HTMLInputElement | null>(null);
  const appearanceGestureRef = useRef<string | null>(null);
  const finishAppearanceGesture = () => { appearanceGestureRef.current = null; };
  const [styleSearch, setStyleSearch] = useState('');
  const [showAllStyles, setShowAllStyles] = useState(false);
  const normalizedStyleSearch = styleSearch.trim().toLowerCase();
  const filteredLocalFills = useMemo(() => (
    elementStylePresets.filter((preset) => preset.label.toLowerCase().includes(normalizedStyleSearch))
  ), [elementStylePresets, normalizedStyleSearch]);
  const filteredReviewedStyles = useMemo(() => (
    compatibleAppearanceStyles.filter((style) => (
      style.name.toLowerCase().includes(normalizedStyleSearch)
      || style.kind.toLowerCase().includes(normalizedStyleSearch)
      || style.targets.some((target) => target.toLowerCase().includes(normalizedStyleSearch))
    ))
  ), [compatibleAppearanceStyles, normalizedStyleSearch]);
  const visibleLocalFills = showAllStyles || normalizedStyleSearch
    ? filteredLocalFills
    : filteredLocalFills.slice(0, 4);
  const visibleReviewedStyles = showAllStyles || normalizedStyleSearch
    ? filteredReviewedStyles
    : filteredReviewedStyles.slice(0, 6);
  const hiddenStyleCount = filteredLocalFills.length + filteredReviewedStyles.length - visibleLocalFills.length - visibleReviewedStyles.length;

  const textureStrength = selectedAppearance?.material?.texture?.intensity ?? (selectedAppearance?.material?.texture?.assetSource || selectedAppearance?.material?.texture?.imageSource ? 100 : 0);
  const updateAppearanceGesture = (property: string, updater: (appearance: FreeformAppearance) => FreeformAppearance) => {
    // Record the first actual delta, independent of a drag's duration. Each new
    // pointer/keyboard input boundary starts its own native history checkpoint.
    const key = `${element.id}:${property}`;
    const trackHistory = appearanceGestureRef.current !== key;
    appearanceGestureRef.current = key;
    onUpdateAppearance(updater, trackHistory);
  };
  const updateTextureStrength = (value: number) => updateAppearanceGesture('texture', (appearance) => ({
    ...appearance, material: { ...appearance.material, texture: { ...(appearance.material?.texture || { kind: 'grain' }), intensity: value } },
  }));

  const applyTexture = (asset: CardAssetOption) => onUpdateAppearance((appearance) => ({
    ...appearance,
    assetSource: undefined,
    assetKind: 'texture',
    textureScale: asset.defaultScale ?? 12,
    textureOpacity: asset.defaultOpacity ?? 100,
    blendMode: asset.defaultBlendMode ?? 'normal',
    tileMode: asset.tileMode ?? 'repeat',
    material: {
      ...appearance.material,
      texture: {
        ...(appearance.material?.texture || {}),
        kind: 'uploaded',
        imageSource: asset.url,
        assetSource: asset.url,
        assetKind: 'texture',
        textureScale: asset.defaultScale ?? 12,
        textureOpacity: asset.defaultOpacity ?? 100,
        blendMode: asset.defaultBlendMode ?? 'normal',
        tileMode: asset.tileMode ?? 'repeat',
      },
    },
  }));

  const applyLocalFillPreset = (preset: LocalFillPreset) => {
    onUpdateAppearance((appearance) => {
      const surfaceColor = preset.updates.backgroundColor || preset.updates.fillColor || appearance.material?.baseColor;
      const fillColor = preset.updates.fillColor || preset.updates.backgroundColor || appearance.material?.fillColor;
      const backgroundImage = preset.updates.backgroundImageUrl || appearance.rawCss?.backgroundImage;

      return {
        ...appearance,
        material: {
          ...appearance.material,
          baseColor: surfaceColor,
          fillColor: element.type === 'shape' ? fillColor : appearance.material?.fillColor,
        },
        rawCss: backgroundImage
          ? { ...appearance.rawCss, backgroundImage }
          : appearance.rawCss,
        effects: preset.updates.opacity !== undefined
          ? { ...appearance.effects, overlayOpacity: Math.round((preset.updates.opacity ?? 1) * 100) }
          : appearance.effects,
      };
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <Label className="text-[11px] uppercase tracking-[0.14em] text-[#d5ad54]">Fill presets</Label>
          <p className="mt-1 text-[11px] leading-4 text-[#8f95a3]">Choose the element fill; borders stay in Border & Edge.</p>
        </div>
        {onSaveStyle ? <Button type="button" variant="outline" size="sm" className={cn(buttonClassName, 'h-7 px-2 text-[10px]')} onClick={onSaveStyle}>
          <Save className="mr-1 h-3.5 w-3.5" /> Save Style
        </Button> : null}
      </div>
      {(elementStylePresets.length > 0 || compatibleAppearanceStyles.length > 0) && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#757d8c]" />
          <Input
            className={cn(controlClassName, 'pl-7')}
            placeholder="Search fill styles..."
            value={styleSearch}
            onChange={(event) => setStyleSearch(event.target.value)}
          />
        </div>
      )}
      {!canUseImageSource && !canUseDividerControls && (element.type === 'text' || element.type === 'shape') && (
        <div>
          <Label className="mb-1 block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Local Fills</Label>
          <div className="grid grid-cols-2 gap-1">
            {visibleLocalFills.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 justify-start gap-1.5 rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-2 text-[10px] text-[#d8d1c4] hover:border-[#d5ad54]"
                onClick={() => applyLocalFillPreset(preset)}
              >
                <span
                  className="h-3 w-3 shrink-0 rounded-[2px]"
                  style={{ background: preset.updates.backgroundImageUrl || preset.updates.backgroundColor || preset.updates.fillColor || '#222' }}
                />
                {preset.label}
              </Button>
            ))}
          </div>
        </div>
      )}
      {filteredReviewedStyles.length > 0 && (
        <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Reviewed Materials & Text Frames</Label>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        {visibleReviewedStyles.map((style) => (
          <div key={style.id} className="relative min-w-0"><Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={`h-8 w-full justify-start gap-2 rounded-[4px] border-[#2d3340] bg-[var(--cf-editor-control)] px-2 text-[10px] text-[#d8d1c4] hover:border-[#d5ad54]/80 ${style.librarySource !== 'local' && style.registryStatus === 'published' ? 'pr-11' : ''}`}
                onClick={() => onApplyAppearancePreset(style)}
              >
                <AppearanceSurface as="span" className="h-3.5 w-3.5 shrink-0 rounded-[2px] border border-[#2d3340]" style={{ borderWidth: 1, borderStyle: 'solid', borderColor: '#2d3340', borderRadius: 2, ...appearanceToStyle(style.appearance) }} />
                <span className="truncate">{style.name}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>Apply {style.name}</TooltipContent>
          </Tooltip><PipelineSourceHeart registryAssetId={style.librarySource !== 'local' && style.registryStatus === 'published' ? style.id : undefined} style={style} name={style.name} className="absolute right-1 top-1 z-[1]" /></div>
        ))}
      </div>
      {hiddenStyleCount > 0 ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn(buttonClassName, 'h-8 w-full text-xs')}
          onClick={() => setShowAllStyles((showAll) => !showAll)}
        >
          {showAllStyles ? 'Show fewer styles' : `Show ${hiddenStyleCount} more styles`}
        </Button>
      ) : null}
      {normalizedStyleSearch && filteredLocalFills.length + filteredReviewedStyles.length === 0 ? (
        <div className="rounded-[5px] border border-dashed border-[#2d3340] bg-[#090d13] p-2 text-[11px] text-[#8f95a3]">
          No fill styles match that search.
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label className="text-[10px] uppercase tracking-wide text-[#8f95a3]">Fill</Label>
          <ColorField key={`fill:${element.id}`} value={selectedAppearance?.material?.baseColor || 'var(--cf-editor-control)'} onChange={(value, trackHistory) => onUpdateAppearance((appearance) => ({ ...appearance, material: { ...appearance.material, baseColor: value } }), trackHistory)} />
        </div>
        {!canUseDividerControls && element.type !== 'image' && (
          <div>
            <Label className="text-[10px] uppercase tracking-wide text-[#8f95a3]">{element.type === 'icon' ? 'Glyph' : 'Text'}</Label>
            <ColorField key={`text:${element.id}`} value={selectedAppearance?.material?.textColor || element.textColor || 'var(--cf-accent-text)'} onChange={(value, trackHistory) => onUpdateAppearance((appearance) => ({ ...appearance, material: { ...appearance.material, textColor: value, strokeColor: element.type === 'icon' ? value : appearance.material?.strokeColor } }), trackHistory)} />
          </div>
        )}
        {canUseDividerControls && (
          <div>
            <Label className="text-[10px] uppercase tracking-wide text-[#8f95a3]">Tint</Label>
            <ColorField key={`tint:${element.id}`} value={selectedAppearance?.border?.color || element.borderColor || '#d5ad54'} onChange={(value, trackHistory) => onUpdateAppearance((appearance) => ({ ...appearance, border: { ...appearance.border, kind: appearance.border?.kind || 'solid', color: value } }), trackHistory)} />
          </div>
        )}
      </div>
      {!canUseDividerControls && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-[10px] uppercase tracking-wide text-[#8f95a3]">Gradient</Label>
            <Select value={selectedAppearance?.material?.gradient?.type || 'none'} onValueChange={(value) => onUpdateAppearance((appearance) => ({
              ...appearance,
              material: {
                ...appearance.material,
                gradient: value === 'none'
                  ? { type: 'none', stops: [] }
                  : appearance.material?.gradient?.type && appearance.material.gradient.type !== 'none'
                    ? { ...appearance.material.gradient, type: value as AppearanceGradientType }
                    : { type: value as AppearanceGradientType, angle: 135, stops: [{ id: 'a', color: '#7a52cc', position: 0, opacity: 0.85 }, { id: 'b', color: '#d5ad54', position: 100, opacity: 0.35 }] },
              },
            }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="linear">Linear</SelectItem>
                <SelectItem value="radial">Radial</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="appearance-gradient-angle" className="text-[10px] uppercase tracking-wide text-[#8f95a3]">Angle</Label>
            <Input id="appearance-gradient-angle" className={controlClassName} type="number" value={selectedAppearance?.material?.gradient?.angle ?? 135} onChange={(event) => onUpdateAppearance((appearance) => ({ ...appearance, material: { ...appearance.material, gradient: { ...(appearance.material?.gradient || { type: 'linear', stops: [] }), angle: Number(event.target.value) } } }), true, `gradient-angle:${element.id}`)} onBlur={onFinishHistoryGroup} />
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        {canUseBackgroundTexture && (
          <div>
            <Label className="text-[10px] uppercase tracking-wide text-[#8f95a3]">Fill Texture</Label>
            <Select value={selectedAppearance?.material?.texture?.kind || 'none'} onValueChange={(value) => onUpdateAppearance((appearance) => ({ ...appearance, material: { ...appearance.material, texture: { ...(appearance.material?.texture || {}), kind: value as AppearanceTextureKind, intensity: appearance.material?.texture?.intensity ?? 40, scale: appearance.material?.texture?.scale ?? 12 } } }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="parchment">Parchment Grain</SelectItem>
                <SelectItem value="foil">Foil Hatch</SelectItem>
                <SelectItem value="etched">Etched Lines</SelectItem>
                <SelectItem value="grain">Noise / Grain</SelectItem>
                <SelectItem value="hatch">Hatch</SelectItem>
                <SelectItem value="uploaded">Uploaded</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {canUseBackgroundTexture && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="block text-[10px] uppercase tracking-[0.14em] text-[#8f95a3]">Fill Texture Library</Label>
            <TemplateAssetLibraryPicker
              assets={compatibleTextureAssets}
              kind="texture"
              label="a texture"
              personalItems={personalItems}
              personalRoles={['texture']}
              providerRole="texture"
              target={{ kind: 'template-element', ids: [element.id] }}
              onAddFromProvider={onAddFromProvider}
              onApply={applyTexture}
              onMaterializePersonal={onMaterializePersonal}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn(buttonClassName, 'h-7 px-2 text-[10px]')}
              title={canUploadCustomAssets ? 'Upload custom texture' : 'Sign in to add custom art'}
              onClick={() => textureAssetUploadInputRef.current?.click()}
            >
              <Upload className="mr-1 h-3.5 w-3.5" /> {canUploadCustomAssets ? 'Add local' : 'Sign in'}
            </Button>
            <input ref={textureAssetUploadInputRef} type="file" accept="image/*" hidden onChange={(event) => onHandleAssetUpload(event, 'texture')} />
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        {canUseBackgroundTexture && (
          <div>
            <div className="mb-1 flex items-center justify-between text-[10px] text-[#8f95a3]"><span>Fill texture</span><span>{textureStrength}%</span></div>
            <Slider aria-label="Fill texture strength" value={[textureStrength]} min={0} max={100} step={1}
              onValueChange={(value) => updateTextureStrength(value[0])}
              onPointerDownCapture={finishAppearanceGesture}
              onKeyDownCapture={finishAppearanceGesture}
              onKeyUpCapture={finishAppearanceGesture}
              onValueCommit={finishAppearanceGesture}
              onPointerCancelCapture={finishAppearanceGesture}
              onBlur={finishAppearanceGesture}
            />
          </div>
        )}
        <div>
          <div className="mb-1 flex items-center justify-between text-[10px] text-[#8f95a3]"><span>Glow</span><span>{selectedAppearance?.effects?.glow ?? 0}</span></div>
          <Slider aria-label="Glow strength" value={[selectedAppearance?.effects?.glow ?? 0]} min={0} max={60} step={1}
            onValueChange={(value) => updateAppearanceGesture('glow', (appearance) => ({ ...appearance, effects: { ...appearance.effects, glow: value[0] } }))}
            onPointerDownCapture={finishAppearanceGesture} onPointerCancelCapture={finishAppearanceGesture}
            onKeyDownCapture={finishAppearanceGesture} onKeyUpCapture={finishAppearanceGesture}
            onValueCommit={finishAppearanceGesture} onBlur={finishAppearanceGesture}
          />
        </div>
      </div>
    </div>
  );
}
