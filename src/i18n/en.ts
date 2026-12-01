export const en = {
  'app.name': 'PixelPad',
  'settings.title': 'Settings',
  'settings.language': 'Language',
  'settings.version': 'Version',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.create': 'Create',
} as const;

export type StringKey = keyof typeof en;
