import { fileNameWithExtension } from '../core/fileName';
import { PROJECT_FILE_EXTENSION, type ProjectSnapshot } from '../storage/projectFormat';
import { DocumentSession, newDocumentId } from './documentSession';
import { sessionFromSnapshot, snapshotFromSession } from './projectSnapshot';

/** Days of changes not saved to a project file before the gentle reminder banner appears. */
export const FILE_REMINDER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Sanitized "<document name>.pixelpad". */
export function projectFileName(docName: string): string {
  return fileNameWithExtension(docName, PROJECT_FILE_EXTENSION, 'sprite');
}

/** Snapshot to write into a .pixelpad file: the file itself is "saved, no pending changes". */
export function snapshotForFile(doc: DocumentSession, now = Date.now()): ProjectSnapshot {
  return { ...snapshotFromSession(doc), fileStatus: { savedAt: now, dirtySince: null } };
}

/**
 * A document opened from a .pixelpad file: new id (never collides with an open tab or its
 * autosave), matches the file (no unsaved marker), and is autosaved so the tab survives a reload.
 */
export function sessionFromProjectFile(s: ProjectSnapshot): DocumentSession {
  const doc = sessionFromSnapshot(s, newDocumentId());
  doc.fileSavedAt = s.fileStatus.savedAt;
  doc.dirtySince = null;
  doc.persistVersion++;
  return doc;
}

/** True when the reminder banner should offer saving `doc` to a project file. */
export function needsFileReminder(doc: DocumentSession, now = Date.now()): boolean {
  return doc.dirtySince !== null && now - doc.dirtySince >= FILE_REMINDER_DAYS * DAY_MS;
}
