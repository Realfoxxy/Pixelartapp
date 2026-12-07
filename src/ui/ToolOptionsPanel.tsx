import { useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { MAX_BRUSH_SIZE, MIN_BRUSH_SIZE } from '../core/brush';
import type { InkMode } from '../core/ink';
import type { StringKey } from '../i18n';
import { useEditor, useSessionRevision } from '../state/editorStore';
import { useSettings, useT } from '../state/settingsStore';
import { useActiveToolOptions } from '../state/toolState';
import { createTools } from '../tools/index';
import { SELECT_METHODS, type ToolId, type ToolOptionsSchema } from '../tools/tool';
import { SELECT_MODES } from '../core/selectionOps';
import {
  COLOR_SCOPES,
  SPRAY_RADIUS_MAX,
  type ColorScope,
  type ToolOptions,
} from '../tools/toolOptions';
import { refreshPreview } from '../state/floating';
import {
  patchAffine,
  setBend,
  setWarpGrid,
  TRANSFORM_MODES,
  transformState,
} from '../state/transformOps';
import type { PerToolOptions, SharedToolOptions } from '../tools/toolSettings';
import { ActionButton } from './ActionButton';
import {
  InkAlphaIcon,
  InkLockIcon,
  InkShadeIcon,
  InkSimpleIcon,
  MoreIcon,
  RampIcon,
  ShapeFilledIcon,
  ShapeOutlineIcon,
} from './icons';
import { isBarPlacement, usePlacement } from './layout/placement';
import { Group, NumberPicker, Segmented, Toggle } from './optionControls';
import { Popover } from './Popover';
import { ShadeRamp } from './ShadeRampEditor';

/** Which option groups each tool shows (from the tools' own schemas). */
const SCHEMAS: Record<string, ToolOptionsSchema> = Object.fromEntries(
  Object.values(createTools()).map((t) => [t.id, t.options]),
);

const HINTS: Partial<Record<ToolId, StringKey>> = {
  curve: 'curve.hint',
  polygon: 'polygon.hint',
  zoom: 'zoom.hint',
  move: 'move.hint',
  transform: 'transform.hint',
  selectRect: 'select.hint.rect',
  selectEllipse: 'select.hint.rect',
  selectLasso: 'select.hint.lasso',
  selectPolygon: 'select.hint.polygon',
  selectWand: 'select.hint.wand',
  selectColor: 'select.hint.color',
};

const ROTATE_PRESETS = [0, 15, 30, 45, 60, 90, 120, 135, 180, 270] as const;
const SKEW_PRESETS = [-45, -30, -15, 0, 15, 30, 45] as const;
const BEND_PRESETS = [-100, -50, -25, 0, 25, 50, 100] as const;

/** Edit scope: which cels Move / Transform / Clear change. */
function ScopePicker({
  value,
  onChange,
}: {
  value: ColorScope;
  onChange: (v: ColorScope) => void;
}) {
  const t = useT();
  return (
    <Group label={t('scope.title')}>
      <Segmented
        value={value}
        items={COLOR_SCOPES.map((v) => ({ value: v, label: t(`scope.${v}`) }))}
        onChange={onChange}
      />
    </Group>
  );
}

const SIZE_PRESETS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32, 48, 64] as const;
const ANGLE_PRESETS = [0, 15, 30, 45, 60, 75, 90, 120, 135, 150] as const;
const TOLERANCE_PRESETS = [0, 4, 8, 16, 32, 64, 128, 255] as const;
const DENSITY_PRESETS = [5, 10, 20, 30, 50, 75, 100] as const;

const INK_ICONS: Record<InkMode, ComponentType> = {
  simple: InkSimpleIcon,
  alpha: InkAlphaIcon,
  lockAlpha: InkLockIcon,
  shading: InkShadeIcon,
};

const SHARED_KEYS = new Set<string>([
  'colorScope',
  'editScope',
  'selectMethod',
  'selectMode',
  'shadeRamp',
  'shadeUsePalette',
  'shadePaletteFrom',
  'shadePaletteTo',
]);

/** Applies an options patch: shared keys (shading ramp, scope) to all tools, the rest per tool. */
function setOptions(patch: Partial<ToolOptions>): void {
  const st = useSettings.getState();
  const shared: Record<string, unknown> = {};
  const own: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) (SHARED_KEYS.has(k) ? shared : own)[k] = v;
  if (Object.keys(shared).length) st.setSharedToolOptions(shared as Partial<SharedToolOptions>);
  if (Object.keys(own).length) {
    st.setToolOptions(useEditor.getState().tool, own as Partial<PerToolOptions>);
  }
}

