# EPIC: Upload Files + Camera Capture from Visual Pane
Why: User wants to upload photos/files from the mobile pane (via `+` button or live camera), have them land in sponge's inbox, and have the next voice message automatically attach them as `@file:` references to squid-os. This enables "show squid this photo while I talk about it" workflows.

Outcomes: Files uploaded from pane land in `~/.local/state/squid-sponge/inbox/` with `upload-<uuid>` naming. Sponge watches for `upload-*` files and attaches them as `@file:` refs to the next voice transcript. User sees pending files in pane with ✕ to cancel.

## MILESTONE: 1 - Upload Endpoint + Drop Folder
Pattern: HTTP POST → atomic file write → folder watch
Objective: Server accepts file uploads from pane, writes them atomically to sponge's inbox with `upload-<uuid>.<ext>` naming.
Success: POST /upload with multipart form data creates a file in inbox, returns success with file path.

### TASK: 1.1 - POST /upload endpoint in server.ts
Type: feature
What: Add multipart file upload endpoint to the visual pane server. Accept files, generate UUID, write atomically (.part → rename) to sponge's inbox.
Why: This is the entry point for all uploads from the pane.
Files: ~ squid-os-visual/server/server.ts
Acceptance: POST /upload with image file returns 200 + file path
Acceptance: File appears in ~/.local/state/squid-sponge/inbox/ with upload-<uuid>.<ext> naming
Acceptance: Atomic write (.part → rename) prevents partial files
Verification: curl -F "file=@test.jpg" http://localhost:9377/upload

### TASK: 1.2 - UI: + button + file picker + pending list
Type: feature
What: Add `+` button to pane UI that opens file picker. Show selected files in a "pending" list with ✕ to cancel. Upload on selection.
Why: User needs visual feedback on what's queued for upload.
Files: + squid-os-visual/src/components/Upload.tsx
Acceptance: `+` button visible in pane
Acceptance: File picker opens on click
Acceptance: Selected files appear in pending list
Acceptance: ✕ removes file from pending list before upload

### TASK: 1.3 - UI: Camera capture button
Type: feature
What: Add camera button that opens device camera, captures photo, adds to pending list.
Why: Mobile users want to snap a photo and attach it without leaving the pane.
Files: ~ squid-os-visual/src/components/Upload.tsx
Acceptance: Camera button visible on mobile
Acceptance: Opens device camera
Acceptance: Captured photo appears in pending list

## MILESTONE: 2 - Sponge Integration
Pattern: Folder watch → attach refs to voice transcript
Objective: Sponge detects `upload-*` files in inbox and attaches them as `@file:` references to the next voice message.
Success: Voice message sent to squid-os includes `@file:` refs for all pending upload files. Files are moved to `consumed/` after sending.

### TASK: 2.1 - Sponge: detect upload-* files
Type: feature
What: Extend sponge's inbox watcher to detect `upload-*` files (not just `*.wav`). Track them as "pending attachments".
Why: Sponge needs to know about uploaded files before processing voice.
Files: ~ squid-stack/squid-sponge/squid_sponge.py
Acceptance: Sponge sees upload-*.jpg in inbox
Acceptance: Files are tracked but not processed as audio

### TASK: 2.2 - Sponge: attach refs to voice transcript
Type: feature
What: When processing a voice WAV, check for pending `upload-*` files. Append their `@file:` paths to the transcript before sending to squid-os.
Why: This is how files become visible to squid-os via the `@file:` mechanism.
Files: ~ squid-stack/squid-sponge/squid_sponge.py
Acceptance: Voice transcript includes `@file:` refs for pending uploads
Acceptance: squid-os ingests the referenced files as attachments

### TASK: 2.3 - Sponge: move consumed files
Type: feature
What: After sending a message with file refs, move the `upload-*` files from inbox to `consumed/` folder.
Why: Prevents files from being attached to multiple messages.
Files: ~ squid-stack/squid-sponge/squid_sponge.py
Acceptance: Files moved to consumed/ after voice message sent
Acceptance: Consumed files not re-attached to next message

## MILESTONE: 3 - Polish + Testing
Pattern: End-to-end workflow validation
Objective: Complete workflow from pane upload → sponge inbox → voice attachment → squid-os ingestion works reliably.
Success: User can upload photo from phone, speak about it, and squid-os sees the photo.

### TASK: 3.1 - End-to-end test
Type: chore
What: Test complete workflow: upload photo from pane → speak voice message → verify squid-os receives photo as attachment.
Why: Validates the entire system works together.
Acceptance: Photo uploaded from pane appears in squid-os session as attachment
Acceptance: Voice transcript includes photo reference
Acceptance: No errors in sponge or server logs

### TASK: 3.2 - Error handling
Type: feature
What: Handle upload failures (disk full, invalid file type), sponge errors (file already consumed), and network issues gracefully.
Why: Mobile users need reliable feedback when things go wrong.
Acceptance: Upload failures show error message in pane
Acceptance: Sponge logs errors but doesn't crash
Acceptance: User can retry failed uploads