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
// Files land in a local pending list with ✕ chips; actual upload (POST
// /upload → sponge inbox) comes in task 1.1/1.2.

import { useRef, useState, type ReactNode } from 'react';

interface PendingFile {
  id: string;
  file: File;
  url: string | null; // object URL for image thumbnails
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

export function UploadStrip({ onClose }: { onClose: () => void }) {
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const galleryRef = useRef<HTMLInputElement | null>(null);

  function addFiles(files: FileList | File[]) {
    setError(null);
    const next: PendingFile[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        setError(`"${file.name}" exceeds 10 MB`);
        continue;
      }
      next.push({
        id: `f${++counter}`,
        file,
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      });
    }
    if (next.length) setPending(p => [...p, ...next]);
  }

  function remove(id: string) {
    setPending(p => {
      const hit = p.find(x => x.id === id);
      if (hit?.url) URL.revokeObjectURL(hit.url);
      return p.filter(x => x.id !== id);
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
              {/* "Photo" (gallery/picker) is the same word in EN/FR */}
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
        {dragOver ? 'Drop to add' : 'Drag & drop images here'}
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

      {/* ── pending chips: thumbnail + ✕ ────────────────────────────────── */}
      {pending.length > 0 && (
        <div className="upload-pending">
          {pending.map(p => (
            <div key={p.id} className="upload-chip" title={p.file.name}>
              {p.url
                ? <img src={p.url} alt={p.file.name} />
                : (
                  <svg className="upload-chip-icon" viewBox="0 0 24 24" aria-hidden="true">
                    {ICON_PATHS[iconFor(p.file)]}
                  </svg>
                )}
              <span className="upload-chip-name">{p.file.name}</span>
              <button
                type="button"
                aria-label={`Remove ${p.file.name}`}
                onClick={() => remove(p.id)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      {error && <div className="upload-error">⚠ {error}</div>}

      <button
        type="button"
        className="upload-close"
        aria-label="Close upload bar"
        onClick={onClose}
      >
        ✕
      </button>
    </div>
  );
}