interface Item {
  key: string;
  node: ReactNode;
}

/** The active tool's option controls, most important first (overflow goes to "More"). */
function useItems(): Item[] {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const session = useEditor((s) => s.session);
  useSessionRevision(session);
  const o = useActiveToolOptions();
  const set = setOptions;
  const schema = SCHEMAS[tool] ?? {};
  const hint = HINTS[tool];
  const items: Item[] = [];
  const add = (key: string, node: ReactNode) => items.push({ key, node });
  const setSize = (v: number) => useSettings.getState().setToolSize(tool, v);

  if (schema.select) {
    add(
      'selMethod',
      <Group label={t('tool.select')}>
        {SELECT_METHODS.map((m) => (
          <ActionButton key={m} id={`select.${m}`} active={schema.select === m} />
        ))}
      </Group>,
    );
    add(
      'selMode',
      <Group>
        {SELECT_MODES.map((m) => (
          <ActionButton key={m} id={`select.${m}`} active={o.selectMode === m} />
        ))}
      </Group>,
    );
  }
  if (session.pendingEdit !== null && !schema.transform) {
    add(
      'pending',
      <Group>
        <ActionButton id="shape.commit" className="btn icon primary" />
        <ActionButton id="shape.cancel" />
      </Group>,
    );
  }
  if (schema.brushSize) {
    add(
      'size',
      <NumberPicker
        name="size"
        label={t('brush.size')}
        value={o.brushSize}
        min={MIN_BRUSH_SIZE}
        max={MAX_BRUSH_SIZE}
        presets={SIZE_PRESETS}
        onChange={setSize}
      />,
    );
  }
  if (schema.spray) {
    add(
      'sprayRadius',
      <NumberPicker
        name="size"
        label={t('spray.radius')}
        value={o.sprayRadius}
        min={1}
        max={SPRAY_RADIUS_MAX}
        presets={SIZE_PRESETS}
        onChange={setSize}
      />,
    );
  }
  if (schema.brushShape) {
    add(
      'shape',
      <Group>
        <ActionButton id="brush.square" active={o.brushShape === 'square'} />
        <ActionButton id="brush.circle" active={o.brushShape === 'circle'} />
        <ActionButton id="brush.line" active={o.brushShape === 'line'} />
      </Group>,
    );
    if (o.brushShape === 'line') {
      add(
        'angle',
        <NumberPicker
          label={t('brush.angle')}
          showLabel={false}
          unit="°"
          value={o.brushAngle}
          min={0}
          max={179}
          presets={ANGLE_PRESETS}
          onChange={(v) => set({ brushAngle: v })}
        />,
      );
    }
  }
  if (schema.ink) {
    add(
      'ink',
      <Group label={t('ink.title')}>
        <Segmented<InkMode>
          value={o.ink}
          items={(Object.keys(INK_ICONS) as InkMode[]).map((m) => ({
            value: m,
            label: t(`ink.${m}`),
            icon: INK_ICONS[m],
          }))}
          onChange={(v) => set({ ink: v })}
        />
      </Group>,
    );
    if (o.ink === 'shading') add('ramp', <RampButton o={o} />);
  }
  if (schema.pixelPerfect) {
    add('pp', <ActionButton id="tool.pixelPerfect" active={o.pixelPerfect} />);
  }
  if (schema.fill) {
    add(
      'fill',
      <Segmented
        value={o.shapeFilled}
        items={[
          { value: false, label: t('shape.outline'), icon: ShapeOutlineIcon },
          { value: true, label: t('shape.filled'), icon: ShapeFilledIcon },
        ]}
        onChange={(v) => set({ shapeFilled: v })}
      />,
    );
  }
  if (schema.shape) {
    add(
      'fromCenter',
      <Toggle
        on={o.shapeFromCenter}
        label={t('shape.fromCenter')}
        onChange={(v) => set({ shapeFromCenter: v })}
      />,
    );
    add(
      'square',
      <Toggle
        on={o.shapeSquare}
        label={t('shape.square')}
        onChange={(v) => set({ shapeSquare: v })}
      />,
    );
  }
  if (schema.lineSnap) {
    add(
      'snap',
      <Toggle on={o.lineSnap} label={t('line.snap')} onChange={(v) => set({ lineSnap: v })} />,
    );
  }
  if (schema.bucket) {
    add(
      'tolerance',
      <NumberPicker
        label={t('bucket.tolerance')}
        value={o.bucketTolerance}
        min={0}
        max={255}
        presets={TOLERANCE_PRESETS}
        onChange={(v) => set({ bucketTolerance: v })}
      />,
    );
    add(
      'contiguous',
      <Segmented
        value={o.bucketContiguous}
        items={[
          { value: true, label: t('bucket.contiguous') },
          { value: false, label: t('bucket.global') },
        ]}
        onChange={(v) => set({ bucketContiguous: v })}
      />,
    );
    add(
      'connectivity',
      <Group label={t('bucket.connectivity')}>
        <Segmented
          value={o.bucketConnectivity}
          items={[
            { value: 4, label: t('bucket.conn4') },
            { value: 8, label: t('bucket.conn8') },
          ]}
          onChange={(v) => set({ bucketConnectivity: v })}
        />
      </Group>,
    );
    add(
      'sampleAll',
      <Toggle
        on={o.bucketSampleAll}
        label={t('bucket.sampleAll')}
        onChange={(v) => set({ bucketSampleAll: v })}
      />,
    );
  }
  if (schema.spray) {
    add(
      'density',
      <NumberPicker
        label={t('spray.density')}
        unit="%"
        value={o.sprayDensity}
        min={1}
        max={100}
        presets={DENSITY_PRESETS}
        onChange={(v) => set({ sprayDensity: v })}
      />,
    );
  }
  if (schema.sample) {
    add(
      'sample',
      <Group label={t('sample.title')}>
        <Segmented
          value={o.eyedropperSample}
          items={[
            { value: 'layer', label: t('sample.layer') },
            { value: 'merged', label: t('sample.merged') },
            { value: 'reference', label: t('sample.reference') },
          ]}
          onChange={(v) => set({ eyedropperSample: v })}
        />
      </Group>,
    );
  }
  if (tool === 'hand' || tool === 'zoom') {
    add(
      'navTools',
      <Group>
        <ActionButton id="tool.hand" active={tool === 'hand'} />
        <ActionButton id="tool.zoom" active={tool === 'zoom'} />
      </Group>,
    );
  }
  if (schema.zoom) {
    add(
      'zoomOut',
      <Toggle on={o.zoomOut} label={t('zoom.out')} onChange={(v) => set({ zoomOut: v })} />,
    );
  }
  if (schema.select) {
    const m = schema.select;
    if (m === 'wand' || m === 'color') {
      add(
        'selTolerance',
        <NumberPicker
          label={t('select.tolerance')}
          value={o.selectTolerance}
          min={0}
          max={255}
          presets={TOLERANCE_PRESETS}
          onChange={(v) => set({ selectTolerance: v })}
        />,
      );
      if (m === 'wand') {
        add(
          'selContiguous',
          <Segmented
            value={o.selectContiguous}
            items={[
              { value: true, label: t('select.contiguous') },
              { value: false, label: t('select.global') },
            ]}
            onChange={(v) => set({ selectContiguous: v })}
          />,
        );
      }
      add(
        'selSample',
        <Group label={t('select.sample')}>
          <Segmented
            value={o.selectSample}
            items={[
              { value: 'layer', label: t('select.sample.layer') },
              { value: 'merged', label: t('select.sample.merged') },
              { value: 'frames', label: t('select.sample.frames') },
            ]}
            onChange={(v) => set({ selectSample: v })}
          />
        </Group>,
      );
    }
    add(
      'selCommands',
      <Group>
        <ActionButton id="select.all" />
        <ActionButton id="select.none" />
        <ActionButton id="select.reselect" />
        <ActionButton id="select.invert" />
        <ActionButton id="select.layerContent" />
        <ActionButton id="select.modify" />
        <ActionButton id="select.quickMask" />
        <ActionButton id="select.named" />
      </Group>,
    );
    add(
      'clipboard',
      <Group>
        <ActionButton id="edit.copy" />
        <ActionButton id="edit.cut" />
        <ActionButton id="edit.copyMerged" />
        <ActionButton id="edit.paste" />
        <ActionButton id="edit.pasteNewLayer" />
        <ActionButton id="edit.pasteSystem" />
        <ActionButton id="edit.clear" />
        <ActionButton id="canvas.crop" />
      </Group>,
    );
  }
  if (schema.move) {
    add(
      'nudge',
      <Group>
        <ActionButton id="edit.nudgeLeft" />
        <ActionButton id="edit.nudgeUp" />
        <ActionButton id="edit.nudgeDown" />
        <ActionButton id="edit.nudgeRight" />
      </Group>,
    );
    add(
      'moveWhat',
      <Segmented
        value={o.moveLayer}
        items={[
          { value: false, label: t('move.selection') },
          { value: true, label: t('move.layer') },
        ]}
        onChange={(v) => set({ moveLayer: v })}
      />,
    );
  }
  if (schema.move || schema.select) {
    add('scope', <ScopePicker value={o.editScope} onChange={(v) => set({ editScope: v })} />);
  }
  if (schema.transform) {
    const fl = session.floating;
    const st = fl ? transformState(fl) : null;
    const aff = fl && fl.params.kind === 'affine' ? fl.params : null;
    const refresh = () => refreshPreview(session);
    add(
      'tfApply',
      <Group>
        <ActionButton id="transform.apply" className="btn primary big">
          <span>{t('transform.apply')}</span>
        </ActionButton>
        <ActionButton id="transform.cancel" className="btn big">
          <span>{t('transform.cancel')}</span>
        </ActionButton>
      </Group>,
    );
    add(
      'tfMode',
      <Group label={t('transform.title')}>
        {TRANSFORM_MODES.map((m) => (
          <ActionButton key={m} id={`transform.${m}`} active={st?.mode === m} />
        ))}
      </Group>,
    );
    if (fl && aff && st?.mode === 'scale') {
      add(
        'tfAngle',
        <NumberPicker
          name="angle"
          label={t('transform.angle')}
          unit="°"
          value={Math.round(aff.angle)}
          min={-360}
          max={360}
          presets={ROTATE_PRESETS}
          onChange={(v) => {
            patchAffine(fl, { angle: ((v % 360) + 360) % 360 });
            refresh();
          }}
        />,
      );
    }
    if (fl && aff && st?.mode === 'skew') {
      for (const axis of ['skewX', 'skewY'] as const) {
        add(
          axis,
          <NumberPicker
            name={axis}
            label={t(axis === 'skewX' ? 'transform.skewX' : 'transform.skewY')}
            unit="°"
            value={Math.round(aff[axis])}
            min={-80}
            max={80}
            presets={SKEW_PRESETS}
            onChange={(v) => {
              patchAffine(fl, { [axis]: v });
              refresh();
            }}
          />,
        );
      }
    }
    if (fl && st?.mode === 'bend') {
      add(
        'bend',
        <NumberPicker
          name="bend"
          label={t('transform.bendAmount')}
          unit="%"
          value={st.bend}
          min={-100}
          max={100}
          presets={BEND_PRESETS}
          onChange={(v) => {
            setBend(fl, v);
            refresh();
          }}
        />,
      );
    }
    if (fl && st?.mode === 'warp') {
      add(
        'grid',
        <Group label={t('transform.grid')}>
          <Segmented
            value={st.grid}
            items={[
              { value: 3, label: '3×3' },
              { value: 4, label: '4×4' },
            ]}
            onChange={(v) => {
              setWarpGrid(fl, v);
              set({ warpGrid: v });
              refresh();
            }}
          />
        </Group>,
      );
    }
    add(
      'tfFlip',
      <Group>
        <ActionButton id="edit.flipH" />
        <ActionButton id="edit.flipV" />
      </Group>,
    );
    add(
      'rotAlgo',
      <Segmented
        value={o.rotateAlgo}
        items={[
          { value: 'rotsprite', label: t('transform.rotsprite') },
          { value: 'nearest', label: t('transform.nearest') },
        ]}
        onChange={(v) => {
          set({ rotateAlgo: v });
          if (fl) {
            fl.algo = v;
            refresh();
          }
        }}
      />,
    );
    add(
      'cleanup',
      <Toggle
        on={o.transformCleanup}
        label={t('transform.cleanup')}
        onChange={(v) => {
          set({ transformCleanup: v });
          if (fl) {
            fl.cleanup = v;
            refresh();
          }
        }}
      />,
    );
  }
  if (schema.pixelPerfect && o.pixelPerfect) {
    add(
      'ppStrength',
      <Group label={t('pp.strength')}>
        <Segmented
          value={o.pixelPerfectStrength}
          items={[
            { value: 'corners', label: t('pp.corners') },
            { value: 'staircase', label: t('pp.staircase') },
          ]}
          onChange={(v) => set({ pixelPerfectStrength: v })}
        />
      </Group>,
    );
  }
  if (hint) add('hint', <span className="opt-hint">{t(hint)}</span>);
  return items;
}

