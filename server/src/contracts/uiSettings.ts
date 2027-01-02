import { z } from 'zod';

export const pageDefaults = { pageColorLight: '#ffffff', pageColorDark: '#1e1e1e' } as const;
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const documentAppearance = {
  fontTextSize: { default: 18, min: 12, max: 36 },
  fileLineWidth: { default: 700, min: 320, max: 2000 },
} as const;

/** Milliseconds after a keystroke during which trackpad/mouse presses are ignored. */
export const typingPointerGuardDelay = { default: 1000, min: 100, max: 3000 } as const;

const percent = z.number().int().min(0).max(100);
export const BoardToolsSchema = z.object({
  color: z.enum(['auto', 'red', 'blue']).default('auto'),
  preset: z.enum(['notein', 'onenote']).default('notein'),
  width: z.number().int().min(1).max(20).default(4), // tenths of a millimetre
  notein: z.object({
    pressure: z.number().int().min(0).max(400).default(200),
    flow: z.number().int().min(0).max(200).default(100),
    stability: percent.default(50),
  }).default({}),
  onenote: z.object({ pressure: percent.default(100), stability: percent.default(0) }).default({}),
  straighten: z.boolean().default(true),
  delay: z.number().int().min(200).max(2000).default(1000),
  radius: z.number().min(.25).max(40).default(4.5),
  pressureErase: z.boolean().default(true),
  threshold: percent.min(40).default(78),
  dwell: z.number().int().min(50).max(500).default(140),
  travel: z.number().min(.1).max(10).default(1),
  rectangle: z.boolean().default(false),
  panSpeed: z.number().int().min(25).max(300).default(100),
});
export type BoardTools = z.infer<typeof BoardToolsSchema>;
export const defaultBoardTools = BoardToolsSchema.parse({});

export const UiSettingsSchema = z.object({
  boardTools: BoardToolsSchema.optional(),
  boardToolbarPosition: z.enum(['bottom', 'top', 'left', 'right']).default('bottom'),
  boardDragCopyModifier: z.enum(['mod', 'alt', 'off']).default('mod'),
  /** Base colour scheme; `system` follows the platform light/dark appearance live. */
  theme: z.enum(['shale-dark', 'shale-light', 'system']).default('shale-light'),
  themeColorSource: z.enum(['default', 'custom', 'system']).default('default'),
  themeSeed: hexColor.default('#456b55'),
  pageColorLight: hexColor.default(pageDefaults.pageColorLight),
  pageColorDark: hexColor.default(pageDefaults.pageColorDark),
  defaultView: z.enum(['live', 'source', 'reading']).default('live'),
  debugRecording: z.boolean().default(false),
  debugSource: z.boolean().default(true),
  ctrlWheelFontSize: z.boolean().default(false),
  headingNavigation: z.enum(['h1', 'h1-h6', 'all']).default('h1'),
  lineNumbers: z.enum(['off', 'absolute', 'relative']).default('off'),
  vimEnabled: z.boolean().default(false),
  vimInputMethod: z.boolean().default(true),
  vimEnglishSource: z.string().max(256).default(''),
  vimCursorLight: z.string().regex(/^(?:#[0-9a-fA-F]{6})?$/).default(''),
  vimCursorDark: z.string().regex(/^(?:#[0-9a-fA-F]{6})?$/).default(''),
  typingPointerGuard: z.boolean().default(false),
  typingPointerGuardMs: z.number().int().min(typingPointerGuardDelay.min).max(typingPointerGuardDelay.max)
    .default(typingPointerGuardDelay.default),
  fontTextSize: z.number().int().min(documentAppearance.fontTextSize.min).max(documentAppearance.fontTextSize.max)
    .default(documentAppearance.fontTextSize.default),
  fileLineWidth: z.number().int().min(documentAppearance.fileLineWidth.min).max(documentAppearance.fileLineWidth.max)
    .default(documentAppearance.fileLineWidth.default),
});

export type UiSettings = z.infer<typeof UiSettingsSchema>;
export const defaultUiSettings = UiSettingsSchema.parse({});
