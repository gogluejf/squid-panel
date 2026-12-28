// UploadStrip — the attach bar that slides in above the nav.
//
// Two modes, decided by CSS pointer type (no device sniffing):
//
//   Desktop (fine pointer):
//     • "Files" button + a big dashed drop zone (drag & drop).
//     • Chips appear below once files are added.
//
//   Mobile (coarse pointer):
//     • Tapping "+" in the nav opens a popover menu: Camera / Photo / Files
//       (inline SVG icons, no emoji). No drop zone — touch devices don't
//       drag & drop.
//     • The strip itself only shows chips (once files exist) + a close ✕.
//     • The menu is rendered by App above the strip (see NavAttachMenu).
//
// Files upload immediately on selection (POST :8820/uploads → gateway upload
// store as upload-<uuid>.<ext>). Chip states: uploading → uploaded ✓ / error ↻.
// The ✕ on an uploaded chip DELETEs it from the inbox; on a pending chip
// it just removes it locally.

import { useRef, useState, type ReactNode } from 'react';

// Uploads go straight to the voice gateway (:8820), which owns the
// upload store. The spec server (:9377) no longer touches files.
const UPLOAD_URL = `${window.location.protocol}//${window.location.hostname}:8820/uploads`;
const MAX_SIZE = 10 * 1024 * 1024; // 10 MB, mirrored server-side

type ChipState = 'uploading' | 'uploaded' | 'error';

interface PendingFile {
  id: string;          // local id
  file: File;
  url: string | null;  // object URL for image thumbnails
  state: ChipState;
  serverId: string | null; // uuid assigned by the server once uploaded
  error: string | null;
}

let counter = 0;

// ── file-category icons ──────────────────────────────────────────────────
// Images render thumbnails; every other type maps to one of these quiet
// inline-SVG glyphs (same stroke style as the rest of the UI — no icon lib).
type FileIcon = 'pdf' | 'doc' | 'code' | 'sheet' | 'audio' | 'archive' | 'file';

const EXT_MAP: Record<string, FileIcon> = {
  pdf: 'pdf',
  txt: 'doc', md: 'doc', doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc',
  js: 'code', ts: 'code', tsx: 'code', jsx: 'code', py: 'code', rs: 'code',
  go: 'code', sh: 'code', json: 'code', css: 'code', html: 'code', yml: 'code', yaml: 'code', toml: 'code',
  csv: 'sheet', xlsx: 'sheet', xls: 'sheet', tsv: 'sheet',
  wav: 'audio', mp3: 'audio', ogg: 'audio', flac: 'audio', m4a: 'audio',
  zip: 'archive', tar: 'archive', gz: 'archive', rar: 'archive', '7z': 'archive',
};

function iconFor(file: File): FileIcon {
  if (file.type === 'application/pdf') return 'pdf';
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MAP[ext] ?? 'file';
}

const ICON_PATHS: Record<FileIcon, ReactNode> = {
  pdf: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M8.5 17v-4h1.5a1.25 1.25 0 0 1 0 2.5H8.5M14 13v4h1.5a2 2 0 0 0 0-4z" /></>,
  doc: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M8 13h8M8 17h5" /></>,
  code: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M10 13l-2 2 2 2M14 13l2 2-2 2" /></>,
  sheet: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /><path d="M8 13h8M8 17h8M12 13v4" /></>,
  audio: <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>,
  archive: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M3 11h18" /><path d="M10 7V5a2 2 0 0 1 4 0v2" /><path d="M12 14v3" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></>,
};

// ── action icons (menu items) — same stroke style, no emoji ──────────────
const CameraIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="menu-icon">
    <path d="M14.5 4h-5L7.5 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3.5L14.5 4z" />
    <circle cx="12" cy="13" r="4" />
  </svg>
);
const PhotoIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="menu-icon">
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="M21 15l-5-5L5 21" />
  </svg>
);
const FilesIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="menu-icon">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6" />
  </svg>
);