/** Shading ramp: a button opening the (shared) ramp editor. */
function RampButton({ o }: { o: ToolOptions }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`btn${open ? ' active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('shade.ramp')}
        onClick={() => setOpen(!open)}
      >
        <RampIcon />
        <span>{t('shade.ramp')}</span>
      </button>
      {open && (
        <Popover
          anchor={btn}
          label={t('shade.ramp')}
          className="ramp-popover"
          onClose={() => setOpen(false)}
        >
          <ShadeRamp o={o} set={setOptions} />
        </Popover>
      )}
    </>
  );
}

const GAP = 8;
const MORE_W = 52;

/**
 * Tool options: only the active tool's options. In the top/bottom zone it is one row: what
 * does not fit goes into a "More" menu (never a second row over the canvas). In a side zone or
 * floating it wraps. Every tool keeps its own values; Reset options is in the More menu.
 */
export function ToolOptionsPanel() {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const bar = isBarPlacement(usePlacement());
  const items = useItems();
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [fit, setFit] = useState(items.length);
  const [more, setMore] = useState<ToolId | null>(null);
  const [width, setWidth] = useState(0);

  // Width of the row (re-measured on resize).
  useLayoutEffect(() => {
    const el = rowRef.current;
    if (!el || !bar) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [bar]);

  // How many items fit in one row (the hidden measuring row has every item at full size).
  // Runs after every render on purpose (content size may change); the update is guarded.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const m = measureRef.current;
    if (!bar || !m || width <= 0) return;
    const widths = Array.from(m.children, (c) => (c as HTMLElement).offsetWidth);
    // Room for the More button is always kept (it holds Reset options).
    const room = width - MORE_W;
    let n = 0;
    let used = 0;
    for (const w of widths) {
      if (used + w > room) break;
      used += w + GAP;
      n++;
    }
    setFit((f) => (f === n ? f : n));
  });

  if (!bar) {
    return (
      <div className="tool-options" data-tool={tool}>
        {items.map((it) => (
          <div key={it.key} className="opt-item" data-item={it.key}>
            {it.node}
          </div>
        ))}
        <ActionButton id="tool.resetOptions" />
      </div>
    );
  }

  const shown = items.slice(0, fit);
  const rest = items.slice(fit);
  // The More menu belongs to the tool it was opened for (switching tools closes it).
  const moreOpen = more === tool;
  return (
    <div className="tool-options bar" data-tool={tool} ref={rowRef}>
      <div className="opt-measure" ref={measureRef} aria-hidden="true" inert>
        {items.map((it) => (
          <div key={it.key} className="opt-item">
            {it.node}
          </div>
        ))}
      </div>
      {shown.map((it) => (
        <div key={it.key} className="opt-item" data-item={it.key}>
          {it.node}
        </div>
      ))}
      <span className="spacer" />
      <button
        ref={moreRef}
        type="button"
        className={`btn icon opt-more${moreOpen ? ' active' : ''}${rest.length ? ' has-more' : ''}`}
        aria-label={t('options.more')}
        title={t('options.more')}
        aria-haspopup="dialog"
        aria-expanded={moreOpen}
        data-overflow={rest.length}
        onClick={() => setMore(moreOpen ? null : tool)}
      >
        <MoreIcon />
      </button>
      {moreOpen && (
        <Popover
          anchor={moreRef}
          label={t('options.more')}
          className="opt-more-menu"
          onClose={() => setMore(null)}
        >
          {rest.map((it) => (
            <div key={it.key} className="opt-item" data-item={it.key}>
              {it.node}
            </div>
          ))}
          {/* Reset is a one-shot action: it closes the menu. */}
          <div className="opt-item" onClick={() => setMore(null)}>
            <ActionButton id="tool.resetOptions" className="btn">
              <span>{t('action.resetToolOptions')}</span>
            </ActionButton>
          </div>
        </Popover>
      )}
    </div>
  );
}
