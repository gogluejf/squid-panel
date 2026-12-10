// UploadStrip — the attach bar that slides in above the nav when the user
// taps "+" in the FAB row.
//
// Responsive by CSS, not device sniffing:
//   • Desktop  → one "Files" button + a big dashed drop zone.
//   • Touch    → a small popover menu: Camera / Photo / Files, plus the
//                dashed drop zone (drag-drop still works on touch laptops).
// The trick: a single hidden <input capture accept="image/*"> opens the
// camera on mobile and the file browser on desktop, so no user-agent
// detection is needed for the core behaviour.
//
// Files are uploaded immediately on selection (POST /upload → sponge inbox
// as upload-<uuid>.<ext>). Chip states: uploading → uploaded ✓ / error ⚠.
// The ✕ on an uploaded chip DELETEs it from the inbox; on a pending chip
// it just removes it locally.

import { useRef, useState, type ReactNode, useImperativeHandle, forwardRef } from 'react';

const UPLOAD_URL = 'http://localhost:9377/upload';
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

async function uploadFile(file: File): Promise<{ id: string; filename: string }> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(UPLOAD_URL, { method: 'POST', body: form });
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

export interface UploadStripHandle {
  addFiles: (files: FileList | File[]) => void;
}

export const UploadStrip = forwardRef<UploadStripHandle, {
  onClose: () => void;
  /** Shared with App: ids of in-flight uploads. micUp waits on this. */
  pendingRef: React.RefObject<Set<string>>;
  /** Files dropped globally while the strip was closed — added on mount. */
  initialFiles?: FileList | File[] | null;
}>(function UploadStrip({ onClose, pendingRef, initialFiles }, ref) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  // Fire-and-forget upload for one file; updates chip state when done.
  function startUpload(entry: PendingFile) {
    pendingRef.current?.add(entry.id);
    uploadFile(entry.file)
      .then(result => {
        pendingRef.current?.delete(entry.id);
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

  // Expose addFiles so App can forward globally-dropped files.
  useImperativeHandle(ref, () => ({ addFiles }));

  // Files dropped while the strip was closed: add them once on mount.
  const initialRef = useRef(false);
  if (initialFiles && !initialRef.current) {
    initialRef.current = true;
    // Defer to avoid setState during render.
    setTimeout(() => addFiles(initialFiles), 0);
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
      {/* ── menu (touch only — CSS hides it on desktop) ─────────────────── */}
      <div className="upload-actions">
        <div className="upload-menu-wrap">
          <button
            className="upload-menu-btn"
            type="button"
            aria-label="Add attachment"
            onClick={() => setMenuOpen(o => !o)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
          {menuOpen && (
            <div className="upload-menu" role="menu">
              {/* Camera: hidden on desktop via CSS — capture is ignored there */}
              <button
                type="button"
                role="menuitem"
                className="upload-menu-item upload-only"
                onClick={() => { setMenuOpen(false); cameraRef.current?.click(); }}
              >
                📷 Camera
              </button>
              <button
                type="button"
                role="menuitem"
                className="upload-menu-item upload-only"
                onClick={() => { setMenuOpen(false); galleryRef.current?.click(); }}
              >
                🖼 Photo
              </button>
              <button
                type="button"
                role="menuitem"
                className="upload-menu-item"
                onClick={() => { setMenuOpen(false); galleryRef.current?.click(); }}
              >
                📁 Files
              </button>
            </div>
          )}
        </div>
        {/* Desktop: plain file button, always visible */}
        <button
          type="button"
          className="upload-file-btn desktop-only"
          onClick={() => galleryRef.current?.click()}
        >
          📁 Files
        </button>
      </div>

      {/* ── drop zone: dashed, same pale-brown family as the FAB ─────────── */}
      <div
        className={`upload-drop${dragOver ? ' drag-over' : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Drop zone — drop images here or click to browse"
        onClick={() => galleryRef.current?.click()}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') galleryRef.current?.click(); }}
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

      {/* ── hidden inputs: capture+accept → camera on mobile, browser on PC */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
      />
      <input
        ref={galleryRef}
        type="file"
        multiple
        hidden
        onChange={e => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }}
      />

      {/* ── chips: thumbnail/icon + state badge + ✕ ─────────────────────── */}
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
});