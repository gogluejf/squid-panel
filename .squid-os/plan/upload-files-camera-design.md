# Design: Upload Files + Camera Capture from Visual Pane

## Overview

User wants to upload photos/files from the mobile pane (via `+` button or live camera), have them land in sponge's inbox, and have the next voice message automatically attach them as `@file:` references to squid-os. This enables "show squid this photo while I talk about it" workflows.

## Architecture

```
┌─────────────────┐
│  Mobile Pane    │
│  (+ / camera)   │
└────────┬────────┘
         │ POST /upload
         ▼
┌─────────────────┐
│  Visual Server  │
│  (Node/TS)      │
└────────┬────────┘
         │ atomic write (.part → rename)
         ▼
┌─────────────────┐
│  Sponge Inbox   │
│  ~/.local/state/│
│  squid-sponge/  │
│  inbox/         │
└────────┬────────┘
         │ watch upload-* files
         ▼
┌─────────────────┐
│  Sponge         │
│  (Python)       │
└────────┬────────┘
         │ voice transcript + @file refs
         ▼
┌─────────────────┐
│  squid-os       │
│  input send     │
└─────────────────┘
```

## Components

### 1. Upload UI (Pane)

**Location:** `src/components/Upload.tsx`

**Features:**
- `+` button opens file picker
- Camera button opens device camera (mobile)
- Selected files appear in "pending" list with ✕ to cancel
- Upload triggered on selection or explicit "Send" button

**States:**
- **Pending:** File selected, not yet uploaded
- **Uploading:** POST in flight
- **Uploaded:** File in sponge inbox, ready for voice attachment
- **Error:** Upload failed, show retry option

### 2. Upload Endpoint (Server)

**Location:** `server/server.ts`

**Endpoint:** `POST /upload`

**Behavior:**
- Accept multipart form data
- Generate UUID for filename: `upload-<uuid>.<ext>`
- Write atomically: `.part` → `.jpg` (prevent partial files)
- Return success with file path

**Validation:**
- File type: images (jpg, png, webp) or documents (pdf, txt)
- Max size: 10MB per file
- Max files: 5 per upload

### 3. Sponge Integration

**Location:** `squid-stack/squid-sponge/squid_sponge.py`

**Changes:**
- Extend inbox watcher to detect `upload-*` files (not just `*.wav`)
- Track pending uploads separately from audio files
- When processing voice WAV, append `@file:` refs for all pending uploads
- Move consumed uploads to `consumed/` folder after sending

**File naming convention:**
- `upload-<uuid>.jpg` — uploaded file in inbox
- `consumed/upload-<uuid>.jpg` — file already attached to a message

## Workflow

1. **User selects files** in pane (+ button or camera)
2. **Files upload** to server → sponge inbox as `upload-<uuid>.<ext>`
3. **User speaks** voice message (microphone → gateway → WAV)
4. **Sponge processes** WAV:
   - Transcribes audio
   - Checks inbox for `upload-*` files
   - Appends `@file:` refs to transcript
   - Sends: `"transcript @file:upload-abc.jpg @file:upload-def.jpg"`
   - Moves uploads to `consumed/`
5. **squid-os receives** message with `@file:` refs
6. **squid-os ingests** files as attachments (existing `resolveFileReferences` logic)

## Data Flow

```
Pane UI
  ↓ POST /upload (multipart)
Server
  ↓ atomic write
Sponge Inbox (~/.local/state/squid-sponge/inbox/)
  ↓ watch upload-* files
Sponge
  ↓ voice transcript + @file refs
squid-os input send
  ↓ resolveFileReferences
squid-os session (attachments)
```

## File Structure

```
~/.local/state/squid-sponge/
├── inbox/
│   ├── upload-abc123.jpg      ← pending upload
│   ├── upload-def456.jpg      ← pending upload
│   └── capture-xyz789.wav     ← voice recording
├── inbox-processing/
│   └── capture-xyz789.wav     ← being transcribed
├── consumed/
│   ├── upload-abc123.jpg      ← already attached to message
│   └── upload-def456.jpg      ← already attached to message
└── outbox.jsonl               ← voice transcript journal
```

## Error Handling

**Upload failures:**
- Disk full → show error in pane, allow retry
- Invalid file type → reject with message
- Network error → show retry button

**Sponge errors:**
- File already consumed → skip, log warning
- File missing → skip, log warning
- Transcription failed → don't attach refs, send text only

**squid-os errors:**
- Invalid `@file:` path → leave original text, log error
- File too large → reject attachment, continue with text

## Testing

**Unit tests:**
- Upload endpoint accepts valid files
- Upload endpoint rejects invalid files
- Sponge detects upload-* files
- Sponge appends refs to transcript

**Integration tests:**
- End-to-end: upload photo → speak → squid-os sees photo
- Error cases: disk full, invalid file type, network error

**Manual testing:**
- Upload photo from mobile pane
- Speak voice message about photo
- Verify squid-os session shows photo as attachment

## Future Enhancements

- **Batch uploads:** Select multiple files at once
- **Upload progress:** Show progress bar for large files
- **File preview:** Show thumbnail of uploaded images in pane
- **Auto-clear:** Remove consumed uploads after 24 hours
- **Upload history:** Show recent uploads in pane