async function uploadFile(file: File): Promise<{ id: string; filename: string }> {
  const id = crypto.randomUUID();
  const res = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: {
      'X-Upload-Id': id,
      'X-Filename': file.name,
      'Content-Type': 'application/octet-stream',
    },
    body: file,
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try { detail = (await res.json()).error ?? detail; } catch { /* keep default */ }
    throw new Error(detail);
  }
  return res.json();
}

async function deleteUpload(id: string): Promise<void> {
  await fetch(`${UPLOAD_URL}/${id}`, { method: 'DELETE' });
}

interface UploadStripProps {
  onClose: () => void;
  /** Shared with App: ids of in-flight uploads. micUp waits on this. */
  pendingRef: React.RefObject<Set<string>>;
  /** Shared with App: server ids of completed uploads for the current
   *  capture — sent with stream_stop so the gateway attaches ONLY these. */
  uploadedIdsRef: React.RefObject<Set<string>>;
  /** Exposed so App's "+" menu can trigger the hidden file inputs. */
  registerOpeners?: (openers: { camera: () => void; photo: () => void; files: () => void }) => void;
  /** Exposed so the composer can route pasted clipboard files here. */
  registerPaste?: (fn: (files: File[]) => void) => void;
}

export function UploadStrip({ onClose, pendingRef, uploadedIdsRef, registerOpeners, registerPaste }: UploadStripProps) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const photoRef = useRef<HTMLInputElement | null>(null);
  const filesRef = useRef<HTMLInputElement | null>(null);

  // Hand the openers up to App so the nav "+" menu can fire them.
  const openedRef = useRef(false);
  if (!openedRef.current && registerOpeners) {
    openedRef.current = true;
    registerOpeners({
      camera: () => cameraRef.current?.click(),
      photo: () => photoRef.current?.click(),
      files: () => filesRef.current?.click(),
    });
    // Pasting a file/image in the composer routes here — same
    // upload path as browse/drop, works on Android Chromium too.
    registerPaste?.((files: File[]) => addFiles(files));
  }

  // Fire-and-forget upload for one file; updates chip state when done.
  function startUpload(entry: PendingFile) {
    pendingRef.current?.add(entry.id);
    uploadFile(entry.file)
      .then(result => {
        pendingRef.current?.delete(entry.id);
        uploadedIdsRef.current?.add(result.id);
        setFiles(p => p.map(f => f.id === entry.id
          ? { ...f, state: 'uploaded', serverId: result.id, error: null }
          : f));
      })
      .catch(err => {
        pendingRef.current?.delete(entry.id);
        setFiles(p => p.map(f => f.id === entry.id
          ? { ...f, state: 'error', error: String(err.message ?? err) }
          : f));
      });
  }

  function addFiles(fileList: FileList | File[]) {
    const next: PendingFile[] = [];
    for (const file of Array.from(fileList)) {
      if (file.size > MAX_SIZE) continue; // oversize files are simply skipped
      const entry: PendingFile = {
        id: `f${++counter}`,
        file,
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
        state: 'uploading',
        serverId: null,
        error: null,
      };
      next.push(entry);
      startUpload(entry); // upload immediately on selection
    }
    if (next.length) setFiles(p => [...p, ...next]);
  }

  function remove(id: string) {
    setFiles(p => {
      const hit = p.find(x => x.id === id);
      if (hit?.url) URL.revokeObjectURL(hit.url);
      // Already uploaded → delete from the inbox too (best effort).
      if (hit?.serverId) deleteUpload(hit.serverId).catch(() => {});
      return p.filter(x => x.id !== id);
    });
  }

  function retry(id: string) {
    setFiles(p => {
      const hit = p.find(x => x.id === id);
      if (hit) startUpload({ ...hit, state: 'uploading', error: null });
      return p.map(f => f.id === id ? { ...f, state: 'uploading', error: null } : f);
    });
  }

  return (
    <div className="upload-strip">
      {/* ── desktop only: Files button + dashed drop zone ───────────────── */}
      <div className="upload-actions desktop-only">
        <button
          type="button"
          className="upload-file-btn"
          onClick={() => filesRef.current?.click()}
        >
          {FilesIcon}
          Files
        </button>
      </div>

      <div
        className={`upload-drop desktop-only${dragOver ? ' drag-over' : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Drop zone — drop images here or click to browse"
        onClick={() => filesRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') filesRef.current?.click(); }}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDragOver(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
      >
        {dragOver ? 'Drop to add' : 'Drag & drop files here'}
      </div>

      {/* ── hidden inputs: each menu item gets its OWN capture intent so
             Android goes straight to the right source instead of showing
             its generic Camera/Video/Files chooser. ─────────────────── */}
      {/* Camera: straight to the rear camera, photo only */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
      />
      {/* Photo: NO capture intent → opens the gallery/photo picker
             (Google Photos etc.), filtered to images. */}
      <input
        ref={photoRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
      />
      {/* Files: no capture intent → straight to the file picker */}
      <input
        ref={filesRef}
        type="file"
        multiple
        hidden
        onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
      />

      {/* ── chips: thumbnail/icon + state badge + ✕ (both modes) ────────── */}
      {files.length > 0 && (
        <div className="upload-pending">
          {files.map(f => (
            <div
              key={f.id}
              className={`upload-chip${f.state === 'error' ? ' chip-error' : ''}`}
              title={f.state === 'error' ? (f.error ?? 'upload failed') : f.file.name}
            >
              {f.url
                ? <img src={f.url} alt={f.file.name} />
                : (
                  <svg className="upload-chip-icon" viewBox="0 0 24 24" aria-hidden="true">
                    {ICON_PATHS[iconFor(f.file)]}
                  </svg>
                )}
              <span className="upload-chip-name">{f.file.name}</span>
              {f.state === 'uploading' && <span className="chip-state chip-uploading">⏳</span>}
              {f.state === 'uploaded' && <span className="chip-state chip-done">✓</span>}
              {f.state === 'error' && (
                <button
                  type="button"
                  className="chip-state chip-retry"
                  aria-label={`Retry upload of ${f.file.name}`}
                  onClick={() => retry(f.id)}
                >
                  ↻
                </button>
              )}
              <button
                type="button"
                aria-label={`Remove ${f.file.name}`}
                onClick={() => remove(f.id)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="upload-close"
        aria-label="Close upload bar"
        onClick={() => {
          // Manual close = discard: delete every uploaded file from the
          // inbox so nothing leaks into a future message, then clear.
          for (const f of files) {
            if (f.serverId) deleteUpload(f.serverId).catch(() => {});
            if (f.url) URL.revokeObjectURL(f.url);
          }
          setFiles([]);
          pendingRef.current?.clear();
          onClose();
        }}
      >
        ✕
      </button>
    </div>
  );
}

// ── Mobile attach menu (popover above the nav) ───────────────────────────
// Rendered by App when "+" is tapped on a touch device. Camera / Photo /
// Files as inline SVG items — bigger targets, no emoji.
export function AttachMenu({ onPick, onClose }: {
  onPick: (kind: 'camera' | 'photo' | 'files') => void;
  onClose: () => void;
}) {
  return (
    <div className="attach-menu" role="menu">
      <button type="button" role="menuitem" className="attach-menu-item"
        onClick={() => { onPick('camera'); onClose(); }}>
        {CameraIcon}
        Camera
      </button>
      <button type="button" role="menuitem" className="attach-menu-item"
        onClick={() => { onPick('photo'); onClose(); }}>
        {PhotoIcon}
        Photo
      </button>
      <button type="button" role="menuitem" className="attach-menu-item"
        onClick={() => { onPick('files'); onClose(); }}>
        {FilesIcon}
        Files
      </button>
    </div>
  );
}